import { NavLink } from 'react-router-dom'
import { Icon, type IconName } from '../components/icons'
import { useAppStore, type NavCounts } from '../stores/app'

interface NavItem {
  to: string
  label: string
  icon: IconName
  /** Какой счётчик показывать справа. Не у всех разделов он есть. */
  count?: keyof NavCounts
}

/** Ежедневная работа. */
const WORK: NavItem[] = [
  { to: '/today', label: 'Сегодня', icon: 'today' },
  { to: '/protocols', label: 'Протоколы', icon: 'protocols', count: 'protocols' },
  { to: '/tasks', label: 'Поручения', icon: 'tasks', count: 'tasks' },
  { to: '/search', label: 'Поиск', icon: 'search' }
]

/** Справочники и то, что настраивается редко. */
const REFERENCE: NavItem[] = [
  { to: '/people', label: 'Люди', icon: 'people', count: 'people' },
  { to: '/labels', label: 'Метки', icon: 'labels', count: 'labels' },
  { to: '/export', label: 'Выгрузка', icon: 'export' }
]

export function Sidebar(): JSX.Element {
  const orgShort = useAppStore((state) => state.orgShort)
  const city = useAppStore((state) => state.city)
  const dataDir = useAppStore((state) => state.dataDir)

  const subtitle = [orgShort, city].filter(Boolean).join(' · ')

  return (
    <div className="flex w-sidebar flex-none flex-col overflow-hidden border-r border-line bg-surface">
      <div className="flex flex-none flex-col gap-[2px] border-b border-line px-4 pb-3 pt-4">
        <div className="text-[15px] font-semibold uppercase tracking-[0.06em] text-ink">
          Протокол
        </div>
        {subtitle && <div className="truncate font-mono text-[11px] text-ink-3">{subtitle}</div>}
      </div>

      <nav className="scroll-y flex min-h-0 flex-1 flex-col py-2" aria-label="Разделы">
        <Group title="Работа" items={WORK} />
        <Group title="Справочники" items={REFERENCE} />
      </nav>

      {/*
        Настройки – последняя строка колонки и ничего под ней: туда заходят
        редко и не в рабочем порядке. Путь к данным идёт второй строкой в той
        же строке меню, потому что ведёт ровно туда же – на экран настроек.
      */}
      <div className="flex-none border-t border-line p-2">
        <NavLink
          to="/settings"
          title={dataDir ? `Папка данных: ${dataDir}` : undefined}
          className={({ isActive }) =>
            [
              'flex flex-col justify-center gap-[1px] border-l-2 py-[6px] pl-[10px] pr-[10px]',
              isActive
                ? 'border-accent bg-surface-2 text-ink'
                : 'border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink'
            ].join(' ')
          }
        >
          {({ isActive }) => (
            <>
              <span className="flex items-center gap-[10px]">
                <Icon name="settings" />
                <span className={`text-[13px] ${isActive ? 'font-semibold' : ''}`}>Настройки</span>
              </span>
              {dataDir && (
                <span className="truncate pl-[28px] font-mono text-[10px] text-ink-3" dir="rtl">
                  {dataDir}
                </span>
              )}
            </>
          )}
        </NavLink>
      </div>
    </div>
  )
}

/**
 * Раздел меню. Заголовок отбит линией на всю ширину колонки: так видно, где
 * кончается ежедневная работа и начинаются справочники.
 */
function Group({ title, items }: { title: string; items: NavItem[] }): JSX.Element {
  return (
    <div className="flex flex-col pb-1">
      <div className="flex items-center gap-2 px-3 pb-[6px] pt-3">
        <span className="flex-none text-[10px] uppercase leading-[14px] tracking-[0.12em] text-ink-3">
          {title}
        </span>
        <span className="h-px min-w-0 flex-1 bg-line" aria-hidden />
      </div>
      {items.map((item) => (
        <Item key={item.to} item={item} />
      ))}
    </div>
  )
}

function Item({ item }: { item: NavItem }): JSX.Element {
  const counts = useAppStore((state) => state.counts)

  return (
    <NavLink
      to={item.to}
      className={({ isActive }) =>
        [
          'flex h-row-nav items-center gap-[10px] border-l-2 pl-[10px] pr-3 text-[13px]',
          isActive
            ? 'border-accent bg-surface-2 font-semibold text-ink'
            : 'border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink'
        ].join(' ')
      }
    >
      <Icon name={item.icon} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.count && counts && (
        <span className="flex-none font-mono text-[11px] tabular-nums text-ink-3">
          {counts[item.count]}
        </span>
      )}
    </NavLink>
  )
}
