/**
 * Работа с датами. В базе даты хранятся строками YYYY-MM-DD, русский формат
 * появляется только на выводе. Часовые пояса здесь не участвуют: дата
 * совещания – это календарный день, а не момент времени.
 */

const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря'
]

const MONTHS_NOMINATIVE = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь'
]

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']

/** Понедельник первым – так выглядит русский календарь. */
export const WEEKDAYS_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']

/** YYYY-MM-DD → 30.01.2017. Пустая строка остаётся пустой. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return iso
  return `${match[3]}.${match[2]}.${match[1]}`
}

/** YYYY-MM-DD → 30 января 2017 г. */
export function formatDateLong(iso: string | null | undefined): string {
  if (!iso) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return iso
  const month = MONTHS_GENITIVE[Number(match[2]) - 1] ?? ''
  return `${Number(match[3])} ${month} ${match[1]} г.`
}

/** 30.01.2017 → YYYY-MM-DD. Возвращает null, если разобрать не удалось. */
export function parseRussianDate(value: string): string | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value.trim())
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  return makeIso(year, month, day)
}

/** Собирает YYYY-MM-DD и проверяет, что такой день существует. */
export function makeIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null
  if (date.getUTCDate() !== day) return null
  return toIso(date)
}

export function toIso(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function fromIso(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1))
}

/** Сегодняшний календарный день по локальному времени пользователя. */
export function today(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0')
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDays(iso: string, days: number): string {
  const date = fromIso(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return toIso(date)
}

/** Первое число месяца, в котором лежит дата. */
export function startOfMonth(iso: string): string {
  const date = fromIso(iso)
  return toIso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)))
}

/**
 * Сдвиг на месяцы. День сохраняется, но не выходит за границу месяца:
 * 31 января минус месяц – это 31 декабря, а плюс месяц – 28 февраля.
 */
export function addMonths(iso: string, months: number): string {
  const date = fromIso(iso)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return toIso(new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay))))
}

/** «август 2026» – подпись в шапке календаря. */
export function monthTitle(iso: string): string {
  const date = fromIso(iso)
  const month = MONTHS_NOMINATIVE[date.getUTCMonth()] ?? ''
  return `${month} ${date.getUTCFullYear()}`
}

/**
 * Сетка календарного месяца: шесть недель по семь дней, начиная с
 * понедельника. Дни соседних месяцев входят в сетку – без них числа
 * прыгают по столбцам при смене месяца.
 */
export function monthGrid(iso: string): { iso: string; inMonth: boolean }[] {
  const first = fromIso(startOfMonth(iso))
  const weekday = first.getUTCDay()
  const shift = weekday === 0 ? -6 : 1 - weekday
  const start = addDays(toIso(first), shift)
  const month = first.getUTCMonth()

  return Array.from({ length: 42 }, (_, index) => {
    const day = addDays(start, index)
    return { iso: day, inMonth: fromIso(day).getUTCMonth() === month }
  })
}

/** Последний день месяца, в котором лежит дата. */
export function endOfMonth(iso: string): string {
  const date = fromIso(iso)
  return toIso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)))
}

/** Понедельник и воскресенье недели, в которую попадает дата. */
export function weekRange(iso: string): { from: string; to: string } {
  const date = fromIso(iso)
  const weekday = date.getUTCDay()
  const shift = weekday === 0 ? -6 : 1 - weekday
  const from = addDays(iso, shift)
  return { from, to: addDays(from, 6) }
}

export function daysBetween(from: string, to: string): number {
  const ms = fromIso(to).getTime() - fromIso(from).getTime()
  return Math.round(ms / 86_400_000)
}

/**
 * Просрочка не хранится в базе, она всегда вычисляется:
 * срок раньше сегодня, а статус не «выполнено» и не «отменено».
 */
export function isOverdue(
  dueDate: string | null | undefined,
  status: string,
  now: string = today()
): boolean {
  if (!dueDate) return false
  if (status === 'done' || status === 'cancelled') return false
  return dueDate < now
}

/** «просрочено 7 дн.» – короткая подпись под датой. */
export function overdueLabel(dueDate: string, now: string = today()): string {
  return `просрочено ${daysBetween(dueDate, now)} дн.`
}

/** «пятница, 04.08.2017» – подпись в шапке экрана «Сегодня». */
export function formatToday(iso: string): string {
  const weekday = WEEKDAYS[fromIso(iso).getUTCDay()] ?? ''
  return `${weekday}, ${formatDate(iso)}`
}

/** Отметка времени в ISO 8601 с таймзоной – для activity_log. */
export function nowStamp(now: Date = new Date()): string {
  const offset = -now.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const pad = (value: number): string => String(Math.floor(Math.abs(value))).padStart(2, '0')
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 19) + sign + pad(offset / 60) + ':' + pad(offset % 60)
}

/** «30.01 14:41» – колонка времени в истории изменений. */
export function formatStamp(stamp: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(stamp)
  if (!match) return stamp
  return `${match[3]}.${match[2]} ${match[4]}:${match[5]}`
}
