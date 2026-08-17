import { useState } from 'react'
import type { AgendaItemInput, ParsedTask, Person, Task } from '@shared/types'
import { formatDate } from '@shared/dates'
import { nameWithInitials, surnameWithInitials } from '@shared/names'
import { Button, ErrorNote, Hotkey, TextInput, taskStatusVar } from '../../components/ui'
import { PersonChoice, PersonPicker } from '../../components/PersonPicker'
import { PersonSuggest } from '../../components/PersonSuggest'
import { DateField } from '../../components/DateField'
import { offerUndo } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Карточка вопроса повестки: заголовок, докладчик, СЛУШАЛИ, ВЫСТУПИЛИ,
 * РЕШИЛИ и поручения по вопросу.
 *
 * Разбор РЕШИЛИ ничего не создаёт сам: он показывает предложение с
 * галочками, а записывает только после подтверждения.
 */

interface AgendaCardProps {
  item: AgendaItemInput
  index: number
  total: number
  protocolId: string
  protocolDate: string
  tasks: Task[]
  people: Person[]
  onChange: (item: AgendaItemInput) => void
  onRemove: () => void
  onMove: (direction: -1 | 1) => void
  onTasksChanged: () => void
  /** Сохранить протокол перед созданием поручений: вопросу нужен свой id. */
  ensureSaved: () => Promise<string | null>
}

export function AgendaCard({
  item,
  index,
  total,
  protocolId,
  protocolDate,
  tasks,
  people,
  onChange,
  onRemove,
  onMove,
  onTasksChanged,
  ensureSaved
}: AgendaCardProps): JSX.Element {
  const [collapsed, setCollapsed] = useState(false)
  const [proposals, setProposals] = useState<ParsedTask[] | null>(null)
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const patch = (change: Partial<AgendaItemInput>): void => onChange({ ...item, ...change })

  const parse = (): void => {
    setError(null)
    api
      .parseDecided(item.decided, protocolDate)
      .then((found) => {
        setProposals(found)
        setChosen(new Set(found.map((_, position) => position)))
      })
      .catch((cause: unknown) =>
        setError({
          message: cause instanceof Error ? cause.message : String(cause),
          hint: 'Проверьте текст блока РЕШИЛИ.'
        })
      )
  }

  const confirm = async (): Promise<void> => {
    if (!proposals) return
    setBusy(true)
    setError(null)
    try {
      const savedItemId = await ensureSaved()
      const agendaItemId = savedItemId ?? item.id
      for (const [position, proposal] of proposals.entries()) {
        if (!chosen.has(position)) continue
        await api.tasks.create({
          protocolId,
          agendaItemId,
          itemNumber: proposal.itemNumber,
          assigneeId: proposal.assigneeId,
          assigneeName: proposal.assigneeName,
          text: proposal.text,
          dueDate: proposal.dueDate,
          status: 'new',
          result: ''
        })
      }
      setProposals(null)
      onTasksChanged()
    } catch (cause) {
      setError({
        message: cause instanceof Error ? cause.message : String(cause),
        hint: 'Поручения не созданы, текст протокола не пострадал.'
      })
    } finally {
      setBusy(false)
    }
  }

  const updateProposal = (position: number, change: Partial<ParsedTask>): void => {
    setProposals((current) =>
      current
        ? current.map((proposal, index2) =>
            index2 === position ? { ...proposal, ...change } : proposal
          )
        : current
    )
  }

  return (
    <section
      className="border border-line bg-surface"
      style={{ borderLeft: '3px solid var(--accent)' }}
      data-agenda-card={index}
    >
      <header className="flex h-head-panel items-center gap-[10px] border-b border-line px-3">
        <span className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
          Вопрос {index + 1}
        </span>
        {item.speakers.length > 0 && (
          <span className="truncate text-[12px] text-ink-2">
            {item.speakers.length === 1 ? 'Докладчик' : 'Докладчики'}:{' '}
            {item.speakers.map((person) => person.name).join(', ')}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="quiet"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label="Переместить вопрос выше"
          >
            ↑
          </Button>
          <Button
            variant="quiet"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            aria-label="Переместить вопрос ниже"
          >
            ↓
          </Button>
          <Button variant="quiet" onClick={() => setCollapsed((value) => !value)}>
            {collapsed ? 'Развернуть' : 'Свернуть'}
          </Button>
          <Button variant="quiet" onClick={onRemove} aria-label="Удалить вопрос">
            Удалить
          </Button>
        </div>
      </header>

      {!collapsed && (
        <div className="flex flex-col gap-[10px] p-3">
          <TextInput
            className="h-auto min-h-control py-[6px] text-[14px] font-semibold leading-[19px]"
            placeholder="Заголовок вопроса"
            aria-label={`Заголовок вопроса ${index + 1}`}
            value={item.title}
            onChange={(event) => patch({ title: event.target.value })}
          />

          <Block label={item.speakers.length === 1 ? 'ДОКЛАДЧИК' : 'ДОКЛАДЧИКИ'}>
            <div className="flex flex-wrap items-center gap-2">
              {item.speakers.map((person, position) => (
                <span
                  key={`${person.name}-${position}`}
                  className="flex h-chip items-center gap-2 border border-line-strong bg-paper px-2 text-[12px]"
                >
                  {person.name}
                  <button
                    type="button"
                    className="text-ink-3 hover:text-ink"
                    aria-label={`Убрать докладчика ${person.name}`}
                    onClick={() =>
                      patch({ speakers: item.speakers.filter((_, i) => i !== position) })
                    }
                  >
                    ✕
                  </button>
                </span>
              ))}
              <PersonPicker
                className="w-[260px]"
                placeholder={item.speakers.length === 0 ? 'Фамилия докладчика' : 'Ещё докладчик'}
                exclude={item.speakers
                  .map((person) => person.personId)
                  .filter((id): id is string => !!id)}
                onPick={(person) =>
                  patch({
                    speakers: [
                      ...item.speakers,
                      { personId: person.id, name: nameWithInitials(person) }
                    ]
                  })
                }
              />
            </div>
          </Block>

          <Block label="СЛУШАЛИ">
            <PersonSuggest
              rows={3}
              form="nominative"
              phrases="listened"
              aria-label={`СЛУШАЛИ, вопрос ${index + 1}`}
              value={item.listened}
              onChange={(listened) => patch({ listened })}
            />
          </Block>

          <Block label="ВЫСТУПИЛИ">
            <div className="flex flex-col gap-2">
              {item.spokePeople.map((person, position) => (
                <div
                  key={`${person.name}-${position}`}
                  className="flex items-start gap-2 border-l-2 border-line-strong pl-2"
                >
                  <span className="w-[150px] flex-none pt-[6px] text-[12px] font-semibold">
                    {person.name}
                  </span>
                  <PersonSuggest
                    rows={2}
                    form="nominative"
                    placeholder="Что сказал – пусто, если реплика в общем тексте"
                    aria-label={`Выступление: ${person.name}`}
                    value={person.text}
                    onChange={(text) =>
                      patch({
                        spokePeople: item.spokePeople.map((current, i) =>
                          i === position ? { ...current, text } : current
                        )
                      })
                    }
                  />
                  <button
                    type="button"
                    className="flex-none pt-[6px] text-ink-3 hover:text-ink"
                    aria-label={`Убрать выступившего ${person.name}`}
                    onClick={() =>
                      patch({
                        spokePeople: item.spokePeople.filter((_, i) => i !== position)
                      })
                    }
                  >
                    ✕
                  </button>
                </div>
              ))}
              <PersonPicker
                className="w-[260px]"
                placeholder="Добавить выступившего"
                exclude={item.spokePeople
                  .map((person) => person.personId)
                  .filter((id): id is string => !!id)}
                onPick={(person) =>
                  patch({
                    spokePeople: [
                      ...item.spokePeople,
                      { personId: person.id, name: nameWithInitials(person), text: '' }
                    ]
                  })
                }
              />
              <PersonSuggest
                rows={2}
                form="nominative"
                placeholder="Общий текст блока – то, что не привязано к одному человеку"
                aria-label={`ВЫСТУПИЛИ, общий текст, вопрос ${index + 1}`}
                value={item.spoke}
                onChange={(spoke) => patch({ spoke })}
              />
            </div>
          </Block>

          <Block label="РЕШИЛИ">
            {/* Якорь для замечания «не заполнено РЕШИЛИ» из проверки. */}
            <div data-anchor={item.id ? `agenda:${item.id}:decided` : undefined}>
              <PersonSuggest
                rows={4}
                form="dative"
                phrases="decided"
                aria-label={`РЕШИЛИ, вопрос ${index + 1}`}
                value={item.decided}
                onChange={(decided) => patch({ decided })}
              />
            </div>
          </Block>

          <div className="flex items-center gap-[10px]">
            <Button
              className="border-accent text-accent"
              onClick={parse}
              disabled={!item.decided.trim()}
            >
              Разобрать РЕШИЛИ на поручения
            </Button>
            <Hotkey>Ctrl+R</Hotkey>
          </div>

          {error && <ErrorNote error={error.message} hint={error.hint} />}

          {proposals && (
            <div className="border border-dashed border-accent bg-accent-soft p-[10px]">
              {proposals.length === 0 ? (
                <p className="text-[12px]">
                  Поручений не нашлось: в тексте нет ни фамилии с инициалами, ни срока. Пункты вроде
                  «Принять к сведению» поручениями не считаются.
                </p>
              ) : (
                <>
                  <p className="mb-[10px] text-[12px] font-semibold">
                    Предложенный разбор – {proposals.length}{' '}
                    {proposals.length === 1 ? 'поручение' : 'поручений'}. Ничего не записано, пока
                    вы не подтвердите.
                  </p>
                  <div className="flex flex-col gap-2">
                    {proposals.map((proposal, position) => (
                      <div
                        key={position}
                        // Колонка срока шире прежней: в поле даты, кроме самой
                        // даты, стоят кнопки календаря и очистки.
                        className="grid grid-cols-[24px_minmax(0,1fr)_190px_170px] items-start gap-3 border border-line-strong bg-paper p-[10px]"
                      >
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={chosen.has(position)}
                          aria-label={`Создать поручение: ${proposal.text}`}
                          onChange={() =>
                            setChosen((current) => {
                              const next = new Set(current)
                              if (next.has(position)) next.delete(position)
                              else next.add(position)
                              return next
                            })
                          }
                        />
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-ink-3">Текст поручения</span>
                          <PersonSuggest
                            rows={2}
                            form="dative"
                            phrases="task"
                            aria-label={`Текст поручения ${position + 1}`}
                            value={proposal.text}
                            onChange={(text) => updateProposal(position, { text })}
                          />
                        </label>
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] text-ink-3">Исполнитель</span>
                          <PersonChoice
                            label={`Исполнитель поручения ${position + 1}`}
                            placeholder="уточните"
                            person={
                              people.find((person) => person.id === proposal.assigneeId) ?? null
                            }
                            onPick={(person) =>
                              updateProposal(position, {
                                assigneeId: person.id,
                                assigneeName: surnameWithInitials(person),
                                needsReview: false
                              })
                            }
                            onClear={() =>
                              updateProposal(position, {
                                assigneeId: null,
                                assigneeName: '',
                                needsReview: true
                              })
                            }
                          />
                          {proposal.needsReview && (
                            <span className="text-[11px] text-ink-2">{proposal.reviewReason}</span>
                          )}
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] text-ink-3">Срок</span>
                          <DateField
                            aria-label={`Срок поручения ${position + 1}`}
                            value={proposal.dueDate ?? ''}
                            onChange={(dueDate) =>
                              updateProposal(position, { dueDate: dueDate || null })
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <div className="mt-[10px] flex items-center gap-2">
                {proposals.length > 0 && (
                  <Button variant="primary" onClick={() => void confirm()} disabled={busy}>
                    Подтвердить
                  </Button>
                )}
                <Button onClick={() => setProposals(null)}>Отклонить</Button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-[6px]">
            <span className="text-[11px] uppercase tracking-[0.08em] text-ink-3">
              Поручения по вопросу – {tasks.length}
            </span>
            {tasks.map((task) => (
              <div
                key={task.id}
                data-anchor={`task:${task.id}`}
                tabIndex={-1}
                className="flex h-control items-center gap-3 border border-line bg-paper px-[10px]"
                style={{ borderLeft: `3px solid ${taskStatusVar(task.status)}` }}
              >
                <span className="min-w-0 flex-1 truncate text-[13px]">{task.text}</span>
                <span className="text-[12px] text-ink-2">{task.assigneeName || '–'}</span>
                <span className="font-mono text-[12px] text-ink-2">
                  {formatDate(task.dueDate) || 'без срока'}
                </span>
                <button
                  type="button"
                  className="text-[12px] text-ink-3 hover:text-overdue"
                  aria-label={`Удалить поручение: ${task.text}`}
                  onClick={() => {
                    void api.tasks.remove(task.id).then(async (removed) => {
                      if (!removed) return
                      onTasksChanged()
                      await offerUndo(onTasksChanged)
                    })
                  }}
                >
                  ✕
                </button>
              </div>
            ))}

            <NewTaskRow
              people={people}
              disabled={busy}
              onAdd={async (draft) => {
                const savedItemId = await ensureSaved()
                await api.tasks.create({
                  protocolId,
                  agendaItemId: savedItemId ?? item.id,
                  itemNumber: '',
                  assigneeId: draft.assigneeId,
                  assigneeName: draft.assigneeName,
                  text: draft.text,
                  dueDate: draft.dueDate,
                  status: 'new',
                  result: ''
                })
                onTasksChanged()
              }}
            />
          </div>
        </div>
      )}
    </section>
  )
}

interface TaskDraft {
  text: string
  assigneeId: string | null
  assigneeName: string
  dueDate: string | null
}

/** Ручное добавление поручения, когда разбор не нужен или не сработал. */
function NewTaskRow({
  people,
  disabled,
  onAdd
}: {
  people: Person[]
  disabled: boolean
  onAdd: (draft: TaskDraft) => Promise<void>
}): JSX.Element {
  const [text, setText] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const add = (): void => {
    if (!text.trim()) {
      setError('Впишите, что нужно сделать')
      return
    }
    const person = people.find((item) => item.id === assigneeId)
    setBusy(true)
    setError(null)
    void onAdd({
      text: text.trim(),
      assigneeId: person?.id ?? null,
      assigneeName: person ? surnameWithInitials(person) : '',
      dueDate: dueDate || null
    })
      .then(() => {
        setText('')
        setAssigneeId('')
        setDueDate('')
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[minmax(0,1fr)_190px_150px_auto] items-start gap-2">
        <TextInput
          placeholder="Новое поручение"
          aria-label="Текст нового поручения"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') add()
          }}
        />
        <PersonChoice
          label="Исполнитель нового поручения"
          placeholder="исполнитель"
          person={people.find((person) => person.id === assigneeId) ?? null}
          onPick={(person) => setAssigneeId(person.id)}
          onClear={() => setAssigneeId('')}
        />
        <DateField aria-label="Срок нового поручения" value={dueDate} onChange={setDueDate} />
        <Button onClick={add} disabled={disabled || busy}>
          Добавить
        </Button>
      </div>
      {error && <span className="text-[11px] text-overdue">{error}</span>}
    </div>
  )
}

function Block({ label, children }: { label: string; children: JSX.Element }): JSX.Element {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-start gap-3">
      <span className="pt-2 font-mono text-[12px] leading-4 tracking-[0.08em] text-ink-2">
        {label}
      </span>
      {children}
    </div>
  )
}
