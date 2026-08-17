import { ipcMain } from 'electron'
import { CHANNELS } from '../../shared/channels'
import type { IpcResult } from '../../shared/types'
import { logError } from '../services/log'
import { HANDLERS } from './handlers'

/**
 * Единственная точка входа из renderer. Каждый обработчик обязан вернуть
 * IpcResult: исключение через границу процесса не летит никогда.
 */
/**
 * Пользователю – что случилось и что делать, в app.log – полный текст.
 * Сообщения SQLite вида «UNIQUE constraint failed: index ...» на экране
 * не показываются: по ним ничего не понятно.
 */
function describe(error: unknown): { error: string; hint: string } {
  const message = error instanceof Error ? error.message : String(error)

  if (message.includes('idx_protocols_number_year')) {
    return {
      error: 'Протокол с таким номером в этом году уже есть',
      hint: 'Измените номер в шапке протокола или нажмите «Подставить следующий».'
    }
  }
  if (message.includes('UNIQUE constraint failed')) {
    return {
      error: 'Такая запись уже есть',
      hint: 'Измените название или номер и повторите.'
    }
  }
  if (message.includes('FOREIGN KEY constraint failed')) {
    return {
      error: 'Запись связана с другими и так не удаляется',
      hint: 'Сначала уберите ссылки на неё или удалите связанные записи.'
    }
  }
  if (message.includes('SQLITE_READONLY') || message.includes('attempt to write a readonly')) {
    return {
      error: 'Папка данных недоступна на запись',
      hint: 'Проверьте права на папку или перенесите данные в другую папку в настройках.'
    }
  }
  if (message.includes('ENOSPC')) {
    return { error: 'На диске не осталось места', hint: 'Освободите место и повторите.' }
  }

  return { error: message, hint: 'Подробности записаны в файл app.log в папке данных.' }
}

export function registerIpc(): void {
  for (const channel of CHANNELS) {
    const handler = HANDLERS[channel]
    if (!handler) {
      throw new Error(`Канал ${channel} объявлен, но обработчик не зарегистрирован`)
    }

    ipcMain.handle(channel, async (_event, payload: unknown): Promise<IpcResult<unknown>> => {
      try {
        return { ok: true, data: await handler(payload) }
      } catch (error) {
        logError(channel, error)
        return { ok: false, ...describe(error) }
      }
    })
  }
}
