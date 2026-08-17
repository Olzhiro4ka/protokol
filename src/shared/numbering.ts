/**
 * Шаблон номера протокола. Лежит в общей части, потому что нужен обоим
 * процессам: main генерирует номер, настройки показывают образец.
 *
 * Поддерживаемые подстановки:
 *   {номер} – порядковый номер внутри года и вида совещания;
 *   {вид}   – буквенный код вида совещания, например ГД;
 *   {год}   – четыре цифры года.
 */

export const DEFAULT_NUMBERING = '{номер}/{вид}'

/**
 * Следующий вариант номера, когда предложенный уже занят: увеличивается
 * первое число в строке. «12/ГД» → «13/ГД», «б/н» → «б/н 2».
 *
 * Нужен при создании протокола: между вычислением номера и записью в базу
 * его мог занять другой протокол.
 */
export function bumpNumber(value: string): string {
  const match = /\d+/.exec(value)
  if (!match) return `${value} 2`
  const next = String(Number(match[0]) + 1)
  return value.slice(0, match.index) + next + value.slice(match.index + match[0].length)
}

/** Подставляет значения в шаблон. Неизвестные подстановки остаются как есть. */
export function applyTemplate(
  template: string,
  values: { number: number; code: string; year: string }
): string {
  return template
    .replace(/\{номер\}/g, String(values.number))
    .replace(/\{вид\}/g, values.code)
    .replace(/\{год\}/g, values.year)
    .replace(/\/$/, '')
    .trim()
}
