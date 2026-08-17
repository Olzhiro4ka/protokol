import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { today } from '../../shared/dates'
import { ctx } from '../db/context'
import { reindexAll } from '../db/repositories/search'
import { recomputeAll } from '../db/repositories/tags'
import { logInfo } from './log'

/**
 * Выгрузка и загрузка данных в JSON. Нужна для переноса между машинами и для
 * того, чтобы данные можно было прочитать без приложения вообще.
 *
 * Порядок таблиц – порядок внешних ключей: сначала справочники, потом
 * протоколы, потом всё, что на них ссылается. Поисковый индекс не выгружается,
 * он собирается заново после загрузки.
 */

const TABLES = [
  'organizations',
  'positions',
  'people',
  'meeting_types',
  'templates',
  'template_participants',
  'protocols',
  'protocol_participants',
  'agenda_items',
  'tasks',
  'tags',
  'tag_rules',
  'protocol_tags',
  'task_tags',
  'highlights',
  'attachments',
  'activity_log'
] as const

type Row = Record<string, unknown>

export interface DataDump {
  format: 'protokol-json'
  version: 1
  createdAt: string
  tables: Record<string, Row[]>
}

export function exportJson(targetDir: string): { path: string; size: number } {
  const db = ctx().db
  const tables: Record<string, Row[]> = {}
  for (const table of TABLES) {
    tables[table] = db.prepare(`SELECT * FROM ${table}`).all() as Row[]
  }

  const dump: DataDump = {
    format: 'protokol-json',
    version: 1,
    createdAt: new Date().toISOString(),
    tables
  }

  const path = join(targetDir, `protokol-data-${today()}.json`)
  const text = JSON.stringify(dump, null, 2)
  writeFileSync(path, text, 'utf8')
  logInfo(`Данные выгружены в ${path}`)
  return { path, size: Buffer.byteLength(text, 'utf8') }
}

/**
 * Загрузка дополняет базу: записи с теми же идентификаторами заменяются,
 * остальные добавляются. Идентификаторы – UUID, поэтому столкновение разных
 * записей исключено.
 */
export function importJson(path: string): { tables: number; rows: number } {
  const raw = readFileSync(path, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Файл не является JSON, загрузить его нельзя')
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as DataDump).format !== 'protokol-json'
  ) {
    throw new Error('Это не файл данных «Протокола»: в нём нет отметки protokol-json')
  }

  const dump = parsed as DataDump
  const db = ctx().db
  let rows = 0
  let tables = 0

  db.transaction(() => {
    for (const table of TABLES) {
      const list = dump.tables[table]
      if (!Array.isArray(list) || list.length === 0) continue
      tables += 1
      for (const row of list) {
        const columns = Object.keys(row)
        const names = columns.map((column) => `"${column}"`).join(', ')
        const values = columns.map((column) => `@${column}`).join(', ')
        db.prepare(`INSERT OR REPLACE INTO ${table} (${names}) VALUES (${values})`).run(row)
        rows += 1
      }
    }
  })()

  reindexAll()
  recomputeAll()
  logInfo(`Загружено из ${path}: таблиц ${tables}, записей ${rows}`)
  return { tables, rows }
}
