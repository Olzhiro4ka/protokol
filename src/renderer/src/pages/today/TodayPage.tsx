import { useNavigate } from 'react-router-dom'
import type { ProtocolRow, TaskRow } from '@shared/types'
import { formatDate, formatToday, overdueLabel, today } from '@shared/dates'
import { TopBar } from '../../components/TopBar'
import { Button, EmptyState, ErrorNote, Loading, labelColorVar } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../api'

/**
 * Экран «Сегодня»: четыре счётчика, ближайшие поручения и лента последних
 * протоколов. Каждый счётчик – ссылка на свой отфильтрованный экран.
 */
export function TodayPage(): JSX.Element {
  const navigate = useNavigate()
  const now = today()
  const { data, loading, error } = useAsync(() => api.todaySummary(), [])

  const actions = (
    <Button variant="primary" onClick={() => navigate('/protocols/new')}>
      Новый протокол
    </Button>
  )

  if (loading) {
    return (
      <>
        <TopBar title="Сегодня" subtitle={formatToday(now)} actions={actions} />
        <Loading what="Загружаем сводку" />
      </>
    )
  }

  if (error || !data) {
    return (
      <>
        <TopBar title="Сегодня" subtitle={formatToday(now)} actions={actions} />
        <div className="p-page-pad">
          <ErrorNote
            error={error?.message ?? 'Сводку загрузить не удалось'}
            hint={error?.hint ?? 'Попробуйте перезапустить приложение.'}
          />
        </div>
      </>
    )
  }

  if (data.total === 0) {
    return (
      <>
        <TopBar title="Сегодня" subtitle={formatToday(now)} />
        <EmptyState
          title="Здесь пока нет протоколов"
          description={
            <>
              Заполните реквизиты организации в настройках и составьте первый протокол. Данные
              хранятся в папке рядом с программой, интернет не нужен.
            </>
          }
          actions={
            <>
              <Button variant="primary" onClick={() => navigate('/protocols/new')}>
                Новый протокол
              </Button>
              <Button onClick={() => navigate('/settings')}>Заполнить реквизиты</Button>
            </>
          }
        />
      </>
    )
  }

  return (
    <>
      <TopBar title="Сегодня" subtitle={formatToday(now)} actions={actions} />

      <div className="flex min-h-0 flex-1 flex-col gap-5 p-page-pad">
        {data.needsSetup && (
          <ErrorNote
            error="Реквизиты организации не заполнены"
            hint="Пока они пустые, шапка протокола в Word останется без наименования. Заполните их в настройках."
          />
        )}

        {/*
          Прошлый запуск оборвался. Само по себе это уже не поправить, но
          важно другое: набранный текст не пропал, и вот где его забрать.
        */}
        {data.crashedLastRun && (
          <div className="flex flex-wrap items-center gap-3 border border-line-strong bg-surface px-3 py-2">
            <span className="text-[13px]">Прошлый запуск завершился аварийно.</span>
            {data.pendingDrafts.length > 0 ? (
              <>
                <span className="text-[12px] text-ink-2">
                  Несохранённые правки сохранены, их можно восстановить в редакторе.
                </span>
                {data.pendingDrafts.map((draft) => (
                  <Button
                    key={draft.protocolId}
                    onClick={() => navigate(`/protocols/${draft.protocolId}/edit`)}
                  >
                    Протокол № {draft.number} от {formatDate(draft.date)}
                  </Button>
                ))}
              </>
            ) : (
              <span className="text-[12px] text-ink-2">
                Несохранённых правок не осталось: всё, что было набрано, записано в базу.
              </span>
            )}
          </div>
        )}

        {/*
          Полоса о сроках. Она не зависит от системных уведомлений: их могло
          не быть вовсе – выключены в настройках, запрещены системой,
          показаны, пока приложение было закрыто.
        */}
        {(data.overdue > 0 || data.dueThisWeek > 0) && (
          <div
            className="flex flex-wrap items-center gap-3 border border-line-strong bg-surface px-3 py-2"
            style={{ borderLeft: '3px solid var(--st-overdue)' }}
          >
            <span className="text-[13px]">
              {data.overdue > 0 && (
                <span style={{ color: 'var(--st-overdue)' }} className="font-semibold">
                  Просрочено {data.overdue}
                </span>
              )}
              {data.overdue > 0 && data.dueThisWeek > 0 && ', '}
              {data.dueThisWeek > 0 && <>срок на этой неделе {data.dueThisWeek}</>}
            </span>
            {data.overdue > 0 && (
              <Button onClick={() => navigate('/tasks?overdue=1')}>Показать просроченные</Button>
            )}
            {data.dueThisWeek > 0 && (
              <Button onClick={() => navigate('/tasks?week=1')}>Показать сроки недели</Button>
            )}
          </div>
        )}

        <div className="grid flex-none grid-cols-4 gap-3">
          <Counter
            title="Просрочено"
            value={data.overdue}
            alarming
            onClick={() => navigate('/tasks?overdue=1')}
          />
          <Counter
            title="Срок на этой неделе"
            value={data.dueThisWeek}
            onClick={() => navigate('/tasks?week=1')}
          />
          <Counter
            title="Черновики"
            value={data.drafts}
            onClick={() => navigate('/protocols?status=draft')}
          />
          <Counter
            title="Всего протоколов"
            value={data.total}
            onClick={() => navigate('/protocols')}
          />
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_384px] gap-5">
          <section className="flex min-h-0 flex-col border border-line bg-surface">
            <header className="flex h-head-section flex-none items-center gap-[10px] border-b border-line px-[14px]">
              <h2 className="text-[13px] font-semibold">Ближайшие поручения</h2>
              <button
                type="button"
                className="ml-auto text-[12px] text-accent hover:underline"
                onClick={() => navigate('/tasks')}
              >
                Все поручения
              </button>
            </header>
            <div className="scroll-y min-h-0 flex-1">
              {data.upcoming.length === 0 ? (
                <p className="p-[14px] text-[13px] text-ink-3">
                  Открытых поручений нет. Все сроки закрыты.
                </p>
              ) : (
                data.upcoming.map((task) => (
                  <UpcomingRow key={task.id} task={task} now={now} navigate={navigate} />
                ))
              )}
            </div>
          </section>

          <section className="flex min-h-0 flex-col border border-line bg-surface">
            <header className="flex h-head-section flex-none items-center border-b border-line px-[14px]">
              <h2 className="text-[13px] font-semibold">Последние протоколы</h2>
            </header>
            <div className="scroll-y min-h-0 flex-1">
              {data.recent.map((protocol) => (
                <RecentRow key={protocol.id} protocol={protocol} navigate={navigate} />
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

function Counter({
  title,
  value,
  alarming,
  onClick
}: {
  title: string
  value: number
  alarming?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[84px] flex-col justify-between border border-line bg-surface px-[14px] py-3 text-left hover:bg-surface-2"
      style={{ borderLeft: `3px solid ${alarming ? 'var(--st-overdue)' : 'var(--line-strong)'}` }}
    >
      <span className="text-[11px] uppercase leading-[14px] tracking-[0.08em] text-ink-3">
        {title}
      </span>
      <span
        className="font-mono text-[32px] font-semibold leading-none"
        style={alarming && value > 0 ? { color: 'var(--st-overdue)' } : undefined}
      >
        {value}
      </span>
    </button>
  )
}

function UpcomingRow({
  task,
  now,
  navigate
}: {
  task: TaskRow
  now: string
  navigate: (to: string) => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={() => navigate(`/protocols/${task.protocolId}`)}
      className="flex h-row-list w-full items-center gap-[14px] border-b border-line px-[14px] text-left hover:bg-surface-2"
    >
      <span className="flex w-[88px] flex-none flex-col gap-[2px]">
        <span
          className={`font-mono text-[12px] ${task.overdue ? 'font-semibold' : 'text-ink-2'}`}
          style={task.overdue ? { color: 'var(--st-overdue)' } : undefined}
        >
          {formatDate(task.dueDate) || 'без срока'}
        </span>
        {task.overdue && task.dueDate && (
          <span
            className="self-start px-1 text-[10px] leading-[14px]"
            style={{ color: 'var(--st-overdue)', background: 'var(--st-overdue-soft)' }}
          >
            {overdueLabel(task.dueDate, now)}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="truncate text-[13px] leading-[17px]">{task.text}</span>
        <span className="truncate text-[11px] text-ink-3">
          {task.assigneeName || 'исполнитель не указан'}
        </span>
      </span>
      <span className="flex-none font-mono text-[12px] text-accent">№ {task.protocolNumber}</span>
    </button>
  )
}

function RecentRow({
  protocol,
  navigate
}: {
  protocol: ProtocolRow
  navigate: (to: string) => void
}): JSX.Element {
  const stripe = protocol.tags[0] ? labelColorVar(protocol.tags[0].color) : 'var(--line)'
  return (
    <button
      type="button"
      onClick={() => navigate(`/protocols/${protocol.id}`)}
      className="flex w-full flex-col gap-[3px] border-b border-line py-[10px] pl-[11px] pr-[14px] text-left hover:bg-surface-2"
      style={{ borderLeft: `3px solid ${stripe}` }}
    >
      <span className="flex items-center gap-2">
        <span className="font-mono text-[12px] font-semibold">№ {protocol.number}</span>
        <span className="font-mono text-[12px] text-ink-3">{formatDate(protocol.date)}</span>
        {protocol.status === 'draft' && (
          <span className="ml-auto border border-line-strong px-1 text-[10px] uppercase leading-[14px] tracking-[0.06em] text-ink-3">
            черновик
          </span>
        )}
      </span>
      <span className="text-[13px] leading-[18px] text-ink-2">{protocol.meetingTypeName}</span>
    </button>
  )
}
