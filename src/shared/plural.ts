/**
 * Русские окончания при числах. «1 совпадение», «2 совпадения»,
 * «5 совпадений» – без этого счётчики в интерфейсе читаются как машинный вывод.
 *
 * Формы задаются в порядке: для 1, для 2–4, для 5 и больше.
 */
export function plural(count: number, one: string, few: string, many: string): string {
  const value = Math.abs(count) % 100
  const last = value % 10
  if (value > 10 && value < 20) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

/** Число вместе с подходящей формой слова: «5 совпадений». */
export function withCount(count: number, one: string, few: string, many: string): string {
  return `${count} ${plural(count, one, few, many)}`
}
