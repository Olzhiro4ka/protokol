import { ctx } from '../db/context'

/**
 * Признак штатного завершения работы. Флаг ставится при закрытии окна и
 * снимается при запуске: если на старте он оказался снятым, прошлый запуск
 * оборвался – процесс упал, машину выключили, приложение сняли задачей.
 *
 * Флаг лежит в таблице settings базы, а не в settings.json: он должен
 * меняться в одной транзакции с данными и переживать копирование папки.
 */

const KEY = 'clean_exit'

let crashed = false

function read(): string | null {
  const row = ctx().db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as
    { value: string } | undefined
  return row?.value ?? null
}

function write(value: string): void {
  ctx()
    .db.prepare(
      `INSERT INTO settings (key, value) VALUES (@key, @value)
       ON CONFLICT (key) DO UPDATE SET value = @value`
    )
    .run({ key: KEY, value })
}

/**
 * Отмечает начало работы и возвращает true, если прошлый запуск завершился
 * аварийно. Первый запуск на пустой базе аварийным не считается: флага там
 * нет не потому, что что-то случилось, а потому, что работать ещё не начинали.
 */
export function beginRun(): boolean {
  const previous = read()
  crashed = previous === '0'
  write('0')
  return crashed
}

/** Штатное завершение. Вызывается при закрытии приложения. */
export function endRun(): void {
  write('1')
}

export function crashedLastRun(): boolean {
  return crashed
}
