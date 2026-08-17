import type { ReactNode } from 'react'

interface TopBarProps {
  title: string
  /** Короткая справка справа от заголовка: «11 записей», дата, статус. */
  subtitle?: ReactNode
  /** Кнопки и переключатели, прижатые к правому краю. */
  actions?: ReactNode
  /** Кнопка возврата слева от заголовка. */
  back?: ReactNode
}

/** Шапка экрана. Одинаковая на всех десяти экранах. */
export function TopBar({ title, subtitle, actions, back }: TopBarProps): JSX.Element {
  return (
    <header className="flex h-topbar flex-none items-center gap-4 border-b border-line bg-surface px-5">
      {back}
      <h1 className="text-[15px] font-semibold leading-5">{title}</h1>
      {subtitle && <div className="font-mono text-[12px] text-ink-3">{subtitle}</div>}
      {actions && <div className="ml-auto flex items-center gap-[10px]">{actions}</div>}
    </header>
  )
}
