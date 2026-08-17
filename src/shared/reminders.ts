import type { ReminderSettings, TaskStatus } from './types'
import { addDays } from './dates'
import { withCount } from './plural'

/**
 * Правила напоминания о сроках: кого напоминать, когда и какими словами.
 * Здесь нет ни уведомлений, ни таймеров – только решение, которое можно
 * проверить тестом, а не запуском приложения в нужный час.
 */

/** Всё, что нужно знать о поручении, чтобы решить, напоминать ли о нём. */
export interface RemindableTask {
  dueDate: string | null
  status: TaskStatus
}

export interface ReminderDigest<T extends RemindableTask = RemindableTask> {
  overdue: T[]
  soon: T[]
}

/**
 * Что попадает в напоминание: просроченное и то, у чего срок подходит в
 * ближайшие daysAhead дней. Поручения без срока не напоминают ни о чём,
 * выполненные и отменённые – тоже.
 */
export function selectReminders<T extends RemindableTask>(
  tasks: T[],
  options: { now: string; daysAhead: number }
): ReminderDigest<T> {
  const limit = addDays(options.now, options.daysAhead)
  const open = tasks.filter(
    (task) => task.dueDate && task.status !== 'done' && task.status !== 'cancelled'
  )
  return {
    overdue: open.filter((task) => String(task.dueDate) < options.now),
    soon: open.filter(
      (task) => String(task.dueDate) >= options.now && String(task.dueDate) <= limit
    )
  }
}

/** Текст уведомления. Пусто – напоминать не о чем. */
export function reminderText(
  digest: ReminderDigest,
  daysAhead: number
): { title: string; body: string } | null {
  const parts: string[] = []
  if (digest.overdue.length > 0) {
    parts.push(
      `просрочено ${withCount(digest.overdue.length, 'поручение', 'поручения', 'поручений')}`
    )
  }
  if (digest.soon.length > 0) {
    // «в ближайшие 1 день» по-русски не говорят, поэтому у суток свой оборот.
    const window =
      daysAhead === 1
        ? 'сегодня и завтра'
        : `в ближайшие ${withCount(daysAhead, 'день', 'дня', 'дней')}`
    parts.push(
      `${window} истекает срок у ${withCount(
        digest.soon.length,
        'поручения',
        'поручений',
        'поручений'
      )}`
    )
  }
  if (parts.length === 0) return null

  const body = parts.join(', ')
  return {
    title: 'Сроки поручений',
    body: `${body.charAt(0).toUpperCase()}${body.slice(1)}. Нажмите, чтобы открыть «Поручения».`
  }
}

/**
 * Пора ли показывать напоминание.
 */
export function shouldNotify(input: {
  settings: ReminderSettings
  digest: ReminderDigest
  /** Сегодняшний день, YYYY-MM-DD. */
  day: string
  /** Текущее время, ЧЧ:ММ. */
  time: string
  /** День последнего показа, YYYY-MM-DD. */
  lastShownDate: string | null
}): boolean {
  if (!input.settings.enabled) return false
  if (input.digest.overdue.length === 0 && input.digest.soon.length === 0) return false
  // Раньше назначенного времени не беспокоим: машину могли включить в шесть утра.
  if (input.time < input.settings.time) return false
  if (input.settings.onceADay && input.lastShownDate === input.day) return false
  return true
}

/** Куда ведёт нажатие на уведомление: сначала просрочка, если она есть. */
export function reminderRoute(digest: ReminderDigest): string {
  return digest.overdue.length > 0 ? '/tasks?overdue=1' : '/tasks?week=1'
}
