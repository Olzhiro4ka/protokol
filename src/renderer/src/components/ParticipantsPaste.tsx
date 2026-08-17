import { useEffect, useMemo, useState } from 'react'
import type {
  ParticipantInput,
  ParticipantRole,
  ParticipantSuggestion,
  Person
} from '@shared/types'
import { nameWithInitials } from '@shared/names'
import { parsedName } from '@shared/participantsList'
import { withCount } from '@shared/plural'
import { Button, ErrorNote, Field, Select, TextArea } from './ui'
import { api } from '../api'

/**
 * Вставка списка участников текстом. Секретарь получает состав письмом, и
 * набирать его заново по одному человеку – работа впустую.
 *
 * В базу до подтверждения не попадает ничего, как и в разборе РЕШИЛИ:
 * сначала таблица предпросмотра построчно, и только потом запись.
 */

const ROLES: { value: ParticipantRole; label: string }[] = [
  { value: 'present', label: 'присутствовали' },
  { value: 'invited', label: 'приглашённые' },
  { value: 'absent', label: 'отсутствовали' },
  { value: 'chair', label: 'председательствующий' },
  { value: 'secretary', label: 'секретарь' }
]

const SAMPLE = `Малыгина М.В., заместитель министра
Иванов Иван Иванович - начальник отдела
1. И.Ю. Павлюченко`

type Action = 'existing' | 'new' | 'skip'

interface RowState {
  action: Action
  /** Кого выбрали, когда подходит несколько человек. */
  personId: string
}

function initialState(row: ParticipantSuggestion, taken: Set<string>): RowState {
  if (row.line.problem) return { action: 'skip', personId: '' }
  if (row.personId) {
    // Человек уже в составе – повторять его незачем.
    if (taken.has(row.personId)) return { action: 'skip', personId: row.personId }
    return { action: 'existing', personId: row.personId }
  }
  // Несколько однофамильцев: пока человек не выбран, строка не добавляется.
  if (row.candidates.length > 0) return { action: 'skip', personId: '' }
  return { action: 'new', personId: '' }
}

export function ParticipantsPaste({
  existing,
  onAdd,
  onClose
}: {
  existing: ParticipantInput[]
  onAdd: (added: ParticipantInput[], role: ParticipantRole) => void
  onClose: () => void
}): JSX.Element {
  const [text, setText] = useState('')
  const [role, setRole] = useState<ParticipantRole>('present')
  const [rows, setRows] = useState<ParticipantSuggestion[] | null>(null)
  const [states, setStates] = useState<RowState[]>([])
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; hint: string } | null>(null)

  const taken = useMemo(
    () =>
      new Set(
        existing.map((item) => item.personId).filter((value): value is string => Boolean(value))
      ),
    [existing]
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const parse = (): void => {
    setBusy(true)
    setFailure(null)
    api
      .parseParticipants(text)
      .then((parsed) => {
        setRows(parsed)
        setStates(parsed.map((row) => initialState(row, taken)))
      })
      .catch((error: unknown) => {
        setFailure({
          message: error instanceof Error ? error.message : String(error),
          hint: 'Список остался неразобранным, в состав ничего не добавлено.'
        })
      })
      .finally(() => setBusy(false))
  }

  const setState = (index: number, part: Partial<RowState>): void => {
    setStates((current) =>
      current.map((state, position) => (position === index ? { ...state, ...part } : state))
    )
  }

  const understood = rows?.filter((row) => !row.line.problem) ?? []
  const unclear = rows?.filter((row) => row.line.problem) ?? []
  const willAdd = states.filter((state) => state.action !== 'skip').length

  const confirm = async (): Promise<void> => {
    if (!rows) return
    setBusy(true)
    setFailure(null)
    try {
      const added: ParticipantInput[] = []
      for (const [index, row] of rows.entries()) {
        const state = states[index]
        if (!state || state.action === 'skip') continue

        let person: Person | undefined
        if (state.action === 'existing') {
          person = row.candidates.find((item) => item.id === state.personId)
          if (!person) continue
        } else {
          person = await api.people.create({
            lastName: row.line.lastName,
            // Имени целиком в списке может и не быть – тогда известна одна буква.
            firstName: row.line.firstName || (row.line.initials[0] ?? ''),
            middleName: row.line.middleName || (row.line.initials[1] ?? ''),
            position: row.line.position,
            email: '',
            phone: '',
            active: true
          })
        }

        added.push({
          personId: person.id,
          role,
          name: nameWithInitials(person),
          // Должность из списка точнее справочника: она на день совещания.
          position: row.line.position || person.position,
          note: ''
        })
      }
      onAdd(added, role)
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : String(error),
        hint: 'Часть участников могла не добавиться, проверьте состав.'
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'var(--overlay)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-participants-title"
        className="flex max-h-full w-[760px] flex-col border border-line-strong bg-surface shadow-pop"
      >
        <header className="border-b border-line px-4 py-3">
          <h2 id="paste-participants-title" className="text-[15px] font-semibold">
            Вставить списком
          </h2>
          <p className="mt-1 text-[12px] leading-[17px] text-ink-2">
            По человеку в строке. Понимаются записи вида «Иванов И.И., начальник отдела», «Иванов
            Иван Иванович - начальник отдела» и «И.И. Иванов», с нумерацией и без. До подтверждения
            в состав ничего не добавляется.
          </p>
        </header>

        <div className="scroll-y flex min-h-0 flex-col gap-3 p-4">
          {failure && <ErrorNote error={failure.message} hint={failure.hint} />}

          {!rows && (
            <>
              <Field label="Список участников">
                <TextArea
                  autoFocus
                  rows={8}
                  aria-label="Список участников"
                  placeholder={SAMPLE}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </Field>
              <Field label="Добавить в раздел">
                <Select<ParticipantRole> value={role} onChange={setRole} options={ROLES} />
              </Field>
            </>
          )}

          {rows && rows.length === 0 && (
            <p className="text-[13px] text-ink-2">
              В тексте не нашлось ни одной строки с человеком. Вернитесь и вставьте список заново.
            </p>
          )}

          {understood.length > 0 && (
            <div className="border border-line">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px] gap-3 border-b border-line bg-surface-2 px-3 py-2 text-[11px] uppercase tracking-[0.06em] text-ink-3">
                <span>Строка</span>
                <span>Человек</span>
                <span>Действие</span>
              </div>
              {rows?.map((row, index) => {
                const state = states[index]
                if (!state || row.line.problem) return null
                const inProtocol = Boolean(state.personId && taken.has(state.personId))
                return (
                  <div
                    key={`${row.line.source}-${index}`}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px] items-start gap-3 border-b border-line px-3 py-2 last:border-b-0"
                  >
                    <span className="min-w-0 text-[12px] leading-[17px] text-ink-2">
                      {row.line.source}
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      {row.candidates.length > 1 ? (
                        <Select<string>
                          aria-label={`Кто это: ${row.line.source}`}
                          value={state.personId}
                          onChange={(value) =>
                            setState(index, {
                              personId: value,
                              action: value ? 'existing' : 'skip'
                            })
                          }
                          options={[
                            { value: '', label: 'выберите человека' },
                            ...row.candidates.map((person) => ({
                              value: person.id,
                              label: `${nameWithInitials(person)}${
                                person.position ? `, ${person.position}` : ''
                              }`
                            }))
                          ]}
                        />
                      ) : (
                        <span className="text-[13px] leading-[18px]">
                          {state.action === 'new'
                            ? `${parsedName(row.line)} – новая запись в справочнике`
                            : row.candidates[0]
                              ? nameWithInitials(row.candidates[0])
                              : parsedName(row.line)}
                        </span>
                      )}
                      {row.line.position && (
                        <span className="text-[11px] leading-[15px] text-ink-3">
                          {row.line.position}
                        </span>
                      )}
                      {inProtocol && (
                        <span className="text-[11px] leading-[15px] text-ink-3">
                          уже в составе протокола
                        </span>
                      )}
                    </span>
                    <Select<Action>
                      aria-label={`Что сделать: ${row.line.source}`}
                      value={state.action}
                      onChange={(action) => setState(index, { action })}
                      options={(
                        [
                          { value: 'existing', label: 'добавить' },
                          { value: 'new', label: 'создать нового' },
                          { value: 'skip', label: 'пропустить' }
                        ] as { value: Action; label: string }[]
                      ).filter(
                        // Добавить существующего можно только тогда, когда он есть.
                        (option) => option.value !== 'existing' || row.candidates.length > 0
                      )}
                    />
                  </div>
                )
              })}
            </div>
          )}

          {unclear.length > 0 && (
            <div className="flex flex-col gap-1 border border-line-strong bg-surface px-3 py-2">
              <span className="text-[12px] font-semibold">
                {withCount(unclear.length, 'строка', 'строки', 'строк')} разобрать не удалось
              </span>
              {unclear.map((row, index) => (
                <span key={`${row.line.source}-${index}`} className="text-[12px] text-ink-2">
                  «{row.line.source}» – {row.line.problem}
                </span>
              ))}
              <span className="text-[11px] text-ink-3">
                Этих людей можно добавить обычным способом, по одному.
              </span>
            </div>
          )}
        </div>

        <footer className="mt-auto flex items-center gap-2 border-t border-line px-4 py-3">
          {!rows ? (
            <Button variant="primary" disabled={busy || text.trim() === ''} onClick={parse}>
              Разобрать список
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                disabled={busy || willAdd === 0}
                onClick={() => void confirm()}
              >
                Добавить участников
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setRows(null)
                  setStates([])
                }}
              >
                Вернуться к тексту
              </Button>
              <span className="text-[12px] text-ink-3">
                {willAdd === 0
                  ? 'Ни одна строка не отмечена к добавлению'
                  : `Будет добавлено: ${withCount(willAdd, 'участник', 'участника', 'участников')}`}
              </span>
            </>
          )}
          <Button className="ml-auto" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
        </footer>
      </div>
    </div>
  )
}
