import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes
} from 'react'
import type { LabelColor, ProtocolStatus, TaskStatus } from '@shared/types'
import { PROTOCOL_STATUS_LABEL, TASK_STATUS_LABEL } from '@shared/types'

/**
 * Общие элементы интерфейса. Все размеры и цвета берутся из токенов через
 * классы Tailwind – собственных значений здесь нет.
 */

/* ── Кнопки ──────────────────────────────────────────────────────────────── */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'
}

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...rest
}: ButtonProps): JSX.Element {
  const base =
    'inline-flex h-button items-center gap-2 px-4 text-[13px] disabled:text-ink-3 disabled:border-line disabled:bg-transparent disabled:cursor-not-allowed'
  const look = {
    primary: 'bg-accent text-on-accent font-semibold hover:brightness-95 active:brightness-90',
    secondary: 'border border-line-strong bg-paper text-ink hover:bg-surface',
    quiet: 'text-accent hover:underline px-2',
    danger: 'border border-line-strong bg-paper text-overdue hover:bg-surface'
  }[variant]
  return <button type={type} className={`${base} ${look} ${className}`} {...rest} />
}

/* ── Поля ────────────────────────────────────────────────────────────────── */

interface FieldProps {
  label: string
  children: ReactNode
  /** Подсказка под полем: пояснение или причина ошибки. */
  hint?: ReactNode
  className?: string
  /** Метка для перехода из списка замечаний проверки. */
  'data-anchor'?: string
}

export function Field({
  label,
  children,
  hint,
  className = '',
  'data-anchor': anchor
}: FieldProps): JSX.Element {
  return (
    <label className={`flex flex-col gap-1 ${className}`} data-anchor={anchor}>
      <span className="text-[11px] leading-[14px] text-ink-3">{label}</span>
      {children}
      {hint && <span className="text-[11px] leading-[14px] text-ink-3">{hint}</span>}
    </label>
  )
}

const inputClass =
  'h-control w-full border border-line-strong bg-paper px-[10px] text-[13px] text-ink placeholder:text-ink-3'

export function TextInput({
  className = '',
  ...rest
}: InputHTMLAttributes<HTMLInputElement>): JSX.Element {
  return <input className={`${inputClass} ${className}`} {...rest} />
}

export function TextArea({
  className = '',
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>): JSX.Element {
  return (
    <textarea
      className={`w-full resize-y border border-line-strong bg-paper px-[10px] py-2 text-[13px] leading-6 text-ink placeholder:text-ink-3 ${className}`}
      {...rest}
    />
  )
}

interface SelectProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
  className?: string
  id?: string
  disabled?: boolean
  'aria-label'?: string
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className = '',
  ...rest
}: SelectProps<T>): JSX.Element {
  return (
    <select
      className={`${inputClass} ${className}`}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      {...rest}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

/* ── Панели и состояния ──────────────────────────────────────────────────── */

export function Panel({
  title,
  children,
  actions,
  className = ''
}: {
  title?: string
  children: ReactNode
  actions?: ReactNode
  className?: string
}): JSX.Element {
  return (
    <section className={`flex min-h-0 flex-col border border-line bg-surface ${className}`}>
      {title && (
        <header className="flex h-head-panel flex-none items-center gap-3 border-b border-line px-[14px]">
          <h2 className="text-[11px] uppercase leading-[14px] tracking-[0.1em] text-ink-3">
            {title}
          </h2>
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function EmptyState({
  title,
  description,
  actions
}: {
  title: string
  description: ReactNode
  actions?: ReactNode
}): JSX.Element {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="flex w-[520px] flex-col items-start gap-[14px]">
        <div className="relative h-[72px] w-[56px] border border-line-strong bg-paper" aria-hidden>
          <div className="absolute bottom-0 left-[10px] top-0 w-px bg-line" />
        </div>
        <h2 className="text-[22px] font-semibold leading-7">{title}</h2>
        <p className="text-[14px] leading-[22px] text-ink-2">{description}</p>
        {actions && <div className="flex gap-[10px]">{actions}</div>}
      </div>
    </div>
  )
}

/** Сообщение об ошибке: что произошло и что делать. */
export function ErrorNote({ error, hint }: { error: string; hint?: string }): JSX.Element {
  return (
    <div
      role="alert"
      className="flex flex-col gap-1 border border-overdue bg-overdue-soft px-3 py-2 text-[13px] leading-5 text-ink"
    >
      <span className="font-semibold">{error}</span>
      {hint && <span className="text-[12px] text-ink-2">{hint}</span>}
    </div>
  )
}

export function Loading({ what }: { what: string }): JSX.Element {
  return (
    <div className="p-page-pad text-[13px] text-ink-3" role="status">
      {what}…
    </div>
  )
}

/* ── Метки и статусы ─────────────────────────────────────────────────────── */

const LABEL_VAR: Record<LabelColor, string> = {
  1: 'var(--l1)',
  2: 'var(--l2)',
  3: 'var(--l3)',
  4: 'var(--l4)',
  5: 'var(--l5)',
  6: 'var(--l6)',
  7: 'var(--l7)',
  8: 'var(--l8)'
}

const LABEL_SOFT_VAR: Record<LabelColor, string> = {
  1: 'var(--l1-soft)',
  2: 'var(--l2-soft)',
  3: 'var(--l3-soft)',
  4: 'var(--l4-soft)',
  5: 'var(--l5-soft)',
  6: 'var(--l6-soft)',
  7: 'var(--l7-soft)',
  8: 'var(--l8-soft)'
}

export function labelColorVar(color: LabelColor): string {
  return LABEL_VAR[color]
}

/** Мягкая заливка того же цвета – фон чипа метки. */
export function labelSoftVar(color: LabelColor): string {
  return LABEL_SOFT_VAR[color]
}

/**
 * Чип метки: заливка и рамка цветом метки, слева плашка того же цвета.
 * Цвет несёт сам чип, а не одна точка внутри него – так восемь меток в
 * списке различаются с одного взгляда.
 */
export function TagBadge({
  name,
  color,
  auto,
  onRemove
}: {
  name: string
  color: LabelColor
  auto?: boolean
  onRemove?: () => void
}): JSX.Element {
  return (
    <span
      className={`inline-flex h-chip min-w-0 max-w-[180px] items-center gap-[6px] border pr-2 text-[12px] text-ink ${
        auto ? 'border-dashed' : ''
      }`}
      style={{ background: labelSoftVar(color), borderColor: labelColorVar(color) }}
      title={auto ? `${name} – метка поставлена правилом автопокраски` : name}
    >
      <span
        className="h-full w-[6px] flex-none"
        style={{ background: labelColorVar(color) }}
        aria-hidden
      />
      <span className="truncate">{name}</span>
      {onRemove && !auto && (
        <button
          type="button"
          className="flex-none text-ink-2 hover:text-ink"
          onClick={onRemove}
          aria-label={`Снять метку ${name}`}
        >
          ✕
        </button>
      )}
    </span>
  )
}

/**
 * Метки в узкой колонке таблицы: первая целиком, остальные счётчиком «+N»
 * с полным перечнем в подсказке.
 *
 * Две метки в колонку не помещаются: от каждой остаётся по две буквы, и
 * читать нечего. Обрезанная посередине рамка вдобавок выглядит так, будто
 * таблица уехала за край окна, поэтому обрезается название внутри рамки,
 * а не сама рамка.
 */
export function TagStrip({
  tags,
  max = 1
}: {
  tags: { id: string; name: string; color: LabelColor; auto?: boolean }[]
  max?: number
}): JSX.Element | null {
  if (tags.length === 0) return null
  const shown = tags.slice(0, max)
  const rest = tags.length - shown.length

  return (
    <span className="flex min-w-0 items-center gap-[6px]">
      {shown.map((tag) => (
        <TagBadge key={tag.id} name={tag.name} color={tag.color} auto={tag.auto} />
      ))}
      {rest > 0 && (
        <span
          className="flex-none px-1 font-mono text-[11px] text-ink-3"
          title={tags
            .slice(max)
            .map((tag) => tag.name)
            .join(', ')}
        >
          +{rest}
        </span>
      )}
    </span>
  )
}

const TASK_STATUS_VAR: Record<TaskStatus, string> = {
  new: 'var(--st-new)',
  in_progress: 'var(--st-progress)',
  done: 'var(--st-done)',
  cancelled: 'var(--st-cancel)'
}

const TASK_STATUS_SOFT_VAR: Record<TaskStatus, string> = {
  new: 'var(--st-new-soft)',
  in_progress: 'var(--st-progress-soft)',
  done: 'var(--st-done-soft)',
  cancelled: 'var(--st-cancel-soft)'
}

export function taskStatusVar(status: TaskStatus): string {
  return TASK_STATUS_VAR[status]
}

export function taskStatusSoftVar(status: TaskStatus): string {
  return TASK_STATUS_SOFT_VAR[status]
}

/**
 * Чип статуса: заливка, рамка и точка одного цвета. Отдельная точка рядом с
 * серым текстом теряется в строке таблицы, поэтому цвет несёт весь чип.
 */
function Pill({
  color,
  soft,
  text,
  title
}: {
  color: string
  soft: string
  text: string
  title?: string
}): JSX.Element {
  return (
    <span
      className="inline-flex max-w-full items-center gap-[6px] border px-[6px] py-[1px] text-[12px] leading-[16px] text-ink"
      style={{ background: soft, borderColor: color }}
      title={title}
    >
      <span
        className="h-[6px] w-[6px] flex-none rounded-full"
        style={{ background: color }}
        aria-hidden
      />
      <span className="truncate">{text}</span>
    </span>
  )
}

export function TaskStatusDot({
  status,
  overdue
}: {
  status: TaskStatus
  /** Просрочка перекрашивает чип: срок важнее стадии работы. */
  overdue?: boolean
}): JSX.Element {
  // У просроченного чип красный, но подпись остаётся статусом: про срок
  // рядом уже говорит красная дата, а обрезанное «новое, просроч…» – нет.
  return (
    <Pill
      color={overdue ? 'var(--st-overdue)' : taskStatusVar(status)}
      soft={overdue ? 'var(--st-overdue-soft)' : taskStatusSoftVar(status)}
      text={TASK_STATUS_LABEL[status]}
      title={overdue ? `${TASK_STATUS_LABEL[status]}, просрочено` : undefined}
    />
  )
}

const PROTOCOL_STATUS_VAR: Record<ProtocolStatus, { color: string; soft: string }> = {
  draft: { color: 'var(--st-new)', soft: 'var(--st-new-soft)' },
  signed: { color: 'var(--st-done)', soft: 'var(--st-done-soft)' },
  archived: { color: 'var(--st-cancel)', soft: 'var(--st-cancel-soft)' }
}

export function ProtocolStatusDot({ status }: { status: ProtocolStatus }): JSX.Element {
  const look = PROTOCOL_STATUS_VAR[status]
  return <Pill color={look.color} soft={look.soft} text={PROTOCOL_STATUS_LABEL[status]} />
}

/** Горячая клавиша рядом с действием. */
export function Hotkey({ children }: { children: ReactNode }): JSX.Element {
  return (
    <span className="border border-line px-1 font-mono text-[10px] leading-[14px] text-ink-3">
      {children}
    </span>
  )
}
