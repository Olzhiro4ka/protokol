import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSettings } from '../../shared/types'
import { DEFAULT_NUMBERING } from './numbering'

/**
 * Пользовательские настройки лежат в data/settings.json обычным текстом:
 * их видно, их можно скопировать вместе с папкой и поправить руками.
 * Таблица settings в базе для другого – для внутренних счётчиков.
 */

export const SETTINGS_FILE = 'settings.json'

export const DEFAULT_SETTINGS: AppSettings = {
  organization: { fullName: '', shortName: '', city: '' },
  theme: 'system',
  document: {
    font: 'Times New Roman',
    size: 14,
    // Поля по ГОСТ Р 7.0.97-2016, в миллиметрах.
    margins: { left: 20, right: 10, top: 20, bottom: 20 }
  },
  numbering: DEFAULT_NUMBERING,
  exportDir: '',
  reminders: {
    enabled: true,
    daysAhead: 3,
    // Начало рабочего дня: раньше напоминание не появится.
    time: '09:30',
    onceADay: true
  },
  ui: { scale: 100, density: 'normal', highContrast: false }
}

function merge(stored: unknown): AppSettings {
  if (!stored || typeof stored !== 'object') return { ...DEFAULT_SETTINGS }
  const value = stored as Partial<AppSettings>
  return {
    organization: { ...DEFAULT_SETTINGS.organization, ...(value.organization ?? {}) },
    theme: value.theme ?? DEFAULT_SETTINGS.theme,
    document: {
      ...DEFAULT_SETTINGS.document,
      ...(value.document ?? {}),
      margins: { ...DEFAULT_SETTINGS.document.margins, ...(value.document?.margins ?? {}) }
    },
    numbering: value.numbering ?? DEFAULT_SETTINGS.numbering,
    exportDir: value.exportDir ?? DEFAULT_SETTINGS.exportDir,
    // Файл настроек старше напоминаний – в нём этого раздела нет вовсе.
    reminders: { ...DEFAULT_SETTINGS.reminders, ...(value.reminders ?? {}) },
    ui: { ...DEFAULT_SETTINGS.ui, ...(value.ui ?? {}) }
  }
}

export function readSettings(dataDir: string): AppSettings {
  const path = join(dataDir, SETTINGS_FILE)
  if (!existsSync(path)) return { ...DEFAULT_SETTINGS }
  try {
    return merge(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    // Испорченный файл не должен мешать запуску: берём значения по умолчанию.
    return { ...DEFAULT_SETTINGS }
  }
}

export function writeSettings(dataDir: string, settings: AppSettings): void {
  writeFileSync(join(dataDir, SETTINGS_FILE), JSON.stringify(settings, null, 2), 'utf8')
}

/** Реквизиты не заполнены – приложение показывает пустое состояние первого запуска. */
export function needsSetup(settings: AppSettings): boolean {
  return settings.organization.fullName.trim() === ''
}
