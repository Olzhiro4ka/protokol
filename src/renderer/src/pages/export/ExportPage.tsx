import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { ExportKind, ExportedFile, Person, TaskRow } from '@shared/types'
import { formatDate } from '@shared/dates'
import { TopBar } from '../../components/TopBar'
import { Button, ErrorNote, Field, Loading, TextInput } from '../../components/ui'
import { DocumentSheet } from '../../components/DocumentSheet'
import { DateField } from '../../components/DateField'
import { PersonChoice } from '../../components/PersonPicker'
import { useAction, useAsync } from '../../hooks/useAsync'
import { useAppStore } from '../../stores/app'
import { api } from '../../api'

/**
 * Выгрузка: слева что и куда выгружаем, справа предпросмотр того же
 * документа, который окажется в файле. Отправляет письмо человек сам –
 * приложение только кладёт файл в папку и показывает её.
 *
 * Форматов два, Word и PDF. Состав и порядок документа у них общие: и то и
 * другое собирается из одних и тех же данных одним и тем же порядком блоков.
 */

const KIND_LABEL: Record<ExportKind, string> = {
  protocol: 'Протокол целиком',
  extract: 'Выписка одному участнику',
  'extract-batch': 'Выписки всем участникам',
  'task-summary': 'Сводка поручений'
}

export function ExportPage(): JSX.Element {
  const navigate = useNavigate()
  const [params] = useSearchParams()

  const [kind, setKind] = useState<ExportKind>((params.get('kind') as ExportKind) || 'protocol')
  const [protocolId, setProtocolId] = useState(params.get('id') ?? '')
  const [personId, setPersonId] = useState(params.get('personId') ?? '')
  const [periodFrom, setPeriodFrom] = useState('')
  const [periodTo, setPeriodTo] = useState('')
  const [dir, setDir] = useState('')
  const [files, setFiles] = useState<ExportedFile[]>([])
  /** В каком формате сделаны файлы, показанные внизу. */
  const [madeFormat, setMadeFormat] = useState<'word' | 'pdf'>('word')

  const documentFormat = useAppStore((state) => state.document)
  const defaultDir = useAsync(() => api.exportDocs.defaultDir(), [])
  const protocols = useAsync(() => api.protocols.list({ limit: 500 }), [])
  const people = useAsync<Person[]>(() => api.people.list(), [])
  const action = useAction()

  useEffect(() => {
    if (!protocolId && protocols.data && protocols.data[0]) setProtocolId(protocols.data[0].id)
  }, [protocols.data, protocolId])

  const protocol = useAsync(
    () => (protocolId ? api.protocols.get(protocolId) : Promise.resolve(null)),
    [protocolId]
  )

  const summaryTasks = useAsync<TaskRow[]>(
    () =>
      kind === 'task-summary'
        ? api.tasks.list({
            assigneeId: personId || null,
            dueFrom: periodFrom || null,
            dueTo: periodTo || null
          })
        : Promise.resolve([]),
    [kind, personId, periodFrom, periodTo]
  )

  const targetDir = dir || defaultDir.data || ''

  const needsProtocol = kind !== 'task-summary'
  const canRun = needsProtocol ? Boolean(protocolId) : true

  const recipients = useMemo(
    () => (protocol.data?.participants ?? []).filter((person) => person.role !== 'absent'),
    [protocol.data]
  )

  const runExport = (): void => {
    setFiles([])
    setMadeFormat('word')
    action.run(async () => {
      const made = await api.exportDocs.run({
        kind,
        protocolId: needsProtocol ? protocolId : null,
        personId: kind === 'extract' || kind === 'task-summary' ? personId || null : null,
        periodFrom: periodFrom || null,
        periodTo: periodTo || null,
        dir: dir || null
      })
      setFiles(made)
    })
  }

  /**
   * PDF собирается по одному файлу на документ, поэтому выписки всем
   * участникам печатаются пачкой здесь: столько вызовов, сколько получателей.
   */
  const runPdf = (): void => {
    setFiles([])
    setMadeFormat('pdf')
    action.run(async () => {
      const made: ExportedFile[] = []
      if (kind === 'extract-batch') {
        if (recipients.length === 0) {
          throw new Error('В протоколе нет участников, кому делать выписки')
        }
        for (const person of recipients) {
          made.push(
            await api.print.pdf({
              kind: 'extract',
              protocolId,
              personId: person.personId ?? person.id,
              dir: dir || null
            })
          )
        }
      } else if (kind === 'task-summary') {
        made.push(
          await api.print.pdf({
            kind: 'tasks',
            personId: personId || null,
            periodFrom: periodFrom || null,
            periodTo: periodTo || null,
            dir: dir || null
          })
        )
      } else {
        made.push(
          await api.print.pdf({
            kind: kind === 'extract' ? 'extract' : 'protocol',
            protocolId,
            personId: kind === 'extract' ? personId || null : null,
            dir: dir || null
          })
        )
      }
      setFiles(made)
    })
  }

  return (
    <>
      <TopBar
        title="Выгрузка"
        back={
          <Button variant="quiet" onClick={() => navigate(-1)}>
            ← Назад
          </Button>
        }
      />

      <div className="flex min-h-0 flex-1">
        <div className="scroll-y flex w-[420px] flex-none flex-col gap-3 border-r border-line bg-surface p-page-pad">
          <Field label="Что выгружаем">
            <select
              className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as ExportKind)
                setFiles([])
              }}
            >
              {(Object.keys(KIND_LABEL) as ExportKind[]).map((value) => (
                <option key={value} value={value}>
                  {KIND_LABEL[value]}
                </option>
              ))}
            </select>
          </Field>

          {needsProtocol && (
            <Field label="Протокол">
              <select
                className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                value={protocolId}
                onChange={(event) => setProtocolId(event.target.value)}
              >
                <option value="">выберите протокол</option>
                {(protocols.data ?? []).map((row) => (
                  <option key={row.id} value={row.id}>
                    № {row.number} от {formatDate(row.date)}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {kind === 'extract' && (
            <Field label="Кому выписка" hint="Список – участники выбранного протокола.">
              <select
                className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                value={personId}
                onChange={(event) => setPersonId(event.target.value)}
              >
                <option value="">выберите участника</option>
                {recipients.map((person) => (
                  <option key={person.id} value={person.personId ?? person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {kind === 'task-summary' && (
            <>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] leading-[14px] text-ink-3">Исполнитель</span>
                <PersonChoice
                  label="Исполнитель для сводки"
                  placeholder="все исполнители"
                  person={(people.data ?? []).find((person) => person.id === personId) ?? null}
                  onPick={(person) => setPersonId(person.id)}
                  onClear={() => setPersonId('')}
                />
                <span className="text-[11px] leading-[14px] text-ink-3">
                  Пусто – сводка по всем.
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] leading-[14px] text-ink-3">Срок с</span>
                  <DateField aria-label="Срок с" value={periodFrom} onChange={setPeriodFrom} />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] leading-[14px] text-ink-3">Срок по</span>
                  <DateField aria-label="Срок по" value={periodTo} onChange={setPeriodTo} />
                </div>
              </div>
            </>
          )}

          <Field label="Папка" hint="По умолчанию – папка exports рядом с базой.">
            <div className="flex gap-2">
              <TextInput
                value={targetDir}
                readOnly
                aria-label="Папка для сохранения"
                className="font-mono text-[12px]"
              />
              <Button
                onClick={() =>
                  action.run(async () => {
                    const chosen = await api.exportDocs.chooseDir()
                    if (chosen) setDir(chosen)
                  })
                }
              >
                Выбрать
              </Button>
            </div>
          </Field>

          {action.error && <ErrorNote error={action.error.message} hint={action.error.hint} />}

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={runExport} disabled={!canRun || action.busy}>
              Выгрузить в Word
            </Button>
            <Button onClick={runPdf} disabled={!canRun || action.busy}>
              Выгрузить в PDF
            </Button>
            {!canRun && (
              <span className="self-center text-[12px] text-ink-3">Сначала выберите протокол.</span>
            )}
          </div>

          {files.length > 0 && (
            <div className="flex flex-col gap-2 border border-line-strong bg-paper p-3">
              <p className="text-[13px] font-semibold">
                Готово, файлов: {files.length} ({madeFormat === 'pdf' ? 'PDF' : 'Word'}). Отправьте
                их сами – приложение писем не шлёт.
              </p>
              {files.map((file) => (
                <div key={file.path} className="flex items-center gap-2 text-[12px]">
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="font-mono text-ink-3">{Math.round(file.size / 1024)} КБ</span>
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => void api.exportDocs.reveal(file.path)}
                  >
                    показать в папке
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="scroll-y flex min-h-0 flex-1 flex-col items-center bg-bg px-4 py-6">
          {needsProtocol ? (
            protocol.loading ? (
              <Loading what="Загружаем протокол" />
            ) : protocol.data ? (
              kind === 'extract-batch' ? (
                <div className="flex w-sheet flex-col gap-3">
                  <h2 className="text-[15px] font-semibold">
                    Будет создано файлов: {recipients.length}
                  </h2>
                  <p className="text-[13px] leading-5 text-ink-2">
                    По одной выписке на участника. В выписку попадают только те вопросы, где человек
                    выступал или получил поручение, и только его поручения.
                  </p>
                  <div className="border border-line bg-surface">
                    {recipients.map((person) => (
                      <div
                        key={person.id}
                        className="flex items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0"
                      >
                        <span className="w-[180px] flex-none truncate">{person.name}</span>
                        <span className="min-w-0 flex-1 truncate text-[12px] text-ink-3">
                          {person.position || 'должность не указана'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <DocumentSheet
                  protocol={protocol.data}
                  participants={protocol.data.participants}
                  agenda={protocol.data.agenda}
                  tasks={protocol.data.tasks}
                  format={documentFormat}
                />
              )
            ) : (
              <p className="p-page-pad text-[13px] text-ink-3">
                Выберите протокол – здесь появится предпросмотр документа.
              </p>
            )
          ) : (
            <div className="flex w-sheet flex-col gap-3">
              <h2 className="text-[15px] font-semibold">
                В сводку попадёт поручений: {summaryTasks.data?.length ?? 0}
              </h2>
              {(summaryTasks.data ?? []).length === 0 ? (
                <p className="text-[13px] text-ink-2">
                  Под выбранные условия не попало ни одного поручения. Расширьте период или выберите
                  всех исполнителей.
                </p>
              ) : (
                <div className="border border-line bg-surface">
                  {(summaryTasks.data ?? []).map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0"
                    >
                      <span className="w-[92px] flex-none font-mono text-[12px]">
                        {formatDate(task.dueDate) || 'без срока'}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{task.text}</span>
                      <span className="w-[150px] flex-none truncate text-[12px] text-ink-3">
                        {task.assigneeName || 'исполнитель не указан'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
