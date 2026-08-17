import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Person, ProtocolFilter, ProtocolStatus } from '@shared/types'
import { PROTOCOL_STATUS_LABEL } from '@shared/types'
import { formatDate } from '@shared/dates'
import { TopBar } from '../../components/TopBar'
import {
  Button,
  EmptyState,
  ErrorNote,
  Hotkey,
  Loading,
  ProtocolStatusDot,
  TagStrip,
  labelColorVar
} from '../../components/ui'
import { DateField } from '../../components/DateField'
import { DuplicateDialog } from '../../components/DuplicateDialog'
import { useAction, useAsync } from '../../hooks/useAsync'
import { useShortcuts } from '../../shortcuts'
import { useAppStore } from '../../stores/app'
import { offerUndo } from '../../stores/toasts'
import { api } from '../../api'

type SortColumn = NonNullable<ProtocolFilter['sort']>['column']

/*
 * Ширины колонок заданы сеткой, а не пикселями у каждой ячейки: гибкие
 * колонки объявлены через minmax(0, …) и в широком окне делят остаток между
 * собой.
 *
 * В узком окне таблица не сжимается до нечитаемого, а прокручивается вбок:
 * MIN_TABLE – сумма наименьших ширин всех колонок с отступами. Колонка,
 * ужатая до нуля, и обрезанный посередине текст выглядят как поломка, а
 * полоса прокрутки – понятная вещь, и по ней видно, что данные на месте.
 *
 * Шапка лежит в том же прокручиваемом блоке, что и строки, и прилипает
 * сверху: так столбцы совпадают при любой прокрутке, и ширина полосы
 * прокрутки ни на что не влияет.
 *
 * Полоса метки слева нарисована рамкой в 3 px, поэтому и у шапки есть такая
 * же прозрачная рамка: иначе заголовки съезжают на эти самые 3 px.
 */
const GRID =
  'grid grid-cols-[36px_minmax(76px,88px)_minmax(92px,104px)_minmax(150px,1fr)_minmax(128px,170px)_minmax(70px,86px)_minmax(100px,116px)_minmax(136px,184px)_112px] items-center gap-x-3 border-l-[3px] pl-4 pr-page-pad'

/** 36+76+92+150+128+70+100+136+112 колонок, 8×12 промежутков, 16+20 полей, 3 рамка. */
const MIN_TABLE = 1035

const COLUMNS: { key: SortColumn; title: string; className?: string }[] = [
  { key: 'number', title: 'Номер' },
  { key: 'date', title: 'Дата' },
  { key: 'meetingType', title: 'Вид совещания' },
  { key: 'chair', title: 'Председательствующий' },
  { key: 'taskCount', title: 'Поручений', className: 'text-right' },
  { key: 'status', title: 'Статус' }
]

/** Таблица протоколов: сортировка, фильтры, выделение и массовые действия. */
export function ProtocolsPage(): JSX.Element {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const meetingTypes = useAppStore((state) => state.meetingTypes)
  const tags = useAppStore((state) => state.tags)
  const refreshShell = useAppStore((state) => state.refresh)
  const dataVersion = useAppStore((state) => state.dataVersion)

  const [query, setQuery] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [meetingTypeId, setMeetingTypeId] = useState('')
  const [participantId, setParticipantId] = useState('')
  const [tagId, setTagId] = useState(params.get('tag') ?? '')
  const [statuses, setStatuses] = useState<ProtocolStatus[]>(
    params.get('status') === 'draft' ? ['draft'] : []
  )
  const [sort, setSort] = useState<{ column: SortColumn; direction: 'asc' | 'desc' }>({
    column: 'date',
    direction: 'desc'
  })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(0)
  // Протокол-образец для диалога «Создать по образцу».
  const [sample, setSample] = useState<{ id: string; title: string } | null>(null)

  const pageSize = 200

  const filter = useMemo<ProtocolFilter>(
    () => ({
      query: query || null,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      meetingTypeId: meetingTypeId || null,
      participantId: participantId || null,
      tagId: tagId || null,
      status: statuses.length ? statuses : null,
      sort,
      limit: pageSize,
      offset: page * pageSize
    }),
    [query, dateFrom, dateTo, meetingTypeId, participantId, tagId, statuses, sort, page]
  )

  // dataVersion в зависимостях: возврат отменённого удаления меняет базу
  // мимо этого экрана, и таблицу надо перечитать.
  const rows = useAsync(() => api.protocols.list(filter), [filter, dataVersion])
  const total = useAsync(
    () => api.protocols.count({ ...filter, limit: undefined, offset: 0 }),
    [filter, dataVersion]
  )
  const people = useAsync<Person[]>(() => api.people.list(), [dataVersion])
  const action = useAction()

  const reloadAll = useCallback(() => {
    rows.reload()
    total.reload()
    void refreshShell()
  }, [rows, total, refreshShell])

  const clearSelection = useCallback(() => setSelected(new Set()), [])

  useShortcuts({ clearSelection })

  const toggle = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const list = rows.data ?? []
  const allSelected = list.length > 0 && list.every((row) => selected.has(row.id))

  const resetFilters = (): void => {
    setQuery('')
    setDateFrom('')
    setDateTo('')
    setMeetingTypeId('')
    setParticipantId('')
    setTagId('')
    setStatuses([])
    setPage(0)
  }

  const filtersActive =
    Boolean(query || dateFrom || dateTo || meetingTypeId || participantId || tagId) ||
    statuses.length > 0

  const applyBulk = (run: () => Promise<unknown>): void => {
    action.run(run, () => {
      clearSelection()
      rows.reload()
      total.reload()
      void refreshShell()
    })
  }

  return (
    <>
      {sample && (
        <DuplicateDialog
          protocolId={sample.id}
          title={sample.title}
          onClose={() => setSample(null)}
          onCreated={(createdId) => {
            setSample(null)
            void refreshShell()
            navigate(`/protocols/${createdId}/edit`)
          }}
        />
      )}

      <TopBar
        title="Протоколы"
        subtitle={total.data === null ? '' : `${total.data} записей`}
        actions={
          <>
            <div className="flex h-seg w-[240px] items-center gap-[10px] border border-line-strong bg-paper px-[10px]">
              <input
                className="min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-ink-3"
                placeholder="Поиск по номеру и теме"
                value={query}
                aria-label="Быстрый поиск по номеру и теме"
                onChange={(event) => {
                  setQuery(event.target.value)
                  setPage(0)
                }}
              />
              {query && <span className="font-mono text-[11px] text-ink-3">{total.data ?? 0}</span>}
            </div>
            <Button variant="primary" onClick={() => navigate('/protocols/new')}>
              Новый протокол
            </Button>
          </>
        }
      />

      {/* Фильтры переносятся на вторую строку, а не уходят за край окна. */}
      <div className="flex min-h-filterbar flex-none flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-[6px]">
        <FilterChip label="период с">
          <DateField
            bare
            aria-label="Период с"
            value={dateFrom}
            onChange={(value) => {
              setDateFrom(value)
              setPage(0)
            }}
          />
        </FilterChip>
        <FilterChip label="по">
          <DateField
            bare
            aria-label="Период по"
            value={dateTo}
            onChange={(value) => {
              setDateTo(value)
              setPage(0)
            }}
          />
        </FilterChip>
        <FilterChip label="вид">
          <select
            className="max-w-[170px] bg-transparent text-[12px] text-ink outline-none"
            value={meetingTypeId}
            aria-label="Вид совещания"
            onChange={(event) => {
              setMeetingTypeId(event.target.value)
              setPage(0)
            }}
          >
            <option value="">все</option>
            {meetingTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </FilterChip>
        <FilterChip label="участник">
          <select
            className="max-w-[150px] bg-transparent text-[12px] text-ink outline-none"
            value={participantId}
            aria-label="Участник"
            onChange={(event) => {
              setParticipantId(event.target.value)
              setPage(0)
            }}
          >
            <option value="">все</option>
            {(people.data ?? []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.lastName} {person.firstName.charAt(0)}.
              </option>
            ))}
          </select>
        </FilterChip>
        <FilterChip label="метка">
          <select
            className="max-w-[150px] bg-transparent text-[12px] text-ink outline-none"
            value={tagId}
            aria-label="Метка"
            onChange={(event) => {
              setTagId(event.target.value)
              setPage(0)
            }}
          >
            <option value="">все</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        </FilterChip>
        <FilterChip label="статус">
          <select
            className="bg-transparent text-[12px] text-ink outline-none"
            value={statuses[0] ?? ''}
            aria-label="Статус"
            onChange={(event) => {
              const value = event.target.value as ProtocolStatus | ''
              setStatuses(value ? [value] : [])
              setPage(0)
            }}
          >
            <option value="">все</option>
            {(['draft', 'signed', 'archived'] as ProtocolStatus[]).map((status) => (
              <option key={status} value={status}>
                {PROTOCOL_STATUS_LABEL[status]}
              </option>
            ))}
          </select>
        </FilterChip>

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

      <div className="flex min-h-0 flex-1 flex-col bg-paper">
        {rows.loading ? (
          <Loading what="Загружаем протоколы" />
        ) : rows.error ? (
          <div className="p-page-pad">
            <ErrorNote error={rows.error.message} hint={rows.error.hint} />
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            title={filtersActive ? 'Под фильтры ничего не подошло' : 'Протоколов пока нет'}
            description={
              filtersActive
                ? 'Смягчите условия: расширьте период, снимите метку или выберите все виды совещаний.'
                : 'Составьте первый протокол – он появится в этой таблице.'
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
        ) : (
          <div className="scroll-y min-h-0 flex-1 overflow-x-auto">
            <div style={{ minWidth: MIN_TABLE }}>
              <div
                className={`${GRID} sticky top-0 z-20 h-head-row border-b border-l-transparent border-b-line-strong bg-surface-2 text-[11px] uppercase leading-[14px] tracking-[0.06em] text-ink-3`}
              >
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    aria-label="Выделить все строки"
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(list.map((row) => row.id)))
                    }
                  />
                </div>
                {COLUMNS.map((column) => (
                  <button
                    key={column.key}
                    type="button"
                    className={`min-w-0 truncate text-left uppercase tracking-[0.06em] hover:text-ink-2 ${
                      column.className ?? ''
                    } ${sort.column === column.key ? 'font-semibold text-ink-2' : ''}`}
                    onClick={() =>
                      setSort((current) =>
                        current.column === column.key
                          ? {
                              column: column.key,
                              direction: current.direction === 'asc' ? 'desc' : 'asc'
                            }
                          : { column: column.key, direction: 'asc' }
                      )
                    }
                  >
                    {column.title}
                    {sort.column === column.key && (sort.direction === 'asc' ? ' ↑' : ' ↓')}
                  </button>
                ))}
                <div className="min-w-0 truncate">Метки</div>
                <div className="min-w-0 truncate">Действия</div>
              </div>

              {list.map((row) => {
                const stripe = row.tags[0] ? labelColorVar(row.tags[0].color) : 'var(--line)'
                const isSelected = selected.has(row.id)
                return (
                  <div
                    key={row.id}
                    className={`${GRID} relative h-row-table border-b border-line ${
                      isSelected ? 'bg-accent-soft' : 'hover:bg-surface'
                    }`}
                    style={{ borderLeft: `3px solid ${stripe}` }}
                  >
                    {/*
                    Открытие протокола – одна кнопка на всю строку под текстом.
                    Так и клик по любому месту работает, и с клавиатуры строка
                    достижима одним нажатием Tab, а не шестью.
                  */}
                    <button
                      type="button"
                      className="absolute inset-0 z-0"
                      aria-label={`Открыть протокол № ${row.number} от ${formatDate(row.date)}`}
                      onClick={() => navigate(`/protocols/${row.id}`)}
                    />
                    <div className="relative z-10 flex justify-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        aria-label={`Выделить протокол № ${row.number}`}
                        onChange={() => toggle(row.id)}
                      />
                    </div>
                    <span className="pointer-events-none min-w-0 truncate font-mono text-[13px] font-semibold">
                      {row.number}
                    </span>
                    <span className="pointer-events-none min-w-0 truncate font-mono text-[13px] text-ink-2">
                      {formatDate(row.date)}
                    </span>
                    <span className="pointer-events-none min-w-0 truncate text-[13px]">
                      {row.meetingTypeName || '–'}
                    </span>
                    <span className="pointer-events-none min-w-0 truncate text-[13px] text-ink-2">
                      {row.chair || '–'}
                    </span>
                    <span className="pointer-events-none min-w-0 text-right font-mono text-[13px]">
                      {row.taskCount}
                    </span>
                    <span className="pointer-events-none min-w-0">
                      <ProtocolStatusDot status={row.status} />
                    </span>
                    <div className="pointer-events-none min-w-0">
                      <TagStrip tags={row.tags} />
                    </div>
                    {/* Поверх кнопки-строки: своё действие, а не открытие. */}
                    <div className="relative z-10 min-w-0">
                      <button
                        type="button"
                        className="text-[12px] text-accent hover:underline"
                        aria-label={`Создать по образцу протокола № ${row.number}`}
                        onClick={() =>
                          setSample({
                            id: row.id,
                            title: `№ ${row.number} от ${formatDate(row.date)}`
                          })
                        }
                      >
                        По образцу
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {(total.data ?? 0) > pageSize && (
          <div className="flex h-row-table flex-none items-center gap-3 border-t border-line bg-surface px-5 text-[12px]">
            <Button
              variant="quiet"
              disabled={page === 0}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
            >
              Назад
            </Button>
            <span className="font-mono text-ink-3">
              {page * pageSize + 1}–{Math.min((page + 1) * pageSize, total.data ?? 0)} из{' '}
              {total.data}
            </span>
            <Button
              variant="quiet"
              disabled={(page + 1) * pageSize >= (total.data ?? 0)}
              onClick={() => setPage((value) => value + 1)}
            >
              Вперёд
            </Button>
          </div>
        )}

        {selected.size > 0 && (
          <div className="flex min-h-row-list flex-none flex-wrap items-center gap-[10px] border-t border-line-strong bg-surface px-4 py-2">
            <span className="text-[13px] font-semibold">Выбрано {selected.size}</span>
            <span className="h-5 w-px bg-line" />
            <label className="flex items-center gap-2 text-[13px]">
              Поставить метку
              <select
                className="h-seg max-w-[150px] border border-line-strong bg-paper px-2 text-[13px]"
                value=""
                aria-label="Поставить метку выбранным протоколам"
                onChange={(event) => {
                  const value = event.target.value
                  if (!value) return
                  applyBulk(() => api.protocols.bulkTag([...selected], value, true))
                }}
              >
                <option value="">выберите метку</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              Снять метку
              <select
                className="h-seg max-w-[150px] border border-line-strong bg-paper px-2 text-[13px]"
                value=""
                aria-label="Снять метку с выбранных протоколов"
                onChange={(event) => {
                  const value = event.target.value
                  if (!value) return
                  applyBulk(() => api.protocols.bulkTag([...selected], value, false))
                }}
              >
                <option value="">выберите метку</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              onClick={() => navigate(`/export?kind=protocol&ids=${[...selected].join(',')}`)}
            >
              Выгрузить в Word
            </Button>
            <Button
              onClick={() => applyBulk(() => api.protocols.bulkStatus([...selected], 'archived'))}
            >
              В архив
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                applyBulk(async () => {
                  const removed = await api.protocols.deleteMany([...selected])
                  if (removed > 0) await offerUndo(reloadAll)
                  return removed
                })
              }
            >
              Удалить
            </Button>
            <span className="ml-auto flex items-center gap-2 text-[12px] text-ink-3">
              <Hotkey>Esc</Hotkey> снять выделение
            </span>
          </div>
        )}
      </div>
    </>
  )
}

function FilterChip({ label, children }: { label: string; children: JSX.Element }): JSX.Element {
  return (
    <div className="flex h-control-sm min-w-0 items-center gap-2 border border-line-strong bg-paper px-[10px]">
      <span className="flex-none text-[11px] uppercase leading-[14px] tracking-[0.06em] text-ink-3">
        {label}
      </span>
      {children}
    </div>
  )
}
