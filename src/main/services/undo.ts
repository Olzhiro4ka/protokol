import type { UndoEntry, UndoKind, UndoResult } from '../../shared/types'
import { nowStamp } from '../../shared/dates'
import { ctx, uuid } from '../db/context'
import { logActivity } from '../db/repositories/activity'
import { recomputeProtocol } from '../db/repositories/tags'
import { reindexProtocol, reindexTasksOfProtocol } from '../db/repositories/search'

/**
 * Журнал отмены. Перед обратимой операцией сюда кладётся всё, что она
 * удаляет или переписывает, вместе со связями. Отмена – это применение
 * записи обратно, а не мягкое удаление: таблицы остаются чистыми, и ни один
 * запрос в приложении не должен помнить про «удалённые, но не совсем» строки.
 *
 * Что не откатывается: подписание протокола и возврат в черновик. Это
 * события, у них своё место – история изменений.
 */

/** Сколько записей храним и как долго. Больше и не нужно: отмена – ближняя. */
const KEEP_ENTRIES = 20
const KEEP_DAYS = 7

/** Значение столбца SQLite. Ничего сложнее в наших таблицах не лежит. */
type SqlValue = string | number | null

type Row = Record<string, SqlValue>

/**
 * Шаг восстановления. insert возвращает удалённые строки, update возвращает
 * прежние значения столбцов у строк, которые остались на месте: так
 * откатывается объединение людей, где строки не удалялись, а переписывались.
 */
export type UndoStep =
  { op: 'insert'; table: string; rows: Row[] } | { op: 'update'; table: string; rows: Row[] }

/* ── Чтение строк для снимка ─────────────────────────────────────────────── */

export function rowsOf(table: string, where: string, params: SqlValue[] = []): Row[] {
  return ctx()
    .db.prepare(`SELECT * FROM ${table} ${where}`)
    .all(...params) as Row[]
}

/** Строки таблицы по списку значений одного столбца. Пустой список – пусто. */
function rowsIn(table: string, column: string, values: string[]): Row[] {
  if (values.length === 0) return []
  const holes = values.map(() => '?').join(', ')
  return rowsOf(table, `WHERE ${column} IN (${holes})`, values)
}

function idsOf(rows: Row[]): string[] {
  return rows.map((row) => String(row['id']))
}

/* ── Снимки по видам ─────────────────────────────────────────────────────── */

/**
 * Протокол целиком. Порядок шагов – порядок вставки: сначала то, на что
 * ссылаются, потом ссылающиеся, иначе не пустит внешний ключ.
 */
export function snapshotProtocol(protocolId: string): UndoStep[] {
  const tasks = rowsOf('tasks', 'WHERE protocol_id = ?', [protocolId])
  return [
    { op: 'insert', table: 'protocols', rows: rowsOf('protocols', 'WHERE id = ?', [protocolId]) },
    {
      op: 'insert',
      table: 'protocol_participants',
      rows: rowsOf('protocol_participants', 'WHERE protocol_id = ?', [protocolId])
    },
    {
      op: 'insert',
      table: 'agenda_items',
      rows: rowsOf('agenda_items', 'WHERE protocol_id = ?', [protocolId])
    },
    { op: 'insert', table: 'tasks', rows: tasks },
    { op: 'insert', table: 'task_tags', rows: rowsIn('task_tags', 'task_id', idsOf(tasks)) },
    {
      op: 'insert',
      table: 'protocol_tags',
      rows: rowsOf('protocol_tags', 'WHERE protocol_id = ?', [protocolId])
    },
    {
      op: 'insert',
      table: 'highlights',
      rows: rowsOf('highlights', 'WHERE protocol_id = ?', [protocolId])
    },
    {
      op: 'insert',
      table: 'attachments',
      rows: rowsOf('attachments', 'WHERE protocol_id = ?', [protocolId])
    },
    {
      op: 'insert',
      table: 'activity_log',
      rows: rowsOf('activity_log', 'WHERE protocol_id = ?', [protocolId])
    }
  ]
}

/** Вопрос повестки вместе с его поручениями и выделениями маркером. */
export function snapshotAgendaItems(itemIds: string[]): UndoStep[] {
  const tasks = rowsIn('tasks', 'agenda_item_id', itemIds)
  return [
    { op: 'insert', table: 'agenda_items', rows: rowsIn('agenda_items', 'id', itemIds) },
    { op: 'insert', table: 'tasks', rows: tasks },
    { op: 'insert', table: 'task_tags', rows: rowsIn('task_tags', 'task_id', idsOf(tasks)) },
    { op: 'insert', table: 'highlights', rows: rowsIn('highlights', 'agenda_item_id', itemIds) }
  ]
}

export function snapshotParticipants(participantIds: string[]): UndoStep[] {
  return [
    {
      op: 'insert',
      table: 'protocol_participants',
      rows: rowsIn('protocol_participants', 'id', participantIds)
    }
  ]
}

export function snapshotTask(taskId: string): UndoStep[] {
  return [
    { op: 'insert', table: 'tasks', rows: rowsOf('tasks', 'WHERE id = ?', [taskId]) },
    { op: 'insert', table: 'task_tags', rows: rowsOf('task_tags', 'WHERE task_id = ?', [taskId]) }
  ]
}

export function snapshotTag(tagId: string): UndoStep[] {
  return [
    { op: 'insert', table: 'tags', rows: rowsOf('tags', 'WHERE id = ?', [tagId]) },
    { op: 'insert', table: 'tag_rules', rows: rowsOf('tag_rules', 'WHERE tag_id = ?', [tagId]) },
    {
      op: 'insert',
      table: 'protocol_tags',
      rows: rowsOf('protocol_tags', 'WHERE tag_id = ?', [tagId])
    },
    { op: 'insert', table: 'task_tags', rows: rowsOf('task_tags', 'WHERE tag_id = ?', [tagId]) }
  ]
}

/**
 * Объединение людей – единственная обратимая операция, которая не удаляет,
 * а переписывает чужие строки. Поэтому запоминаются прежние значения ровно
 * тех столбцов, которые объединение меняет: правки текста вопроса, сделанные
 * после объединения, отмена не тронет.
 */
export function snapshotMerge(mergeId: string): UndoStep[] {
  const only = (rows: Row[], columns: string[]): Row[] =>
    rows.map((row) => {
      const picked: Row = { id: row['id'] ?? null }
      for (const column of columns) picked[column] = row[column] ?? null
      return picked
    })

  const participants = rowsOf('protocol_participants', 'WHERE person_id = ?', [mergeId])
  const speakerItems = rowsOf('agenda_items', 'WHERE speaker_id = ?', [mergeId])
  const listItems = rowsOf('agenda_items', 'WHERE speakers LIKE ? OR spoke_people LIKE ?', [
    `%"personId":"${mergeId}"%`,
    `%"personId":"${mergeId}"%`
  ])
  const items = [...speakerItems, ...listItems].filter(
    (row, index, all) => all.findIndex((other) => other['id'] === row['id']) === index
  )
  const tasks = rowsOf('tasks', 'WHERE assignee_id = ?', [mergeId])
  const templateRows = rowsOf('template_participants', 'WHERE person_id = ?', [mergeId])

  return [
    { op: 'insert', table: 'people', rows: rowsOf('people', 'WHERE id = ?', [mergeId]) },
    // Строки состава шаблона объединение либо переписывает, либо удаляет как
    // дубль. Вернуть их можно одинаково: вставкой прежней строки целиком.
    { op: 'insert', table: 'template_participants', rows: templateRows },
    { op: 'update', table: 'protocol_participants', rows: only(participants, ['person_id']) },
    {
      op: 'update',
      table: 'agenda_items',
      rows: only(items, ['speaker_id', 'speakers', 'spoke_people'])
    },
    { op: 'update', table: 'tasks', rows: only(tasks, ['assignee_id']) }
  ]
}

/* ── Запись и применение ─────────────────────────────────────────────────── */

export function push(kind: UndoKind, title: string, steps: UndoStep[]): string {
  const id = uuid()
  ctx()
    .db.prepare(
      `INSERT INTO undo_stack (id, kind, title, payload, created_at)
       VALUES (@id, @kind, @title, @payload, @createdAt)`
    )
    .run({ id, kind, title, payload: JSON.stringify(steps), createdAt: nowStamp() })
  trim()
  return id
}

/**
 * Последняя запись журнала. Именно её предлагает вернуть тост.
 *
 * Порядок – по времени, а при совпадении по порядку вставки: два удаления
 * подряд укладываются в одну миллисекунду, и без второго условия «последней»
 * оказывалась бы случайная из них.
 */
export function lastEntry(): UndoEntry | null {
  const row = ctx()
    .db.prepare(
      `SELECT id, kind, title, created_at FROM undo_stack
       ORDER BY created_at DESC, rowid DESC LIMIT 1`
    )
    .get() as { id: string; kind: UndoKind; title: string; created_at: string } | undefined
  if (!row) return null
  return { id: row.id, kind: row.kind, title: row.title, createdAt: row.created_at }
}

export function dropEntry(id: string): boolean {
  return ctx().db.prepare('DELETE FROM undo_stack WHERE id = ?').run(id).changes > 0
}

/** Лишние записи журнала: старше недели или дальше двадцатой по счёту. */
export function trim(): void {
  const db = ctx().db
  const edge = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString()
  db.prepare('DELETE FROM undo_stack WHERE created_at < ?').run(edge)
  db.prepare(
    `DELETE FROM undo_stack
     WHERE id NOT IN (
       SELECT id FROM undo_stack ORDER BY created_at DESC, rowid DESC LIMIT ?
     )`
  ).run(KEEP_ENTRIES)
}

/**
 * Возврат. Если исходный идентификатор успели занять, запись возвращается под
 * новым, а все ссылки внутри этого же снимка переписываются на него: иначе
 * поручения вернулись бы в никуда.
 */
export function apply(id: string): UndoResult {
  const db = ctx().db
  const row = db.prepare('SELECT kind, title, payload FROM undo_stack WHERE id = ?').get(id) as
    { kind: UndoKind; title: string; payload: string } | undefined
  if (!row) {
    throw new Error('Отменять уже нечего: запись журнала не найдена')
  }

  const steps = JSON.parse(row.payload) as UndoStep[]
  let renamed = false

  db.transaction(() => {
    // Занятым может оказаться идентификатор только у главной записи снимка:
    // у протокола, метки, поручения. Дочерние строки уходили вместе с ней.
    const headTable = steps[0]?.table
    for (const step of steps) {
      if (step.op !== 'insert' || step.table !== headTable) continue
      for (const row of step.rows) {
        const oldId = String(row['id'])
        if (!db.prepare(`SELECT 1 FROM ${step.table} WHERE id = ?`).get(oldId)) continue
        remap(steps, oldId, uuid())
        renamed = true
      }
    }

    for (const step of steps) {
      if (step.op === 'insert') insertRows(step.table, step.rows)
      else updateRows(step.table, step.rows)
    }

    restoreAgendaOrder(steps)
    db.prepare('DELETE FROM undo_stack WHERE id = ?').run(id)
  })()

  refresh(steps)
  logActivity({
    entity: 'undo',
    entityId: id,
    protocolId: firstProtocolId(steps),
    action: 'Действие отменено',
    details: row.title
  })

  return { kind: row.kind, title: row.title, renamed }
}

function insertRows(table: string, rows: Row[]): void {
  const db = ctx().db
  for (const row of rows) {
    const columns = Object.keys(row)
    if (columns.length === 0) continue
    const names = columns.join(', ')
    const holes = columns.map((column) => `@${column}`).join(', ')
    // OR IGNORE: часть строк могла уцелеть – например, метка осталась, а
    // связь с протоколом пропала. Возвращаем недостающее, не ломаясь на целом.
    db.prepare(`INSERT OR IGNORE INTO ${table} (${names}) VALUES (${holes})`).run(row)
  }
}

function updateRows(table: string, rows: Row[]): void {
  const db = ctx().db
  for (const row of rows) {
    const columns = Object.keys(row).filter((column) => column !== 'id')
    if (columns.length === 0) continue
    const set = columns.map((column) => `${column} = @${column}`).join(', ')
    db.prepare(`UPDATE ${table} SET ${set} WHERE id = @id`).run(row)
  }
}

/**
 * Замена идентификатора во всём снимке. Ссылки лежат и отдельными столбцами,
 * и внутри JSON со списками докладчиков, поэтому строковые значения
 * заменяются и целиком, и по вхождению.
 */
function remap(steps: UndoStep[], oldId: string, newId: string): void {
  for (const step of steps) {
    for (const row of step.rows) {
      for (const [column, value] of Object.entries(row)) {
        if (typeof value !== 'string') continue
        if (value === oldId) row[column] = newId
        else if (value.includes(oldId)) row[column] = value.split(oldId).join(newId)
      }
    }
  }
}

/**
 * Возвращает вопросы на их прежние места в повестке.
 *
 * Пока вопроса не было, оставшиеся перенумеровались, и его номер занял
 * сосед. Просто вставить строку обратно мало: два вопроса с одним номером
 * встали бы в случайном порядке. Поэтому повестка пересобирается: вернувшийся
 * встаёт на свой номер, остальные сдвигаются за ним.
 *
 * Когда возвращается протокол целиком, трогать ничего не нужно – его повестка
 * вернулась в полном составе и со своей нумерацией.
 */
function restoreAgendaOrder(steps: UndoStep[]): void {
  const wholeProtocol = steps.some((step) => step.op === 'insert' && step.table === 'protocols')
  if (wholeProtocol) return

  const db = ctx().db
  const restored = steps
    .filter((step) => step.op === 'insert' && step.table === 'agenda_items')
    .flatMap((step) => step.rows)
  if (restored.length === 0) return

  const protocolIds = new Set(restored.map((row) => String(row['protocol_id'])))
  for (const protocolId of protocolIds) {
    const back = restored
      .filter((row) => String(row['protocol_id']) === protocolId)
      .map((row) => ({ id: String(row['id']), position: Number(row['position']) }))
      .sort((left, right) => left.position - right.position)

    const backIds = new Set(back.map((item) => item.id))
    const order = (
      db
        .prepare('SELECT id FROM agenda_items WHERE protocol_id = ? ORDER BY position, rowid')
        .all(protocolId) as { id: string }[]
    )
      .map((row) => row.id)
      .filter((itemId) => !backIds.has(itemId))

    for (const item of back) {
      const at = Math.min(Math.max(item.position - 1, 0), order.length)
      order.splice(at, 0, item.id)
    }

    const update = db.prepare('UPDATE agenda_items SET position = ? WHERE id = ?')
    order.forEach((itemId, index) => update.run(index + 1, itemId))
  }
}

/** Первый протокол, которого коснулся возврат: к нему привязана запись истории. */
function firstProtocolId(steps: UndoStep[]): string | null {
  for (const id of protocolIds(steps)) return id
  return null
}

function protocolIds(steps: UndoStep[]): Set<string> {
  const found = new Set<string>()
  for (const step of steps) {
    for (const row of step.rows) {
      if (step.table === 'protocols' && typeof row['id'] === 'string') found.add(row['id'])
      if (typeof row['protocol_id'] === 'string') found.add(row['protocol_id'])
    }
  }
  return found
}

/** После возврата данные снова должны находиться поиском и получать автометки. */
function refresh(steps: UndoStep[]): void {
  for (const protocolId of protocolIds(steps)) {
    if (!ctx().db.prepare('SELECT 1 FROM protocols WHERE id = ?').get(protocolId)) continue
    reindexProtocol(protocolId)
    reindexTasksOfProtocol(protocolId)
    recomputeProtocol(protocolId)
  }
}
