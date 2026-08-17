import { Notification, shell, type BrowserWindow } from 'electron'
import type { ReminderStatus } from '../../shared/types'
import { today } from '../../shared/dates'
import { reminderRoute, reminderText, selectReminders, shouldNotify } from '../../shared/reminders'
import { ctx } from '../db/context'
import { listTasks } from '../db/repositories/tasks'
import { logError, logInfo } from './log'

/**
 * Напоминания о сроках поручений. Всё местное: ни почты, ни календаря, ни
 * сети – системное уведомление и полоса на экране «Сегодня».
 *
 * Проверка идёт при запуске и раз в час. Час взят потому, что напоминание
 * привязано ко времени показа: раньше него оно не появится, а гоняться за
 * минутой незачем – срок поручения это день, а не момент.
 */

const LAST_SHOWN_KEY = 'reminders_last_shown'
const HOUR = 60 * 60 * 1000

/**
 * День последнего показа лежит в таблице settings базы, а не в settings.json:
 * это не настройка, а след работы, и он должен переезжать вместе с данными.
 */
function readLastShown(): string | null {
  const row = ctx().db.prepare('SELECT value FROM settings WHERE key = ?').get(LAST_SHOWN_KEY) as
    { value: string } | undefined
  return row?.value ?? null
}

function writeLastShown(day: string): void {
  ctx()
    .db.prepare(
      `INSERT INTO settings (key, value) VALUES (@key, @value)
       ON CONFLICT (key) DO UPDATE SET value = @value`
    )
    .run({ key: LAST_SHOWN_KEY, value: day })
}

/* ── Работа по часам ─────────────────────────────────────────────────────── */

let timer: NodeJS.Timeout | null = null
let target: BrowserWindow | null = null

function currentTime(now: Date = new Date()): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/** Одна проверка: посчитать, решить, показать. */
export function checkReminders(): void {
  const settings = ctx().settings.reminders
  if (!settings.enabled) return

  const day = today()
  const digest = selectReminders(listTasks({}, day), { now: day, daysAhead: settings.daysAhead })
  if (!shouldNotify({ settings, digest, day, time: currentTime(), lastShownDate: readLastShown() }))
    return

  const text = reminderText(digest, settings.daysAhead)
  if (!text) return

  if (!Notification.isSupported()) {
    logInfo('Напоминание не показано: система не показывает уведомления')
    return
  }

  const route = reminderRoute(digest)
  const notification = new Notification({ title: text.title, body: text.body })
  notification.on('click', () => {
    const window = target
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.focus()
    window.webContents.send('app:navigate', { route })
  })
  notification.show()
  writeLastShown(day)
}

/**
 * Перечитать настройки и перестроить расписание. Выключенные напоминания
 * снимают и таймер тоже: выключено – значит приложение о сроках больше не
 * думает, а не считает их молча себе в журнал.
 */
export function applyReminderSettings(runNow: boolean): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  if (!ctx().settings.reminders.enabled) return

  if (runNow) safeCheck()
  timer = setInterval(safeCheck, HOUR)
}

function safeCheck(): void {
  try {
    checkReminders()
  } catch (error) {
    logError('reminders:check', error)
  }
}

/** Окно, которое надо поднять по нажатию на уведомление. */
export function startReminders(window: BrowserWindow): void {
  target = window
  window.on('closed', stopReminders)
  applyReminderSettings(true)
}

export function stopReminders(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  target = null
}

/* ── Для экрана настроек ─────────────────────────────────────────────────── */

/**
 * Разрешение на уведомления даёт система, и спросить её об этом Electron не
 * умеет. Поэтому в настройках честно сказано, где это включается, и туда
 * ведёт кнопка.
 */
const SYSTEM_SETTINGS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.preference.notifications',
  win32: 'ms-settings:notifications'
}

export function reminderStatus(): ReminderStatus {
  return {
    supported: Notification.isSupported(),
    platform: process.platform,
    systemSettingsAvailable: Boolean(SYSTEM_SETTINGS[process.platform]),
    lastShownDate: readLastShown()
  }
}

/**
 * Открывает раздел уведомлений в системных настройках. Это не выход в сеть:
 * схема местная, её обрабатывает сама система.
 */
export async function openSystemNotificationSettings(): Promise<boolean> {
  const url = SYSTEM_SETTINGS[process.platform]
  if (!url) return false
  await shell.openExternal(url)
  return true
}
