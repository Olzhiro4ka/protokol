import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  WEEKDAYS_SHORT,
  addDays,
  addMonths,
  formatDate,
  formatDateLong,
  monthGrid,
  monthTitle,
  parseRussianDate,
  startOfMonth,
  today
} from '@shared/dates'

/**
 * Поле даты: русский формат в поле, календарь в выпадающем окне.
 *
 * Системное поле type="date" здесь не годится: оно показывает дату в формате
 * операционной системы, не переводится на русский и в тёмной теме остаётся
 * светлым. Поэтому поле своё – значение наружу всегда YYYY-MM-DD.
 *
 * Дату можно набрать руками: 10.08.2026, 10.08.26 или 100826. Разбор идёт
 * по выходе из поля, до этого набранное никуда не девается.
 */

interface DateFieldProps {
  /** YYYY-MM-DD или пусто. */
  value: string
  onChange: (value: string) => void
  'aria-label': string
  /** Компактный вид для полосы фильтров: без рамки и фона. */
  bare?: boolean
  className?: string
  disabled?: boolean
  /** Нижняя граница выбора – например, дата протокола у срока поручения. */
  min?: string
}

export function DateField({
  value,
  onChange,
  'aria-label': ariaLabel,
  bare = false,
  className = '',
  disabled = false,
  min
}: DateFieldProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const shown = typed ?? formatDate(value)

  useEffect(() => {
    if (!open) return
    const onClickOutside = (event: MouseEvent): void => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [open])

  /** Принимает 10.08.2026, 10.08.26 и 10082026 – люди набирают по-разному. */
  const commit = (raw: string): void => {
    const text = raw.trim()
    setTyped(null)
    if (!text) {
      onChange('')
      return
    }
    const digits = text.replace(/\D/g, '')
    const normalized =
      digits.length === 8
        ? `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`
        : /^\d{1,2}\.\d{1,2}\.\d{2}$/.test(text)
          ? text.replace(/(\d{2})$/, '20$1')
          : text
    const iso = parseRussianDate(normalized)
    // Непонятную дату не глотаем молча: поле возвращается к прежнему значению.
    if (iso) onChange(iso)
  }

  const frame = bare
    ? 'flex items-center gap-1'
    : 'flex h-control items-center gap-1 border border-line-strong bg-paper px-[6px]'

  return (
    <div className={`relative ${frame} ${className}`} ref={box}>
      <input
        className={`min-w-0 flex-1 bg-transparent font-mono text-[13px] text-ink outline-none placeholder:text-ink-3 ${
          bare ? 'w-[86px] text-[12px]' : ''
        }`}
        value={shown}
        placeholder="дд.мм.гггг"
        aria-label={ariaLabel}
        disabled={disabled}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit(event.currentTarget.value)
            setOpen(false)
          } else if (event.key === 'Escape' && open) {
            event.preventDefault()
            setOpen(false)
          } else if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      />
      <button
        type="button"
        className="flex-none px-1 text-ink-3 hover:text-accent"
        aria-label={`${ariaLabel}: открыть календарь`}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <CalendarIcon />
      </button>
      {value && !disabled && (
        <button
          type="button"
          className="flex-none px-1 text-[12px] text-ink-3 hover:text-ink"
          aria-label={`${ariaLabel}: очистить`}
          onClick={() => {
            setTyped(null)
            onChange('')
          }}
        >
          ✕
        </button>
      )}

      {open && (
        <Calendar
          value={value}
          min={min}
          onPick={(iso) => {
            setTyped(null)
            onChange(iso)
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function CalendarIcon(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden fill="none">
      <rect x="1.5" y="2.5" width="11" height="10" stroke="currentColor" />
      <path d="M1.5 5.5h11M4.5 1v3M9.5 1v3" stroke="currentColor" />
    </svg>
  )
}

/* ── Календарь ───────────────────────────────────────────────────────────── */

function Calendar({
  value,
  min,
  onPick,
  onClose
}: {
  value: string
  min?: string
  onPick: (iso: string) => void
  onClose: () => void
}): JSX.Element {
  const now = today()
  const [cursor, setCursor] = useState(() => startOfMonth(value || now))
  // Клавиатурная каретка: по ней ходят стрелки, Enter выбирает её день.
  const [focus, setFocus] = useState(value || now)
  const grid = useMemo(() => monthGrid(cursor), [cursor])
  const gridRef = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // У правого края экрана календарь прижимается к правому краю поля: иначе
  // он уезжает за границу прокручиваемой области и обрезается.
  const [alignRight, setAlignRight] = useState(false)

  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    if (element.getBoundingClientRect().right > clipRight(element) - 8) setAlignRight(true)
  }, [])

  useEffect(() => {
    gridRef.current?.querySelector<HTMLButtonElement>('[data-focused="true"]')?.focus()
  }, [focus])

  const move = (days: number): void => {
    const next = addDays(focus, days)
    setFocus(next)
    setCursor(startOfMonth(next))
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const keys: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7
    }
    const step = keys[event.key]
    if (step !== undefined) {
      event.preventDefault()
      move(step)
    } else if (event.key === 'PageUp') {
      event.preventDefault()
      const next = addMonths(focus, -1)
      setFocus(next)
      setCursor(startOfMonth(next))
    } else if (event.key === 'PageDown') {
      event.preventDefault()
      const next = addMonths(focus, 1)
      setFocus(next)
      setCursor(startOfMonth(next))
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!min || focus >= min) onPick(focus)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div
      className={`absolute top-[calc(100%+2px)] z-20 w-[248px] border border-accent bg-paper p-2 shadow-pop ${
        alignRight ? 'right-0' : 'left-0'
      }`}
      role="dialog"
      aria-label="Календарь"
      ref={box}
    >
      <div className="mb-2 flex items-center gap-1">
        <NavButton label="Предыдущий месяц" onClick={() => setCursor(addMonths(cursor, -1))}>
          ‹
        </NavButton>
        <span className="flex-1 text-center text-[13px] font-semibold">{monthTitle(cursor)}</span>
        <NavButton label="Следующий месяц" onClick={() => setCursor(addMonths(cursor, 1))}>
          ›
        </NavButton>
      </div>

      <div className="mb-1 grid grid-cols-7 gap-[2px]">
        {WEEKDAYS_SHORT.map((day) => (
          <span key={day} className="text-center text-[11px] leading-[16px] text-ink-3">
            {day}
          </span>
        ))}
      </div>

      {/* Клавиши ловит сетка целиком: фокус всегда на одном из дней внутри. */}
      <div className="grid grid-cols-7 gap-[2px]" onKeyDown={onKeyDown} ref={gridRef}>
        {grid.map((day, index) => {
          const selected = day.iso === value
          const isToday = day.iso === now
          const blocked = Boolean(min && day.iso < min)
          const weekend = index % 7 >= 5
          return (
            <button
              key={day.iso}
              type="button"
              data-focused={day.iso === focus}
              tabIndex={day.iso === focus ? 0 : -1}
              disabled={blocked}
              aria-label={formatDateLong(day.iso)}
              aria-current={isToday ? 'date' : undefined}
              className={`h-control-sm font-mono text-[12px] ${
                selected
                  ? 'bg-accent font-semibold text-on-accent'
                  : blocked
                    ? 'text-ink-3'
                    : day.inMonth
                      ? `hover:bg-accent-soft ${weekend ? 'text-ink-2' : 'text-ink'}`
                      : 'text-ink-3 hover:bg-accent-soft'
              }`}
              style={
                isToday && !selected
                  ? { outline: '1px solid var(--accent)', outlineOffset: '-1px' }
                  : undefined
              }
              onClick={() => onPick(day.iso)}
              onFocus={() => setFocus(day.iso)}
            >
              {Number(day.iso.slice(8))}
            </button>
          )
        })}
      </div>

      <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
        <button
          type="button"
          className="text-[12px] text-accent hover:underline"
          onClick={() => onPick(now)}
        >
          Сегодня
        </button>
        <span className="ml-auto font-mono text-[11px] text-ink-3">↑↓←→ · Enter</span>
      </div>
    </div>
  )
}

/**
 * Правая граница, за которой календарь обрежется. Обрезает не окно, а
 * ближайший прокручиваемый предок: колонка редактора уже окна, и выпадающий
 * календарь у её правого края уходит под границу, а не за экран.
 */
function clipRight(element: HTMLElement): number {
  let parent = element.parentElement
  while (parent) {
    const overflow = getComputedStyle(parent)
    if (overflow.overflowX !== 'visible' || overflow.overflowY !== 'visible') {
      return parent.getBoundingClientRect().right
    }
    parent = parent.parentElement
  }
  return window.innerWidth
}

function NavButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: string
}): JSX.Element {
  return (
    <button
      type="button"
      className="h-[24px] w-[24px] border border-line-strong bg-paper text-[13px] text-ink-2 hover:bg-surface"
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
