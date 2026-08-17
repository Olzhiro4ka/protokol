import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { ProtocolRow } from '@shared/types'
import { formatDate } from '@shared/dates'
import { useAppStore } from '../stores/app'
import { useThemeStore } from '../app/theme'
import { notify, notifyFailure } from '../stores/toasts'
import { formatKeys, shortcutById } from '../shortcuts'
import type { ShortcutId } from '../shortcuts'
import { api } from '../api'

/**
 * Командная палитра. Открывается по Ctrl+K с любого экрана и заменяет собой
 * прежний переход в полноэкранный поиск: сам поиск никуда не делся, он
 * открывается отсюда строкой «Показать все результаты».
 *
 * Без префикса – вперемешку действия и протоколы. С префиксом «>» – только
 * действия. Недоступные сейчас действия не показываются вовсе: серая строка,
 * на которую нельзя нажать, ничего не объясняет.
 */

/** Сколько протоколов показывать до перехода в полноэкранный поиск. */
const PROTOCOL_LIMIT = 6

interface Command {
  id: string
  title: string
  hint: string
  shortcut?: ShortcutId
  run: () => void | Promise<void>
}

export function CommandPalette({
  onClose,
  onHelp
}: {
  onClose: () => void
  onHelp: () => void
}): JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const refreshShell = useAppStore((state) => state.refresh)
  const themePreference = useThemeStore((state) => state.preference)
  const setPreference = useThemeStore((state) => state.setPreference)

  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [protocols, setProtocols] = useState<ProtocolRow[]>([])
  const input = useRef<HTMLInputElement>(null)
  // Куда вернуть фокус, когда палитра закроется.
  const opener = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement ? document.activeElement : null
  )

  useEffect(() => {
    input.current?.focus()
    const previous = opener.current
    return () => previous?.focus()
  }, [])

  /** Протокол, открытый сейчас: от него зависят действия «этого протокола». */
  const currentProtocolId = useMemo(() => {
    const match = /^\/protocols\/([^/]+)/.exec(location.pathname)
    const id = match?.[1]
    return id && id !== 'new' ? id : null
  }, [location.pathname])

  const onlyCommands = query.startsWith('>')
  const term = (onlyCommands ? query.slice(1) : query).trim().toLowerCase()

  /* Протоколы ищутся по мере ввода, но только когда это не режим действий. */
  useEffect(() => {
    if (onlyCommands || term.length === 0) {
      setProtocols([])
      return
    }
    let cancelled = false
    void api.protocols
      .list({ query: term, limit: PROTOCOL_LIMIT })
      .then((rows) => {
        if (!cancelled) setProtocols(rows)
      })
      .catch(() => {
        if (!cancelled) setProtocols([])
      })
    return () => {
      cancelled = true
    }
  }, [term, onlyCommands])

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      {
        id: 'new-protocol',
        title: 'Создать протокол',
        hint: 'новый черновик',
        shortcut: 'newProtocol',
        run: () => navigate('/protocols/new')
      }
    ]

    if (currentProtocolId) {
      list.push(
        {
          id: 'duplicate',
          title: 'Создать по образцу текущего протокола',
          hint: 'состав и повестка',
          run: () => navigate(`/protocols/${currentProtocolId}?duplicate=1`)
        },
        {
          id: 'export',
          title: 'Выгрузить текущий протокол в Word',
          hint: 'экран выгрузки',
          run: () => navigate(`/export?kind=protocol&id=${currentProtocolId}`)
        },
        {
          id: 'print',
          title: 'Напечатать текущий протокол',
          hint: 'системный диалог печати',
          shortcut: 'print',
          run: async () => {
            await api.print.dialog({ kind: 'protocol', protocolId: currentProtocolId })
          }
        },
        {
          id: 'pdf',
          title: 'Сохранить текущий протокол в PDF',
          hint: 'папка выгрузки',
          run: async () => {
            const file = await api.print.pdf({ kind: 'protocol', protocolId: currentProtocolId })
            notify(`Сохранено в PDF: ${file.name}`)
          }
        },
        {
          id: 'edit',
          title: 'Открыть текущий протокол в редакторе',
          hint: 'правка',
          run: () => navigate(`/protocols/${currentProtocolId}/edit`)
        }
      )
    }

    for (const [path, title] of [
      ['/today', 'Сегодня'],
      ['/protocols', 'Протоколы'],
      ['/tasks', 'Поручения'],
      ['/people', 'Люди'],
      ['/search', 'Поиск'],
      ['/labels', 'Метки'],
      ['/export', 'Выгрузка'],
      ['/settings', 'Настройки']
    ] as [string, string][]) {
      list.push({
        id: `open${path}`,
        title: `Открыть «${title}»`,
        hint: 'экран',
        run: () => navigate(path)
      })
    }

    list.push(
      {
        id: 'theme',
        title: `Сменить тему: сейчас ${themePreference === 'system' ? 'как в системе' : themePreference === 'dark' ? 'тёмная' : 'светлая'}`,
        hint: 'светлая, тёмная, как в системе',
        run: () => {
          const next =
            themePreference === 'light' ? 'dark' : themePreference === 'dark' ? 'system' : 'light'
          setPreference(next)
          void api.settings
            .get()
            .then((settings) => api.settings.save({ ...settings, theme: next }))
          notify(
            `Тема: ${next === 'system' ? 'как в системе' : next === 'dark' ? 'тёмная' : 'светлая'}.`
          )
        }
      },
      {
        id: 'help',
        title: 'Справка по клавишам',
        hint: 'список сочетаний',
        shortcut: 'help',
        run: onHelp
      },
      {
        id: 'backup',
        title: 'Создать копию данных',
        hint: 'zip-архив в папке backups',
        run: async () => {
          const file = await api.backup.create()
          void refreshShell()
          notify(`Копия создана: ${file.name}.`)
        }
      }
    )

    return list
  }, [currentProtocolId, navigate, onHelp, refreshShell, setPreference, themePreference])

  const shownCommands = useMemo(
    () => commands.filter((command) => !term || command.title.toLowerCase().includes(term)),
    [commands, term]
  )

  interface Row {
    key: string
    title: string
    hint: string
    keys?: string
    run: () => void | Promise<void>
  }

  const rows: Row[] = [
    ...shownCommands.map((command) => {
      const shortcut = command.shortcut ? shortcutById(command.shortcut) : undefined
      return {
        key: `command-${command.id}`,
        title: command.title,
        hint: command.hint,
        keys: shortcut ? formatKeys(shortcut.keys) : undefined,
        run: command.run
      }
    }),
    ...protocols.map((row) => ({
      key: `protocol-${row.id}`,
      title: `Протокол № ${row.number} от ${formatDate(row.date)}`,
      hint: row.meetingTypeName || 'протокол',
      run: () => navigate(`/protocols/${row.id}`)
    }))
  ]

  if (!onlyCommands && term.length > 0) {
    rows.push({
      key: 'search-all',
      title: `Показать все результаты по запросу «${term}»`,
      hint: 'полноэкранный поиск',
      run: () => navigate(`/search?q=${encodeURIComponent(term)}`)
    })
  }

  const current = Math.min(active, Math.max(rows.length - 1, 0))

  const choose = (row: Row | undefined): void => {
    if (!row) return
    onClose()
    void Promise.resolve(row.run()).catch((error: unknown) => {
      notifyFailure(error, 'Действие не выполнено.')
    })
  }

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((value) => (rows.length === 0 ? 0 : (value + 1) % rows.length))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((value) => (rows.length === 0 ? 0 : (value - 1 + rows.length) % rows.length))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActive(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActive(Math.max(rows.length - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(rows[current])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Tab') {
      // Ловушка фокуса: в палитре одно поле, уходить из него некуда.
      event.preventDefault()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]"
      style={{ background: 'var(--overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex w-[640px] max-w-full flex-col border border-line-strong bg-surface shadow-pop">
        <input
          ref={input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          className="h-row-palette w-full border-b border-line bg-paper px-4 text-[14px] text-ink outline-none placeholder:text-ink-3"
          placeholder="Команда или протокол, «>» – только команды"
          aria-label="Командная палитра"
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={rows[current] ? `palette-${rows[current].key}` : undefined}
        />

        <ul id="palette-list" role="listbox" aria-label="Команды и протоколы" className="scroll-y">
          {rows.length === 0 && (
            <li className="px-4 py-3 text-[13px] text-ink-3">
              Ничего не нашлось. Уберите часть запроса или нажмите Esc.
            </li>
          )}
          {rows.map((row, index) => (
            <li
              key={row.key}
              id={`palette-${row.key}`}
              role="option"
              aria-selected={index === current}
              className={`flex cursor-default items-baseline gap-3 px-4 py-2 ${
                index === current ? 'bg-accent-soft' : ''
              }`}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => {
                event.preventDefault()
                choose(row)
              }}
            >
              <span className="min-w-0 flex-1 truncate text-[13px]">{row.title}</span>
              {row.keys && <span className="font-mono text-[11px] text-ink-3">{row.keys}</span>}
              <span className="flex-none text-[11px] text-ink-3">{row.hint}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
