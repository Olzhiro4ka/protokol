import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type {
  ActivityEntry,
  Attachment,
  ExportedFile,
  Highlight,
  HighlightField,
  LabelColor,
  ProtocolFull
} from '@shared/types'
import { formatDate, formatStamp, isOverdue } from '@shared/dates'
import { TopBar } from '../../components/TopBar'
import {
  Button,
  ErrorNote,
  Loading,
  TagBadge,
  labelColorVar,
  taskStatusVar
} from '../../components/ui'
import { DocumentSheet } from '../../components/DocumentSheet'
import { SignDialog } from '../../components/SignDialog'
import { DuplicateDialog } from '../../components/DuplicateDialog'
import { VersionsPanel } from './VersionsPanel'
import { useSignFlow } from '../../hooks/useSignFlow'
import { useShortcuts } from '../../shortcuts'
import { useAppStore } from '../../stores/app'
import { offerUndo } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Просмотр протокола: лист по центру, справа метки, поручения, вложения
 * и история изменений. Выделение текста мышью даёт меню маркера с заметкой.
 */

interface PendingSelection {
  field: HighlightField
  agendaItemId: string
  start: number
  end: number
  quote: string
  x: number
  y: number
}

export function ProtocolViewPage(): JSX.Element {
  const { id } = useParams<{ id: string }>()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const tags = useAppStore((state) => state.tags)
  const documentFormat = useAppStore((state) => state.document)
  const refreshShell = useAppStore((state) => state.refresh)
  const bumpData = useAppStore((state) => state.bumpData)

  const [protocol, setProtocol] = useState<ProtocolFull | null>(null)
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)
  const [selection, setSelection] = useState<PendingSelection | null>(null)
  const [note, setNote] = useState('')
  const [color, setColor] = useState<LabelColor>(2)
  const [view, setView] = useState<'document' | 'form' | 'versions'>('document')
  const [printing, setPrinting] = useState<'' | 'pdf' | 'print'>('')
  const [printResult, setPrintResult] = useState<{
    text: string
    file: ExportedFile | null
  } | null>(null)
  const [printError, setPrintError] = useState<{ message: string; hint: string } | null>(null)
  const [duplicating, setDuplicating] = useState(false)
  // Перечитывание объявлено ниже подписания, поэтому ссылка.
  const loadRef = useRef<() => Promise<void>>(async () => undefined)

  /** Общая часть двух действий печати: занятость, отчёт и разбор ошибки. */
  const runPrint = useCallback(
    async (
      what: 'pdf' | 'print',
      job: () => Promise<{ text: string; file: ExportedFile | null }>
    ): Promise<void> => {
      setPrinting(what)
      setPrintResult(null)
      setPrintError(null)
      try {
        setPrintResult(await job())
      } catch (cause) {
        setPrintError({
          message: cause instanceof Error ? cause.message : String(cause),
          hint:
            what === 'pdf'
              ? 'Проверьте, что папка выгрузки доступна на запись.'
              : 'Проверьте, что в системе настроен хотя бы один принтер.'
        })
      } finally {
        setPrinting('')
      }
    },
    []
  )

  const printProtocol = useCallback(async (): Promise<void> => {
    if (!id) return
    await runPrint('print', async () => {
      const result = await api.print.dialog({ kind: 'protocol', protocolId: id })
      return {
        text: result.printed ? 'Печать отправлена на принтер.' : 'Печать отменена.',
        file: null
      }
    })
  }, [id, runPrint])

  const savePdf = useCallback(async (): Promise<void> => {
    if (!id) return
    await runPrint('pdf', async () => {
      const file = await api.print.pdf({ kind: 'protocol', protocolId: id })
      return { text: `Сохранено в PDF: ${file.name}`, file }
    })
  }, [id, runPrint])

  const afterSigned = useCallback(async () => {
    void refreshShell()
    await loadRef.current()
  }, [refreshShell])

  const signing = useSignFlow({ protocolId: id ?? null, onSigned: afterSigned })

  const load = useCallback(async () => {
    if (!id) return
    try {
      const [loaded, marks, files, log] = await Promise.all([
        api.protocols.get(id),
        api.highlights.list(id),
        api.attachments.list(id),
        api.activity(id)
      ])
      if (!loaded) throw new Error('Протокол не найден')
      setProtocol(loaded)
      setHighlights(marks)
      setAttachments(files)
      setActivity(log)
      setError(null)
    } catch (cause) {
      setError({
        message: cause instanceof Error ? cause.message : String(cause),
        hint: 'Вернитесь к списку протоколов.'
      })
    }
  }, [id])

  useEffect(() => {
    loadRef.current = load
    void load()
  }, [load])

  // Печать – из общего реестра клавиш.
  useShortcuts({ print: () => void printProtocol() })

  // Палитра приводит сюда с признаком «сразу открыть копирование».
  useEffect(() => {
    if (search.get('duplicate') === '1') setDuplicating(true)
  }, [search])

  if (error) {
    return (
      <>
        <TopBar title="Протокол" />
        <div className="p-page-pad">
          <ErrorNote error={error.message} hint={error.hint} />
          <Button className="mt-3" onClick={() => navigate('/protocols')}>
            К списку протоколов
          </Button>
        </div>
      </>
    )
  }

  if (!protocol) {
    return (
      <>
        <TopBar title="Протокол" />
        <Loading what="Загружаем протокол" />
      </>
    )
  }

  const saveHighlight = async (): Promise<void> => {
    if (!selection || !id) return
    await api.highlights.create({
      protocolId: id,
      agendaItemId: selection.agendaItemId,
      field: selection.field,
      startOffset: selection.start,
      endOffset: selection.end,
      quote: selection.quote,
      color,
      note,
      author: protocol.participants.find((person) => person.role === 'secretary')?.name ?? ''
    })
    setSelection(null)
    setNote('')
    await load()
  }

  const setStatus = async (status: ProtocolFull['status']): Promise<void> => {
    if (!id) return
    await api.protocols.setStatus(id, status)
    void refreshShell()
    await load()
  }

  const appliedTagIds = new Set(protocol.tags.map((tag) => tag.id))

  return (
    <>
      {duplicating && (
        <DuplicateDialog
          protocolId={protocol.id}
          title={`№ ${protocol.number} от ${formatDate(protocol.date)}`}
          onClose={() => setDuplicating(false)}
          onCreated={(createdId) => {
            setDuplicating(false)
            void refreshShell()
            navigate(`/protocols/${createdId}/edit`)
          }}
        />
      )}

      {signing.issues && (
        <SignDialog
          issues={signing.issues}
          busy={signing.busy}
          // Поля правятся в редакторе, поэтому замечание ведёт туда – якорь
          // едет в адресе, и редактор сам доводит до нужного поля.
          onFix={(anchor) => {
            signing.close()
            navigate(`/protocols/${protocol.id}/edit?anchor=${encodeURIComponent(anchor)}`)
          }}
          onSignAnyway={() => void signing.signAnyway()}
          onClose={signing.close}
        />
      )}

      <TopBar
        title={`Протокол № ${protocol.number} от ${formatDate(protocol.date)}`}
        subtitle={
          protocol.status === 'signed' && protocol.signedAt
            ? `подписан ${formatStamp(protocol.signedAt)}`
            : protocol.status === 'draft'
              ? 'черновик'
              : 'в архиве'
        }
        back={
          <Button variant="quiet" onClick={() => navigate('/protocols')}>
            ← Протоколы
          </Button>
        }
        actions={
          <div className="flex h-seg border border-line-strong">
            {(
              [
                ['form', 'Форма'],
                ['document', 'Документ'],
                ['versions', 'Редакции']
              ] as [typeof view, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`px-[14px] text-[12px] ${
                  view === value ? 'bg-accent font-semibold text-on-accent' : 'bg-paper text-ink-2'
                }`}
                onClick={() => setView(value)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      <div className="flex min-h-0 flex-1">
        <div className="scroll-y relative flex min-h-0 flex-1 flex-col items-center bg-bg px-4 py-6">
          {view === 'versions' ? (
            <VersionsPanel
              protocolId={protocol.id}
              format={documentFormat}
              reloadToken={`${protocol.status}-${protocol.updatedAt}`}
            />
          ) : view === 'document' ? (
            <DocumentSheet
              protocol={protocol}
              participants={protocol.participants}
              agenda={protocol.agenda}
              tasks={protocol.tasks}
              format={documentFormat}
              highlights={highlights}
              onSelect={(found) =>
                setSelection({
                  ...found,
                  x: 0,
                  y: 0
                })
              }
            />
          ) : (
            <div className="w-sheet">
              <Button variant="primary" onClick={() => navigate(`/protocols/${protocol.id}/edit`)}>
                Открыть в редакторе
              </Button>
              <p className="mt-3 text-[13px] leading-5 text-ink-2">
                Подписанный протокол правится только после возврата в черновик – так в истории
                остаётся след.
              </p>
            </div>
          )}

          {selection && (
            <div className="fixed bottom-6 left-1/2 z-20 w-[420px] -translate-x-1/2 border border-ink-3 bg-surface p-3 shadow-pop">
              <p className="mb-2 text-[11px] uppercase tracking-[0.08em] text-ink-3">
                Выделение маркером
              </p>
              <p className="mb-2 line-clamp-3 text-[12px] leading-[17px] text-ink-2">
                «{selection.quote}»
              </p>
              <div className="mb-2 flex gap-[6px]">
                {([1, 2, 3, 4, 5, 6, 7, 8] as LabelColor[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={`Цвет маркера ${value}`}
                    className="h-6 w-6"
                    style={{
                      background: labelColorVar(value),
                      outline: color === value ? '2px solid var(--accent)' : 'none',
                      outlineOffset: '2px'
                    }}
                    onClick={() => setColor(value)}
                  />
                ))}
              </div>
              <textarea
                className="mb-2 w-full border border-line-strong bg-paper px-2 py-1 text-[12px]"
                rows={2}
                placeholder="Заметка к выделению"
                aria-label="Заметка к выделению"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => void saveHighlight()}>
                  Сохранить
                </Button>
                <Button onClick={() => setSelection(null)}>Отмена</Button>
              </div>
            </div>
          )}
        </div>

        <aside className="scroll-y flex w-panel flex-none flex-col border-l border-line bg-surface">
          <Section title="Метки">
            <div className="flex flex-wrap gap-[6px]">
              {protocol.tags.map((tag) => (
                <TagBadge
                  key={tag.id}
                  name={tag.name}
                  color={tag.color}
                  auto={tag.auto}
                  onRemove={() => {
                    void api.tags.setOnProtocol(protocol.id, tag.id, false).then(load)
                  }}
                />
              ))}
              <select
                className="h-chip border border-dashed border-line-strong bg-transparent px-2 text-[12px] text-ink-3"
                value=""
                aria-label="Поставить метку"
                onChange={(event) => {
                  if (!event.target.value) return
                  void api.tags.setOnProtocol(protocol.id, event.target.value, true).then(load)
                }}
              >
                <option value="">+ метка</option>
                {tags
                  .filter((tag) => !appliedTagIds.has(tag.id))
                  .map((tag) => (
                    <option key={tag.id} value={tag.id}>
                      {tag.name}
                    </option>
                  ))}
              </select>
            </div>
          </Section>

          <Section title={`Поручения по протоколу – ${protocol.tasks.length}`}>
            <div className="flex flex-col gap-2">
              {protocol.tasks.length === 0 && (
                <p className="text-[12px] text-ink-3">Поручений по протоколу нет.</p>
              )}
              {protocol.tasks.map((task) => {
                const late = isOverdue(task.dueDate, task.status)
                return (
                  <div
                    key={task.id}
                    className="flex flex-col gap-[3px] border border-line bg-paper px-[10px] py-2"
                    style={{
                      borderLeft: `3px solid ${late ? 'var(--st-overdue)' : taskStatusVar(task.status)}`
                    }}
                  >
                    <span className="text-[12px] leading-[17px]">{task.text}</span>
                    <span className="flex gap-[10px] text-[11px] text-ink-3">
                      <span>{task.assigneeName || 'исполнитель не указан'}</span>
                      <span
                        className="font-mono"
                        style={late ? { color: 'var(--st-overdue)' } : undefined}
                      >
                        {formatDate(task.dueDate) || 'без срока'}
                        {late ? ' · просрочено' : ''}
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </Section>

          <Section title={`Вложения – ${attachments.length}`}>
            <div className="flex flex-col gap-2">
              {attachments.map((file) => (
                <div key={file.id} className="flex items-center gap-[10px] text-[12px]">
                  <span
                    className="h-6 w-5 flex-none border border-line-strong bg-paper"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">{file.fileName}</span>
                  <span className="font-mono text-ink-3">{Math.round(file.size / 1024)} КБ</span>
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => void api.attachments.reveal(file.id)}
                  >
                    показать
                  </button>
                  <button
                    type="button"
                    className="text-ink-3 hover:text-overdue"
                    aria-label={`Удалить вложение ${file.fileName}`}
                    onClick={() => void api.attachments.remove(file.id).then(load)}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <Button onClick={() => void api.attachments.add(protocol.id).then(load)}>
                Добавить файл
              </Button>
            </div>
          </Section>

          <Section title="История изменений">
            <div className="flex flex-col gap-2">
              {activity.length === 0 && <p className="text-[12px] text-ink-3">Записей пока нет.</p>}
              {activity.map((entry) => (
                <div key={entry.id} className="flex gap-[10px] text-[12px]">
                  <span className="w-[92px] flex-none font-mono text-ink-3">
                    {formatStamp(entry.at)}
                  </span>
                  <span className="text-ink-2">{entry.action}</span>
                </div>
              ))}
            </div>
          </Section>

          <div className="mt-auto flex flex-col gap-2 border-t border-line p-[14px]">
            {printError && <ErrorNote error={printError.message} hint={printError.hint} />}
            {printResult && (
              <div className="flex flex-col gap-1 border border-line-strong bg-paper px-[10px] py-2">
                <span className="text-[12px] leading-[17px]">{printResult.text}</span>
                {printResult.file && (
                  <button
                    type="button"
                    className="self-start text-[12px] text-accent hover:underline"
                    onClick={() => void api.exportDocs.reveal(printResult.file?.path ?? '')}
                  >
                    показать в папке
                  </button>
                )}
              </div>
            )}
            <Button
              variant="primary"
              onClick={() => navigate(`/export?kind=protocol&id=${protocol.id}`)}
            >
              Выгрузить протокол
            </Button>
            <Button onClick={() => navigate(`/export?kind=extract-batch&id=${protocol.id}`)}>
              Выписки участникам
            </Button>
            <Button onClick={() => setDuplicating(true)}>Создать по образцу</Button>
            <Button onClick={() => void printProtocol()} disabled={printing !== ''}>
              {printing === 'print' ? 'Готовим документ…' : 'Печать'}
            </Button>
            <Button onClick={() => void savePdf()} disabled={printing !== ''}>
              {printing === 'pdf' ? 'Готовим документ…' : 'Сохранить в PDF'}
            </Button>
            {protocol.status === 'draft' ? (
              <Button disabled={signing.busy} onClick={() => void signing.start()}>
                Подписать
              </Button>
            ) : (
              <Button onClick={() => void setStatus('draft')}>Вернуть в черновик</Button>
            )}
            <Button
              variant="danger"
              onClick={() => {
                void api.protocols.deleteMany([protocol.id]).then(async (removed) => {
                  if (removed === 0) return
                  void refreshShell()
                  navigate('/protocols')
                  // Экран уже сменился, поэтому возврат обновляет данные
                  // общим счётчиком: список протоколов перечитает себя сам.
                  await offerUndo(() => {
                    bumpData()
                    void refreshShell()
                  })
                })
              }}
            >
              Удалить протокол
            </Button>
          </div>
        </aside>
      </div>
    </>
  )
}

function Section({ title, children }: { title: string; children: JSX.Element }): JSX.Element {
  return (
    <div className="flex flex-col gap-2 border-b border-line p-[14px]">
      <h2 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">{title}</h2>
      {children}
    </div>
  )
}
