import { useEffect } from 'react'
import type { Toast } from '../stores/toasts'
import { useToastStore } from '../stores/toasts'

/**
 * Сообщения в углу экрана. Не перебивают работу диалогом, но и не пропадают
 * незаметно: живут десять секунд, кнопку возврата видно и с клавиатуры –
 * до неё доходит Tab, потому что это обычная кнопка в потоке страницы.
 */

export function Toasts(): JSX.Element | null {
  const items = useToastStore((state) => state.items)
  if (items.length === 0) return null

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-30 flex w-[380px] flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {items.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  )
}

function ToastCard({ toast }: { toast: Toast }): JSX.Element {
  const dismiss = useToastStore((state) => state.dismiss)

  useEffect(() => {
    if (toast.lifetime <= 0) return
    const timer = window.setTimeout(() => dismiss(toast.id), toast.lifetime)
    return () => window.clearTimeout(timer)
  }, [toast.id, toast.lifetime, dismiss])

  return (
    <div
      className="pointer-events-auto flex flex-col gap-2 border bg-surface p-3 shadow-pop"
      style={{
        borderColor: toast.tone === 'error' ? 'var(--st-overdue)' : 'var(--line-strong)'
      }}
    >
      <span className="text-[13px] leading-[18px]">{toast.text}</span>
      {toast.hint && <span className="text-[12px] leading-[17px] text-ink-2">{toast.hint}</span>}
      <div className="flex items-center gap-3">
        {toast.action && (
          <button
            type="button"
            className="text-[13px] font-semibold text-accent hover:underline"
            onClick={() => {
              // Сообщение уходит сразу: действие уже началось, второй раз
              // нажимать нечего.
              dismiss(toast.id)
              void toast.action?.run()
            }}
          >
            {toast.action.label}
          </button>
        )}
        <button
          type="button"
          className="ml-auto text-[12px] text-ink-3 hover:text-ink"
          aria-label="Закрыть сообщение"
          onClick={() => dismiss(toast.id)}
        >
          Закрыть
        </button>
      </div>
    </div>
  )
}
