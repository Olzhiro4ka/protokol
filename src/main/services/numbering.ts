import type { MeetingType } from '../../shared/types'
import { DEFAULT_NUMBERING, applyTemplate } from '../../shared/numbering'

/**
 * Генерация номера протокола по шаблону из настроек.
 *
 * Нумерация ведётся отдельно по каждому виду совещания внутри года: так
 * заведено в делопроизводстве и так получается 1/ГД и 1/ЗК в одном году.
 * Сама подстановка в шаблон живёт в общей части – её же показывают настройки.
 */

export { DEFAULT_NUMBERING, applyTemplate }

export interface NumberingContext {
  template: string
  year: string
  meetingType: Pick<MeetingType, 'code'> | null
  /** Номера уже существующих протоколов этого года. */
  existingNumbers: string[]
}

/**
 * Вытаскивает порядковый номер из готовой строки номера.
 * «12/ГД» → 12, «12» → 12, «ГД-12» → 12, «б/н» → null.
 */
export function sequenceOf(value: string): number | null {
  const match = /\d+/.exec(value)
  if (!match) return null
  return Number(match[0])
}

/**
 * Следующий свободный номер. Берётся максимум среди номеров того же вида
 * и увеличивается на единицу – дыры в нумерации не переиспользуются.
 */
export function nextNumber(context: NumberingContext): string {
  const code = context.meetingType?.code ?? ''
  const template = context.template.trim() || DEFAULT_NUMBERING

  // Номер того же вида отличается кодом: сравниваем по хвосту строки.
  const sameKind = context.existingNumbers.filter((value) => {
    if (!code) return true
    return value.toUpperCase().includes(code.toUpperCase())
  })

  let max = 0
  for (const value of sameKind) {
    const sequence = sequenceOf(value)
    if (sequence !== null && sequence > max) max = sequence
  }

  return applyTemplate(template, { number: max + 1, code, year: context.year })
}
