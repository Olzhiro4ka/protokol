import { describe, expect, it } from 'vitest'
import type { ReminderSettings, TaskStatus } from '@shared/types'
import {
  reminderRoute,
  reminderText,
  selectReminders,
  shouldNotify,
  type RemindableTask
} from '@shared/reminders'

/**
 * Напоминание должно приходить ровно тогда, когда есть о чём напоминать, и
 * ровно один раз в день. Проверяется отбор поручений по датам и правило
 * показа: остальное – системное уведомление, его показывает Electron.
 */

const TODAY = '2026-08-12'

function task(dueDate: string | null, status: TaskStatus = 'new'): RemindableTask {
  return { dueDate, status }
}

function settings(overrides: Partial<ReminderSettings> = {}): ReminderSettings {
  return { enabled: true, daysAhead: 3, time: '09:30', onceADay: true, ...overrides }
}

describe('отбор поручений для напоминания', () => {
  it('просроченным считает срок раньше сегодня', () => {
    const digest = selectReminders([task('2026-08-11'), task(TODAY)], {
      now: TODAY,
      daysAhead: 3
    })
    expect(digest.overdue).toHaveLength(1)
    expect(digest.overdue[0]?.dueDate).toBe('2026-08-11')
  })

  it('сегодняшний срок относит к ближайшим, а не к просроченным', () => {
    const digest = selectReminders([task(TODAY)], { now: TODAY, daysAhead: 3 })
    expect(digest.overdue).toHaveLength(0)
    expect(digest.soon).toHaveLength(1)
  })

  it('берёт срок в границах окна и не берёт за его краем', () => {
    const digest = selectReminders([task('2026-08-15'), task('2026-08-16')], {
      now: TODAY,
      daysAhead: 3
    })
    expect(digest.soon.map((item) => item.dueDate)).toEqual(['2026-08-15'])
  })

  it('окно шире – в него попадает больше', () => {
    const tasks = [task('2026-08-15'), task('2026-08-16')]
    expect(selectReminders(tasks, { now: TODAY, daysAhead: 7 }).soon).toHaveLength(2)
    expect(selectReminders(tasks, { now: TODAY, daysAhead: 1 }).soon).toHaveLength(0)
  })

  it('выполненные и отменённые не напоминают о себе даже просроченные', () => {
    const digest = selectReminders(
      [
        task('2026-08-01', 'done'),
        task('2026-08-01', 'cancelled'),
        task('2026-08-01', 'in_progress')
      ],
      { now: TODAY, daysAhead: 3 }
    )
    expect(digest.overdue).toHaveLength(1)
    expect(digest.overdue[0]?.status).toBe('in_progress')
  })

  it('поручение без срока не попадает никуда', () => {
    const digest = selectReminders([task(null)], { now: TODAY, daysAhead: 3 })
    expect(digest.overdue).toHaveLength(0)
    expect(digest.soon).toHaveLength(0)
  })
})

describe('правило показа', () => {
  const digest = { overdue: [task('2026-08-01')], soon: [] }

  it('показывает, когда время пришло и день ещё не занят', () => {
    expect(
      shouldNotify({ settings: settings(), digest, day: TODAY, time: '10:00', lastShownDate: null })
    ).toBe(true)
  })

  it('молчит до назначенного времени', () => {
    expect(
      shouldNotify({ settings: settings(), digest, day: TODAY, time: '06:15', lastShownDate: null })
    ).toBe(false)
  })

  it('молчит, когда напоминания выключены', () => {
    expect(
      shouldNotify({
        settings: settings({ enabled: false }),
        digest,
        day: TODAY,
        time: '10:00',
        lastShownDate: null
      })
    ).toBe(false)
  })

  it('молчит, когда напоминать не о чем', () => {
    expect(
      shouldNotify({
        settings: settings(),
        digest: { overdue: [], soon: [] },
        day: TODAY,
        time: '10:00',
        lastShownDate: null
      })
    ).toBe(false)
  })

  it('не повторяется в тот же день', () => {
    expect(
      shouldNotify({
        settings: settings(),
        digest,
        day: TODAY,
        time: '18:00',
        lastShownDate: TODAY
      })
    ).toBe(false)
    expect(
      shouldNotify({
        settings: settings(),
        digest,
        day: TODAY,
        time: '18:00',
        lastShownDate: '2026-08-11'
      })
    ).toBe(true)
  })

  it('без запрета повторов показывает и второй раз за день', () => {
    expect(
      shouldNotify({
        settings: settings({ onceADay: false }),
        digest,
        day: TODAY,
        time: '18:00',
        lastShownDate: TODAY
      })
    ).toBe(true)
  })
})

describe('текст и переход', () => {
  it('называет числа по-русски', () => {
    const text = reminderText(
      { overdue: [task('2026-08-01')], soon: [task(TODAY), task(TODAY)] },
      3
    )
    expect(text?.title).toBe('Сроки поручений')
    expect(text?.body).toContain('Просрочено 1 поручение')
    expect(text?.body).toContain('в ближайшие 3 дня истекает срок у 2 поручений')
  })

  it('без просрочки говорит только о ближайших сроках, и о сутках – по-русски', () => {
    const text = reminderText({ overdue: [], soon: [task(TODAY)] }, 1)
    expect(text?.body.startsWith('Сегодня и завтра истекает срок у 1 поручения')).toBe(true)
  })

  it('пустая сводка текста не даёт', () => {
    expect(reminderText({ overdue: [], soon: [] }, 3)).toBeNull()
  })

  it('ведёт на просроченные, если они есть, иначе на сроки недели', () => {
    expect(reminderRoute({ overdue: [task('2026-08-01')], soon: [] })).toBe('/tasks?overdue=1')
    expect(reminderRoute({ overdue: [], soon: [task(TODAY)] })).toBe('/tasks?week=1')
  })
})
