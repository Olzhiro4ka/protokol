import { randomUUID } from 'node:crypto'
import type { AppSettings } from '../../shared/types'
import { readSettings, writeSettings } from '../services/settings'
import { openDatabase, type Db } from './connection'

/**
 * Одно открытое соединение с базой на весь процесс и рядом – папка данных
 * и настройки. Renderer к этому доступа не имеет, только через IPC.
 */

export interface AppContext {
  db: Db
  dataDir: string
  settings: AppSettings
}

let current: AppContext | null = null

export function initContext(dataDir: string): AppContext {
  current?.db.close()
  current = { db: openDatabase(dataDir), dataDir, settings: readSettings(dataDir) }
  return current
}

export function ctx(): AppContext {
  if (!current) throw new Error('База ещё не открыта')
  return current
}

export function saveSettings(settings: AppSettings): void {
  const context = ctx()
  context.settings = settings
  writeSettings(context.dataDir, settings)
}

export function closeContext(): void {
  current?.db.close()
  current = null
}

/** Идентификаторы во всей базе – UUID v4. */
export function uuid(): string {
  return randomUUID()
}

/** SQLite не знает булевых значений. */
export function bool(value: unknown): boolean {
  return value === 1 || value === true
}

export function flag(value: boolean): number {
  return value ? 1 : 0
}
