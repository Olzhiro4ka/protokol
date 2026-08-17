import type {
  AppliedTag,
  LabelColor,
  Task,
  TaskFilter,
  TaskInput,
  TaskRow,
  TaskStatus
} from '../../../shared/types'
import { isOverdue, nowStamp, today } from '../../../shared/dates'
import { ctx, uuid } from '../context'
import { logActivity } from './activity'

/**
 * Поручения. Просрочка нигде не хранится: она вычисляется из срока и статуса
 * каждый раз, поэтому не может разойтись с действительностью.
 */

interface TaskDbRow {
  id: string
  protocol_id: string
  agenda_item_id: string | null
  item_number: string
  assignee_id: string | null
  assignee_snapshot: string
  text: string
  due_date: string | null
  status: TaskStatus
  result: string
  done_at: string | null
  source_task_id: string | null
}

function toTask(row: TaskDbRow): Task {
  return {
    id: row.id,
    protocolId: row.protocol_id,
    agendaItemId: row.agenda_item_id,
    itemNumber: row.item_number,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_snapshot,
    text: row.text,
    dueDate: row.due_date,
    status: row.status,
    result: row.result,
    doneAt: row.done_at,
    sourceTaskId: row.source_task_id
  }
}

const SELECT = `SELECT id, protocol_id, agenda_item_id, item_number, assignee_id,
                       assignee_snapshot, text, due_date, status, result, done_at, source_task_id
                FROM tasks`

export function listTasksOfProtocol(protocolId: string): Task[] {
  const rows = ctx()
    .db.prepare(`${SELECT} WHERE protocol_id = ? ORDER BY item_number, rowid`)
    .all(protocolId) as TaskDbRow[]
  return rows.map(toTask)
}

export function getTask(id: string): Task | null {
  const row = ctx().db.prepare(`${SELECT} WHERE id = ?`).get(id) as TaskDbRow | undefined
  return row ? toTask(row) : null
}

export function listTaskTags(taskId: string): AppliedTag[] {
  const rows = ctx()
    .db.prepare(
      `SELECT t.id, t.name, t.color FROM task_tags tt
       JOIN tags t ON t.id = tt.tag_id WHERE tt.task_id = ? ORDER BY t.name`
    )
    .all(taskId) as { id: string; name: string; color: number }[]
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color as LabelColor,
    auto: false
  }))
}

/* ── Список с фильтрами ──────────────────────────────────────────────────── */

export function listTasks(filter: TaskFilter = {}, now: string = today()): TaskRow[] {
  const clauses: string[] = []
  // Ключи параметров добавляются только вместе со своим условием:
  // better-sqlite3 не принимает лишние именованные значения.
  const params: Record<string, unknown> = {}

  if (filter.assigneeId) {
    clauses.push('t.assignee_id = @assigneeId')
    params.assigneeId = filter.assigneeId
  }
  if (filter.dueFrom) {
    clauses.push('t.due_date >= @dueFrom')
    params.dueFrom = filter.dueFrom
  }
  if (filter.dueTo) {
    clauses.push('t.due_date <= @dueTo')
    params.dueTo = filter.dueTo
  }
  if (filter.status && filter.status.length > 0) {
    const names = filter.status.map((_, index) => `@status${index}`)
    clauses.push(`t.status IN (${names.join(', ')})`)
    filter.status.forEach((value, index) => {
      params[`status${index}`] = value
    })
  }
  if (filter.tagId) {
    clauses.push(
      'EXISTS (SELECT 1 FROM task_tags tt WHERE tt.task_id = t.id AND tt.tag_id = @tagId)'
    )
    params.tagId = filter.tagId
  }
  if (filter.protocolId) {
    clauses.push('t.protocol_id = @protocolId')
    params.protocolId = filter.protocolId
  }
  if (filter.onlyOverdue) {
    clauses.push(
      "t.due_date IS NOT NULL AND t.due_date < @now AND t.status NOT IN ('done', 'cancelled')"
    )
    params.now = now
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = ctx()
    .db.prepare(
      `SELECT t.id, t.protocol_id, t.agenda_item_id, t.item_number, t.assignee_id,
              t.assignee_snapshot, t.text, t.due_date, t.status, t.result, t.done_at,
              t.source_task_id, p.number AS protocol_number, p.date AS protocol_date
       FROM tasks t
       JOIN protocols p ON p.id = t.protocol_id
       ${where}
       ORDER BY t.due_date IS NULL, t.due_date, p.date DESC`
    )
    .all(params) as (TaskDbRow & { protocol_number: string; protocol_date: string })[]

  return rows.map((row) => ({
    ...toTask(row),
    protocolNumber: row.protocol_number,
    protocolDate: row.protocol_date,
    tags: listTaskTags(row.id),
    overdue: isOverdue(row.due_date, row.status, now)
  }))
}

/** Ближайшие поручения для экрана «Сегодня»: сначала просроченные. */
export function listUpcoming(limit = 8, now: string = today()): TaskRow[] {
  return listTasks({ status: ['new', 'in_progress'] }, now).slice(0, limit)
}

export function countOverdue(now: string = today()): number {
  const row = ctx()
    .db.prepare(
      `SELECT COUNT(*) AS count FROM tasks
       WHERE due_date IS NOT NULL AND due_date < @now AND status NOT IN ('done', 'cancelled')`
    )
    .get({ now }) as { count: number }
  return row.count
}

export function countDueBetween(from: string, to: string): number {
  const row = ctx()
    .db.prepare(
      `SELECT COUNT(*) AS count FROM tasks
       WHERE due_date IS NOT NULL AND due_date BETWEEN @from AND @to
         AND status NOT IN ('done', 'cancelled')`
    )
    .get({ from, to }) as { count: number }
  return row.count
}

/* ── Запись ──────────────────────────────────────────────────────────────── */

export function createTask(input: TaskInput): Task {
  const db = ctx().db
  const id = uuid()
  const stamp = nowStamp()
  db.prepare(
    `INSERT INTO tasks (id, protocol_id, agenda_item_id, item_number, assignee_id,
                        assignee_snapshot, text, due_date, status, result, created_at, updated_at)
     VALUES (@id, @protocolId, @agendaItemId, @itemNumber, @assigneeId, @assigneeName,
             @text, @dueDate, @status, @result, @stamp, @stamp)`
  ).run({ id, ...input, stamp })

  logActivity({
    entity: 'task',
    entityId: id,
    protocolId: input.protocolId,
    action: input.assigneeName
      ? `Добавлено поручение: ${input.assigneeName}`
      : 'Добавлено поручение',
    details: input.text
  })

  const created = getTask(id)
  if (!created) throw new Error('Поручение не сохранилось')
  return created
}

export function updateTask(id: string, input: TaskInput): Task {
  ctx()
    .db.prepare(
      `UPDATE tasks
       SET agenda_item_id = @agendaItemId, item_number = @itemNumber, assignee_id = @assigneeId,
           assignee_snapshot = @assigneeName, text = @text, due_date = @dueDate,
           status = @status, result = @result, updated_at = @stamp
       WHERE id = @id`
    )
    .run({
      id,
      agendaItemId: input.agendaItemId,
      itemNumber: input.itemNumber,
      assigneeId: input.assigneeId,
      assigneeName: input.assigneeName,
      text: input.text,
      dueDate: input.dueDate,
      status: input.status,
      result: input.result,
      stamp: nowStamp()
    })
  const updated = getTask(id)
  if (!updated) throw new Error(`Поручение ${id} не найдено`)
  return updated
}

export function setTaskStatus(id: string, status: TaskStatus, result = ''): Task {
  const db = ctx().db
  const stamp = nowStamp()
  const existing = getTask(id)
  if (!existing) throw new Error(`Поручение ${id} не найдено`)

  db.prepare(
    `UPDATE tasks
     SET status = @status,
         result = CASE WHEN @result <> '' THEN @result ELSE result END,
         done_at = CASE WHEN @status = 'done' THEN @stamp ELSE NULL END,
         updated_at = @stamp
     WHERE id = @id`
  ).run({ id, status, result, stamp })

  logActivity({
    entity: 'task',
    entityId: id,
    protocolId: existing.protocolId,
    action: 'Изменён статус поручения',
    details: result || existing.text
  })

  const updated = getTask(id)
  if (!updated) throw new Error(`Поручение ${id} не найдено`)
  return updated
}

export function deleteTask(id: string): void {
  ctx().db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
}

/**
 * Перенос в следующий протокол: создаётся копия со ссылкой на исходное
 * поручение и новым сроком. Исходное закрывается как отменённое, чтобы
 * не считаться просроченным дважды.
 */
export function transferTask(id: string, targetProtocolId: string, dueDate: string | null): Task {
  const source = getTask(id)
  if (!source) throw new Error(`Поручение ${id} не найдено`)

  const db = ctx().db
  const newId = uuid()
  const stamp = nowStamp()

  db.transaction(() => {
    db.prepare(
      `INSERT INTO tasks (id, protocol_id, agenda_item_id, item_number, assignee_id,
                          assignee_snapshot, text, due_date, status, result,
                          source_task_id, created_at, updated_at)
       VALUES (@id, @protocolId, NULL, '', @assigneeId, @assigneeName, @text, @dueDate,
               'new', '', @sourceId, @stamp, @stamp)`
    ).run({
      id: newId,
      protocolId: targetProtocolId,
      assigneeId: source.assigneeId,
      assigneeName: source.assigneeName,
      text: source.text,
      dueDate,
      sourceId: id,
      stamp
    })
    db.prepare(
      `UPDATE tasks SET status = 'cancelled', result = @result, updated_at = @stamp WHERE id = @id`
    ).run({ id, result: 'Перенесено в следующий протокол', stamp })
  })()

  logActivity({
    entity: 'task',
    entityId: newId,
    protocolId: targetProtocolId,
    action: 'Поручение перенесено из другого протокола',
    details: source.text
  })

  const created = getTask(newId)
  if (!created) throw new Error('Перенесённое поручение не сохранилось')
  return created
}

/** Метки на поручении. */
export function setTaskTag(taskId: string, tagId: string, applied: boolean): void {
  const db = ctx().db
  if (applied) {
    db.prepare('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)').run(taskId, tagId)
  } else {
    db.prepare('DELETE FROM task_tags WHERE task_id = ? AND tag_id = ?').run(taskId, tagId)
  }
}
