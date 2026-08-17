import { useEffect } from 'react'
import type { ShortcutScope } from '../shortcuts'
import { SCOPE_TITLE, SHORTCUTS, formatKeys } from '../shortcuts'
import { Button } from './ui'

/**
 * Справка по клавишам. Список тот же самый, что и обработчики: и то и другое
 * берётся из реестра, разойтись им негде.
 */

const ORDER: ShortcutScope[] = ['global', 'editor', 'protocol', 'protocols', 'picker']

export function ShortcutsHelp({ onClose }: { onClose: () => void }): JSX.Element {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'var(--overlay)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-help-title"
        className="flex max-h-full w-[560px] flex-col border border-line-strong bg-surface shadow-pop"
      >
        <header className="border-b border-line px-4 py-3">
          <h2 id="shortcuts-help-title" className="text-[15px] font-semibold">
            Горячие клавиши
          </h2>
        </header>

        <div className="scroll-y flex flex-col gap-4 p-4">
          {ORDER.map((scope) => {
            const rows = SHORTCUTS.filter((item) => item.scope === scope)
            if (rows.length === 0) return null
            return (
              <section key={scope} className="flex flex-col gap-[6px]">
                <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
                  {SCOPE_TITLE[scope]}
                </h3>
                {rows.map((row) => (
                  <div key={`${row.scope}-${row.id}`} className="flex items-baseline gap-3">
                    <span className="w-[132px] flex-none font-mono text-[12px] text-ink-2">
                      {formatKeys(row.keys)}
                    </span>
                    <span className="text-[13px] leading-[18px]">{row.title}</span>
                  </div>
                ))}
              </section>
            )
          })}

          <p className="text-[12px] leading-[17px] text-ink-3">
            Карточку на доске поручений можно не только перетащить мышью: на самой карточке есть
            поле «Статус», до него доходит Tab, и оно переносит поручение в другой столбец.
          </p>
        </div>

        <footer className="mt-auto flex gap-2 border-t border-line px-4 py-3">
          <Button variant="primary" autoFocus onClick={onClose}>
            Закрыть
          </Button>
        </footer>
      </div>
    </div>
  )
}
