/**
 * Переход к полю по якорю из замечания проверки. Поля помечены атрибутом
 * data-anchor, значение приходит из main вместе с текстом замечания: так
 * список замечаний и разметка редактора связаны одной строкой, а не
 * догадками на стороне окна.
 */

/** Сколько кадров ждём появления поля: редактор мог ещё не отрисоваться. */
const ATTEMPTS = 30

function focusable(root: HTMLElement): HTMLElement | null {
  if (root.matches('input, textarea, select, button, [tabindex]')) return root
  return root.querySelector<HTMLElement>('input, textarea, select, button, [tabindex]')
}

/** Ищет поле и ставит в него фокус. Возвращает false, если поля нет. */
export function focusAnchor(anchor: string): boolean {
  const element = document.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(anchor)}"]`)
  if (!element) return false

  element.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const target = focusable(element)
  if (target) target.focus({ preventScroll: true })
  return true
}

/**
 * То же, но с ожиданием: после перехода из просмотра в редактор поле
 * появляется не сразу, а после загрузки черновика.
 */
export function focusAnchorWhenReady(anchor: string): void {
  let left = ATTEMPTS
  const tick = (): void => {
    if (focusAnchor(anchor)) return
    left -= 1
    if (left > 0) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
