import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { WipeResult, WipeScope } from '../../shared/types'
import { ctx } from '../db/context'
import { reindexAll } from '../db/repositories/search'
import { createBackup } from './backup'
import { logInfo } from './log'

/**
 * Удаление данных. Нужно, чтобы после знакомства с демонстрационной базой
 * начать работу с чистого листа.
 *
 * Перед удалением всегда делается резервная копия: удаление необратимо,
 * а ошибиться кнопкой можно всегда. Путь к копии возвращается наружу
 * и показывается пользователю.
 *
 * Реквизиты организации, тема и настройки документа не трогаются ни в одном
 * режиме: это не данные, а настройка рабочего места.
 */

/** Таблицы в порядке, обратном зависимостям. */
const PROTOCOL_TABLES = [
  'highlights',
  'attachments',
  'task_tags',
  'tasks',
  'agenda_items',
  'protocol_participants',
  'protocol_tags',
  'activity_log',
  'protocols'
]

const DICTIONARY_TABLES = [
  'template_participants',
  'templates',
  'tag_rules',
  'tags',
  'people',
  'positions',
  'meeting_types'
]

function count(table: string): number {
  const row = ctx().db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
  return row.count
}

/** Файлы вложений, на которые больше никто не ссылается. */
function dropOrphanAttachments(): void {
  const context = ctx()
  const dir = join(context.dataDir, 'attachments')
  const kept = new Set(
    (
      context.db.prepare('SELECT stored_name FROM attachments').all() as {
        stored_name: string
      }[]
    ).map((row) => row.stored_name)
  )

  let entries: string[] = []
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    if (kept.has(name)) continue
    rmSync(join(dir, name), { force: true })
  }
}

export async function wipeData(scope: WipeScope): Promise<WipeResult> {
  const context = ctx()
  const backup = await createBackup(context.dataDir)

  const removed = {
    protocols: count('protocols'),
    tasks: count('tasks'),
    people: scope === 'all' ? count('people') : 0,
    tags: scope === 'all' ? count('tags') : 0
  }

  const tables = scope === 'all' ? [...PROTOCOL_TABLES, ...DICTIONARY_TABLES] : PROTOCOL_TABLES

  context.db.transaction(() => {
    for (const table of tables) {
      context.db.prepare(`DELETE FROM ${table}`).run()
    }
  })()

  dropOrphanAttachments()
  reindexAll()
  // Файл базы после большого удаления остаётся прежнего размера, пока его
  // не сжать. VACUUM нельзя внутри транзакции, поэтому он идёт отдельно.
  context.db.exec('VACUUM')

  logInfo(
    `Удаление данных (${scope}): протоколов ${removed.protocols}, поручений ${removed.tasks}. ` +
      `Копия перед удалением: ${backup.path}`
  )

  return { backupPath: backup.path, removed }
}
