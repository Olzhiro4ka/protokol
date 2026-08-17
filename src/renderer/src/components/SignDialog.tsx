import { useEffect, useRef } from 'react'
import type { ValidationIssue } from '@shared/types'
import { withCount } from '@shared/plural'
import { Button } from './ui'

/**
 * Замечания перед подписанием. Не запрещает подписать – показывает, что
 * именно не так, и доводит до нужного поля. Решение за человеком: бывает,
 * что протокол подписывают и с пустым сроком.
 *
 * Клик по замечанию ведёт в редактор к тому полю, о котором оно говорит.
 */

interface SignDialogProps {
  issues: ValidationIssue[]
  busy: boolean
  /** Перейти к полю, о котором замечание. */
  onFix: (anchor: string) => void
  onSignAnyway: () => void
  onClose: () => void
}

export function SignDialog({
  issues,
  busy,
  onFix,
  onSignAnyway,
  onClose
}: SignDialogProps): JSX.Element {
  const first = useRef<HTMLButtonElement>(null)

  // Фокус приходит в окно сразу: иначе Tab уводит на экран под ним.
  useEffect(() => {
    first.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const errors = issues.filter((issue) => issue.level === 'error')
  const warnings = issues.filter((issue) => issue.level === 'warning')

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'var(--overlay)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-dialog-title"
        className="flex max-h-full w-[560px] flex-col border border-line-strong bg-surface shadow-pop"
      >
        <header className="border-b border-line px-4 py-3">
          <h2 id="sign-dialog-title" className="text-[15px] font-semibold">
            Перед подписанием
          </h2>
          <p className="mt-1 text-[12px] leading-[17px] text-ink-2">
            {errors.length > 0
              ? `Найдено ${withCount(errors.length, 'ошибка', 'ошибки', 'ошибок')}`
              : 'Ошибок нет'}
            {warnings.length > 0
              ? `, ${withCount(warnings.length, 'предупреждение', 'предупреждения', 'предупреждений')}`
              : ''}
            . Подписать можно и так, но лучше сначала посмотреть.
          </p>
        </header>

        <div className="scroll-y flex flex-col gap-[6px] p-4">
          {[...errors, ...warnings].map((issue, index) => (
            <button
              key={`${issue.code}-${issue.anchor}-${index}`}
              type="button"
              ref={index === 0 ? first : undefined}
              className="flex items-start gap-[10px] border border-line bg-paper px-[10px] py-2 text-left hover:bg-surface-2"
              onClick={() => onFix(issue.anchor)}
            >
              <span
                aria-hidden
                className="mt-[5px] h-2 w-2 flex-none"
                style={{
                  background: issue.level === 'error' ? 'var(--st-overdue)' : 'var(--st-progress)'
                }}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                <span className="text-[13px] leading-[18px]">{issue.text}</span>
                <span className="text-[11px] text-ink-3">
                  {issue.level === 'error' ? 'ошибка' : 'предупреждение'} · перейти к полю
                </span>
              </span>
            </button>
          ))}
        </div>

        <footer className="mt-auto flex gap-2 border-t border-line px-4 py-3">
          <Button variant="primary" onClick={onClose} disabled={busy}>
            Исправить
          </Button>
          <Button onClick={onSignAnyway} disabled={busy}>
            Подписать всё равно
          </Button>
        </footer>
      </div>
    </div>
  )
}
