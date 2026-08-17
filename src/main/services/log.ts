import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { nowStamp } from '../../shared/dates'

/**
 * Технические подробности пишутся в data/app.log. Пользователю показывается
 * понятная фраза, а разработчику остаётся след с полным текстом ошибки.
 */

let logFile: string | null = null

export function initLog(dataDir: string): void {
  logFile = join(dataDir, 'app.log')
}

export function logError(where: string, error: unknown): void {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
  write(`ОШИБКА ${where}: ${message}`)
}

export function logInfo(message: string): void {
  write(message)
}

function write(line: string): void {
  const entry = `${nowStamp()} ${line}\n`
  if (!logFile) {
    console.error(entry.trimEnd())
    return
  }
  try {
    appendFileSync(logFile, entry, 'utf8')
  } catch {
    // Если журнал недоступен, приложение всё равно должно работать.
    console.error(entry.trimEnd())
  }
}
