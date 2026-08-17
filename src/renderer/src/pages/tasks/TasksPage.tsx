import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Person, ProtocolRow, TaskFilter, TaskRow, TaskStatus } from '@shared/types'
import { TASK_STATUS_LABEL } from '@shared/types'
import { formatDate, overdueLabel, today, weekRange } from '@shared/dates'
import { surnameWithInitials } from '@shared/names'
import { TopBar } from '../../components/TopBar'
import {
  Button,
  EmptyState,
  ErrorNote,
  Field,
  Loading,
  TagBadge,
  TagStrip,
  TaskStatusDot,
  TextArea,
  taskStatusVar
} from '../../components/ui'
import { DateField } from '../../components/DateField'
import { PersonChoice } from '../../components/PersonPicker'
import { PersonSuggest } from '../../components/PersonSuggest'
import { useAction, useAsync } from '../../hooks/useAsync'
import { useAppStore } from '../../stores/app'
import { offerUndo } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Поручения: доска по статусам с перетаскиванием и таблица со всеми полями.
 * Отметить выполненным можно только вместе с результатом – иначе через
 * полгода никто не вспомнит, чем дело кончилось.
 */

const COLUMNS: TaskStatus[] = ['new', 'in_progress', 'done', 'cancelled']

/**
 * Наименьшая ширина таблицы: 104+220+180+130+160+92 колонок и 28 полей.
 * Уже этого таблица не сжимается, а прокручивается вбок – колонка, ужатая
 * до нуля, выглядит как поломка, а полоса прокрутки понятна.
 */
const MIN_TABLE = 914

export function TasksPage(): JSX.Element {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const tags = useAppStore((state) => state.tags)
  const now = today()

  const [view, setView] = useState<'board' | 'table'>('board')
  const [assigneeId, setAssigneeId] = useState('')
  const [tagId, setTagId] = useState('')
  const [dueFrom, setDueFrom] = useState(params.get('week') ? weekRange(now).from : '')
  const [dueTo, setDueTo] = useState(params.get('week') ? weekRange(now).to : '')
  const [onlyOverdue, setOnlyOverdue] = useState(params.get('overdue') === '1')
  const [statuses, setStatuses] = useState<TaskStatus[]>([])
  const [openTask, setOpenTask] = useState<{ task: TaskRow; askResult: boolean } | null>(null)
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null)

  const filter = useMemo<TaskFilter>(
    () => ({
      assigneeId: assigneeId || null,
      tagId: tagId || null,
      dueFrom: dueFrom || null,
      dueTo: dueTo || null,
      status: statuses.length ? statuses : null,
      onlyOverdue
    }),
    [assigneeId, tagId, dueFrom, dueTo, statuses, onlyOverdue]
  )

  // dataVersion в зависимостях: возврат отменённого удаления меняет базу
  // мимо этого экрана, и список надо перечитать.
  const dataVersion = useAppStore((state) => state.dataVersion)
  const tasks = useAsync(() => api.tasks.list(filter), [filter, dataVersion])
  const people = useAsync<Person[]>(() => api.people.list(), [dataVersion])
  const action = useAction()

  const list = tasks.data ?? []
  const filtersActive =
    Boolean(assigneeId || tagId || dueFrom || dueTo || onlyOverdue) || statuses.length > 0

  const reload = (): void => {
    tasks.reload()
    setOpenTask(null)
  }

  const resetFilters = (): void => {
    setAssigneeId('')
    setTagId('')
    setDueFrom('')
    setDueTo('')
    setOnlyOverdue(false)
    setStatuses([])
  }

  const moveTo = (task: TaskRow, status: TaskStatus): void => {
    if (task.status === status) return
    if (status === 'done') {
      setOpenTask({ task, askResult: true })
      return
    }
    action.run(() => api.tasks.setStatus(task.id, status), reload)
  }

  /*
   * Экран может быть уже открыт, когда сюда приводят счётчик «Сегодня» или
   * нажатие на уведомление о сроках. Тогда меняется только строка запроса,
   * и фильтры надо переставить – иначе переход выглядит как ничего не
   * сделавший.
   */
  const query = params.toString()
  useEffect(() => {
    setOnlyOverdue(params.get('overdue') === '1')
    setDueFrom(params.get('week') ? weekRange(now).from : '')
    setDueTo(params.get('week') ? weekRange(now).to : '')
    // params – это разбор той же строки запроса, отдельной зависимостью не является.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, now])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpenTask(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <TopBar
        title="Поручения"
        subtitle={tasks.data ? `${list.length} поручений под фильтрами` : ''}
        actions={
          <div className="flex h-seg border border-line-strong">
            <button
              type="button"
              className={`px-[14px] text-[12px] ${view === 'board' ? 'bg-accent font-semibold text-on-accent' : 'bg-paper text-ink-2'}`}
              onClick={() => setView('board')}
            >
              Доска
            </button>
            <button
              type="button"
              className={`px-[14px] text-[12px] ${view === 'table' ? 'bg-accent font-semibold text-on-accent' : 'bg-paper text-ink-2'}`}
              onClick={() => setView('table')}
            >
              Таблица
            </button>
          </div>
        }
      />

      {/* Фильтры переносятся на вторую строку, а не уходят за край окна. */}
      <div className="flex min-h-filterbar flex-none flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-[6px]">
        <Chip label="исполнитель">
          <select
            className="bg-transparent text-[12px] text-ink outline-none"
            value={assigneeId}
            aria-label="Исполнитель"
            onChange={(event) => setAssigneeId(event.target.value)}
          >
            <option value="">все</option>
            {(people.data ?? []).map((person) => (
              <option key={person.id} value={person.id}>
                {surnameWithInitials(person)}
              </option>
            ))}
          </select>
        </Chip>
        <Chip label="срок с">
          <DateField bare aria-label="Срок с" value={dueFrom} onChange={setDueFrom} />
        </Chip>
        <Chip label="по">
          <DateField bare aria-label="Срок по" value={dueTo} onChange={setDueTo} />
        </Chip>
        <Chip label="метка">
          <select
            className="bg-transparent text-[12px] text-ink outline-none"
            value={tagId}
            aria-label="Метка"
            onChange={(event) => setTagId(event.target.value)}
          >
            <option value="">все</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        </Chip>
        {view === 'table' && (
          <Chip label="статус">
            <select
              className="bg-transparent text-[12px] text-ink outline-none"
              value={statuses[0] ?? ''}
              aria-label="Статус"
              onChange={(event) => {
                const value = event.target.value as TaskStatus | ''
                setStatuses(value ? [value] : [])
              }}
            >
              <option value="">все</option>
              {COLUMNS.map((status) => (
                <option key={status} value={status}>
                  {TASK_STATUS_LABEL[status]}
                </option>
              ))}
            </select>
          </Chip>
        )}
        <label className="flex h-control-sm items-center gap-2 border border-line-strong bg-paper px-[10px] text-[12px]">
          <input
            type="checkbox"
            checked={onlyOverdue}
            onChange={(event) => setOnlyOverdue(event.target.checked)}
          />
          только просроченные
        </label>
        {filtersActive && (
          <Button variant="quiet" onClick={resetFilters}>
            Сбросить
          </Button>
        )}
      </div>

      {action.error && (
        <div className="p-page-pad pb-0">
          <ErrorNote error={action.error.message} hint={action.error.hint} />
        </div>
      )}

      {tasks.loading ? (
        <Loading what="Загружаем поручения" />
      ) : tasks.error ? (
        <div className="p-page-pad">
          <ErrorNote error={tasks.error.message} hint={tasks.error.hint} />
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          title={filtersActive ? 'Под фильтры не подошло ни одно поручение' : 'Поручений пока нет'}
          description={
            filtersActive
              ? 'Расширьте период, снимите метку или выключите «только просроченные».'
              : 'Поручения появляются из блока РЕШИЛИ: наберите текст решения в протоколе и нажмите «Разобрать РЕШИЛИ на поручения».'
          }
          actions={
            filtersActive ? (
              <Button onClick={resetFilters}>Сбросить фильтры</Button>
            ) : (
              <Button variant="primary" onClick={() => navigate('/protocols/new')}>
                Новый протокол
              </Button>
            )
          }
        />
      ) : view === 'board' ? (
        <div className="scroll-y flex min-h-0 flex-1 gap-3 bg-bg p-page-pad">
          {COLUMNS.map((status) => {
            const column = list.filter((task) => task.status === status)
            return (
              <section
                key={status}
                /*
                  basis-0 и min-w-0: без них длинное слово в карточке распирает
                  колонку, и последняя из четырёх уезжает за правый край окна.
                */
                className={`flex min-h-0 min-w-0 flex-1 basis-0 flex-col border bg-surface ${
                  dragOver === status ? 'border-accent' : 'border-line'
                }`}
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragOver(status)
                }}
                onDragLeave={() => setDragOver((current) => (current === status ? null : current))}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragOver(null)
                  const id = event.dataTransfer.getData('text/plain')
                  const task = list.find((item) => item.id === id)
                  if (task) moveTo(task, status)
                }}
              >
                <header
                  className="flex h-head-panel flex-none items-center gap-2 border-b border-line px-3"
                  style={{ borderTop: `3px solid ${taskStatusVar(status)}` }}
                >
                  <h2 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
                    {TASK_STATUS_LABEL[status]}
                  </h2>
                  <span className="ml-auto font-mono text-[12px] text-ink-3">{column.length}</span>
                </header>
                <div className="scroll-y min-h-0 flex-1 p-2">
                  {column.length === 0 && (
                    <p className="p-2 text-[12px] text-ink-3">Пусто. Перетащите сюда карточку.</p>
                  )}
                  {column.map((task) => (
                    <article
                      key={task.id}
                      draggable
                      onDragStart={(event) => event.dataTransfer.setData('text/plain', task.id)}
                      className="mb-2 flex flex-col gap-[6px] border border-line bg-paper p-[10px]"
                      style={{
                        borderLeft: `3px solid ${task.overdue ? 'var(--st-overdue)' : taskStatusVar(task.status)}`
                      }}
                    >
                      <button
                        type="button"
                        className="break-words text-left text-[13px] leading-[18px]"
                        onClick={() => setOpenTask({ task, askResult: false })}
                      >
                        {task.text}
                      </button>
                      <div className="flex flex-wrap items-center gap-[6px] text-[11px] text-ink-3">
                        <span>{task.assigneeName || 'исполнитель не указан'}</span>
                        <span
                          className="font-mono"
                          style={task.overdue ? { color: 'var(--st-overdue)' } : undefined}
                        >
                          {formatDate(task.dueDate) || 'без срока'}
                        </span>
                        {task.overdue && task.dueDate && (
                          <span
                            className="px-1 leading-[14px]"
                            style={{
                              color: 'var(--st-overdue)',
                              background: 'var(--st-overdue-soft)'
                            }}
                          >
                            {overdueLabel(task.dueDate, now)}
                          </span>
                        )}
                        <button
                          type="button"
                          className="ml-auto font-mono text-accent hover:underline"
                          onClick={() => navigate(`/protocols/${task.protocolId}`)}
                        >
                          № {task.protocolNumber}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-[6px]">
                        {task.tags.map((tag) => (
                          <TagBadge key={tag.id} name={tag.name} color={tag.color} />
                        ))}
                      </div>
                      <label className="flex items-center gap-2 text-[11px] text-ink-3">
                        Статус
                        <select
                          className="h-[22px] flex-1 border border-line bg-paper px-1 text-[11px]"
                          value={task.status}
                          aria-label={`Статус поручения: ${task.text}`}
                          onChange={(event) => moveTo(task, event.target.value as TaskStatus)}
                        >
                          {COLUMNS.map((value) => (
                            <option key={value} value={value}>
                              {TASK_STATUS_LABEL[value]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </article>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col bg-paper">
          {/*
            Прозрачная рамка слева повторяет полосу статуса у строк: иначе
            заголовки съезжают относительно значений на 3 px. Шапка лежит
            в том же прокручиваемом блоке, что и строки, поэтому столбцы
            совпадают и при прокрутке вбок в узком окне.
          */}
          <div className="scroll-y min-h-0 flex-1 overflow-x-auto">
            <div style={{ minWidth: MIN_TABLE }}>
              <div className="sticky top-0 z-20 flex h-head-row items-center border-b border-l-[3px] border-b-line-strong border-l-transparent bg-surface-2 px-[14px] text-[11px] uppercase tracking-[0.06em] text-ink-3">
                <span className="w-[104px] flex-none">Срок</span>
                <span className="min-w-[220px] flex-1 pr-4">Поручение</span>
                <span className="w-[180px] flex-none">Исполнитель</span>
                <span className="w-[130px] flex-none">Статус</span>
                <span className="w-[160px] flex-none">Метки</span>
                <span className="w-[92px] flex-none text-right">Протокол</span>
              </div>
              {list.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className="flex w-full items-center border-b border-line px-[14px] py-2 text-left hover:bg-surface"
                  style={{
                    borderLeft: `3px solid ${task.overdue ? 'var(--st-overdue)' : taskStatusVar(task.status)}`
                  }}
                  onClick={() => setOpenTask({ task, askResult: false })}
                >
                  <span
                    className="w-[104px] flex-none font-mono text-[13px]"
                    style={task.overdue ? { color: 'var(--st-overdue)' } : undefined}
                  >
                    {formatDate(task.dueDate) || 'без срока'}
                  </span>
                  <span className="min-w-[220px] flex-1 truncate pr-4 text-[13px]">
                    {task.text}
                  </span>
                  <span className="w-[180px] flex-none truncate text-[13px] text-ink-2">
                    {task.assigneeName || '–'}
                  </span>
                  <span className="w-[130px] flex-none">
                    <TaskStatusDot status={task.status} overdue={task.overdue} />
                  </span>
                  <span className="w-[160px] flex-none">
                    <TagStrip tags={task.tags} />
                  </span>
                  <span className="w-[92px] flex-none text-right font-mono text-[12px] text-accent">
                    № {task.protocolNumber}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {openTask && (
        <TaskPanel
          task={openTask.task}
          askResult={openTask.askResult}
          people={people.data ?? []}
          onClose={() => setOpenTask(null)}
          onDone={reload}
        />
      )}
    </>
  )
}

/* ── Карточка поручения ──────────────────────────────────────────────────── */

function TaskPanel({
  task,
  askResult,
  people,
  onClose,
  onDone
}: {
  task: TaskRow
  askResult: boolean
  people: Person[]
  onClose: () => void
  onDone: () => void
}): JSX.Element {
  const navigate = useNavigate()
  const tags = useAppStore((state) => state.tags)
  const action = useAction()

  const [text, setText] = useState(task.text)
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? '')
  const [dueDate, setDueDate] = useState(task.dueDate ?? '')
  const [result, setResult] = useState(task.result)
  const [transferTo, setTransferTo] = useState('')
  const [transferDue, setTransferDue] = useState('')
  const [showTransfer, setShowTransfer] = useState(false)

  const protocols = useAsync<ProtocolRow[]>(
    () => api.protocols.list({ status: ['draft'], limit: 50 }),
    []
  )

  const applied = new Set(task.tags.map((tag) => tag.id))

  const save = (): void => {
    const person = people.find((item) => item.id === assigneeId)
    action.run(
      () =>
        api.tasks.update(task.id, {
          protocolId: task.protocolId,
          agendaItemId: task.agendaItemId,
          itemNumber: task.itemNumber,
          assigneeId: assigneeId || null,
          assigneeName: person ? surnameWithInitials(person) : task.assigneeName,
          text,
          dueDate: dueDate || null,
          status: task.status,
          result
        }),
      onDone
    )
  }

  return (
    <div className="fixed inset-0 z-30 flex justify-end" role="dialog" aria-label="Поручение">
      <button
        type="button"
        className="flex-1"
        aria-label="Закрыть карточку поручения"
        onClick={onClose}
      />
      <div className="scroll-y flex w-[480px] flex-col gap-3 border-l border-line-strong bg-surface p-page-pad shadow-pop">
        <header className="flex items-start gap-2">
          <h2 className="text-[16px] font-semibold leading-6">Поручение</h2>
          <button
            type="button"
            className="ml-auto text-[13px] text-ink-3 hover:text-ink"
            onClick={onClose}
          >
            Закрыть
          </button>
        </header>

        {action.error && <ErrorNote error={action.error.message} hint={action.error.hint} />}

        {askResult && (
          <p className="border border-line-strong bg-paper px-3 py-2 text-[13px] leading-5">
            Чтобы отметить выполненным, впишите результат – что именно сделано.
          </p>
        )}

        <Field label="Текст поручения">
          <PersonSuggest
            rows={3}
            form="dative"
            phrases="task"
            aria-label="Текст поручения"
            value={text}
            onChange={setText}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] leading-[14px] text-ink-3">Исполнитель</span>
            <PersonChoice
              label="Исполнитель поручения"
              placeholder="не указан"
              person={people.find((person) => person.id === assigneeId) ?? null}
              fallbackName={assigneeId ? task.assigneeName : ''}
              onPick={(person) => setAssigneeId(person.id)}
              onClear={() => setAssigneeId('')}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[11px] leading-[14px] text-ink-3">Срок</span>
            <DateField aria-label="Срок поручения" value={dueDate} onChange={setDueDate} />
          </div>
        </div>

        <Field
          label="Результат"
          hint="Заполняется при завершении: одна строка о том, чем дело кончилось."
        >
          <TextArea rows={3} value={result} onChange={(event) => setResult(event.target.value)} />
        </Field>

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={save} disabled={action.busy || !text.trim()}>
            Сохранить
          </Button>
          <Button
            disabled={action.busy || !result.trim()}
            onClick={() =>
              action.run(() => api.tasks.setStatus(task.id, 'done', result.trim()), onDone)
            }
          >
            Отметить выполненным
          </Button>
          {task.status !== 'in_progress' && (
            <Button
              onClick={() => action.run(() => api.tasks.setStatus(task.id, 'in_progress'), onDone)}
            >
              В работу
            </Button>
          )}
          <Button
            variant="danger"
            onClick={() => action.run(() => api.tasks.setStatus(task.id, 'cancelled'), onDone)}
          >
            Отменить поручение
          </Button>
          <Button
            variant="danger"
            disabled={action.busy}
            onClick={() =>
              action.run(
                async () => {
                  const removed = await api.tasks.remove(task.id)
                  if (removed) await offerUndo(onDone)
                  return removed
                },
                (removed) => {
                  if (removed) onDone()
                }
              )
            }
          >
            Удалить поручение
          </Button>
        </div>
        {!result.trim() && (
          <p className="text-[12px] text-ink-3">
            Пока результат пуст, отметить выполненным нельзя.
          </p>
        )}

        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Метки</h3>
          <div className="flex flex-wrap gap-[6px]">
            {task.tags.map((tag) => (
              <TagBadge
                key={tag.id}
                name={tag.name}
                color={tag.color}
                onRemove={() => action.run(() => api.tasks.setTag(task.id, tag.id, false), onDone)}
              />
            ))}
            <select
              className="h-chip border border-dashed border-line-strong bg-transparent px-2 text-[12px] text-ink-3"
              value=""
              aria-label="Поставить метку на поручение"
              onChange={(event) => {
                if (!event.target.value) return
                action.run(() => api.tasks.setTag(task.id, event.target.value, true), onDone)
              }}
            >
              <option value="">+ метка</option>
              {tags
                .filter((tag) => !applied.has(tag.id))
                .map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
            Перенести в следующий протокол
          </h3>
          {showTransfer ? (
            <>
              <p className="text-[13px] leading-5 text-ink-2">
                В выбранном протоколе появится копия поручения с новым сроком, а это будет закрыто с
                пометкой о переносе.
              </p>
              <Field label="Протокол-черновик">
                <select
                  className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                  value={transferTo}
                  onChange={(event) => setTransferTo(event.target.value)}
                >
                  <option value="">выберите протокол</option>
                  {(protocols.data ?? [])
                    .filter((protocol) => protocol.id !== task.protocolId)
                    .map((protocol) => (
                      <option key={protocol.id} value={protocol.id}>
                        № {protocol.number} от {formatDate(protocol.date)}
                      </option>
                    ))}
                </select>
              </Field>
              {(protocols.data ?? []).length === 0 && (
                <p className="text-[12px] text-ink-3">
                  Черновиков нет. Создайте протокол следующего совещания, тогда поручение будет куда
                  перенести.
                </p>
              )}
              <div className="flex flex-col gap-1">
                <span className="text-[11px] leading-[14px] text-ink-3">Новый срок</span>
                <DateField
                  aria-label="Новый срок при переносе"
                  value={transferDue}
                  onChange={setTransferDue}
                />
              </div>
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  disabled={!transferTo || action.busy}
                  onClick={() =>
                    action.run(
                      () => api.tasks.transfer(task.id, transferTo, transferDue || null),
                      onDone
                    )
                  }
                >
                  Перенести
                </Button>
                <Button onClick={() => setShowTransfer(false)}>Отмена</Button>
              </div>
            </>
          ) : (
            <Button onClick={() => setShowTransfer(true)}>Перенести в следующий протокол</Button>
          )}
        </div>

        <div className="mt-auto border-t border-line pt-3">
          <Button variant="quiet" onClick={() => navigate(`/protocols/${task.protocolId}`)}>
            Открыть протокол № {task.protocolNumber} от {formatDate(task.protocolDate)}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Chip({ label, children }: { label: string; children: JSX.Element }): JSX.Element {
  return (
    <div className="flex h-control-sm min-w-0 items-center gap-2 border border-line-strong bg-paper px-[10px]">
      <span className="flex-none text-[11px] uppercase leading-[14px] tracking-[0.06em] text-ink-3">
        {label}
      </span>
      {children}
    </div>
  )
}
