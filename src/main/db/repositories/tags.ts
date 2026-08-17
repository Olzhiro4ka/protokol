import type { LabelColor, Tag, TagRule, TagRuleCondition } from '../../../shared/types'
import { nowStamp, today } from '../../../shared/dates'
import { bool, ctx, flag, uuid } from '../context'

/**
 * Метки и правила автопокраски.
 *
 * Ручная метка ставится и снимается пользователем. Автоматическая ставится
 * правилом, помечается auto = 1 и вручную не снимается: иначе она вернулась бы
 * при следующем пересчёте и это выглядело бы как поломка.
 */

export function listTags(): Tag[] {
  const rows = ctx()
    .db.prepare(
      `SELECT t.id, t.name, t.color, t.description,
              (SELECT COUNT(*) FROM protocol_tags pt WHERE pt.tag_id = t.id) AS protocol_count,
              (SELECT COUNT(*) FROM task_tags tt WHERE tt.tag_id = t.id) AS task_count
       FROM tags t ORDER BY t.name`
    )
    .all() as {
    id: string
    name: string
    color: number
    description: string
    protocol_count: number
    task_count: number
  }[]

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color as LabelColor,
    description: row.description,
    protocolCount: row.protocol_count,
    taskCount: row.task_count
  }))
}

export function createTag(name: string, color: LabelColor, description: string): Tag {
  const id = uuid()
  ctx()
    .db.prepare(
      'INSERT INTO tags (id, name, color, description, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(id, name.trim(), color, description.trim(), nowStamp())
  const created = listTags().find((tag) => tag.id === id)
  if (!created) throw new Error('Метка не сохранилась')
  return created
}

export function updateTag(id: string, name: string, color: LabelColor, description: string): Tag {
  ctx()
    .db.prepare('UPDATE tags SET name = ?, color = ?, description = ? WHERE id = ?')
    .run(name.trim(), color, description.trim(), id)
  const updated = listTags().find((tag) => tag.id === id)
  if (!updated) throw new Error(`Метка ${id} не найдена`)
  return updated
}

/** Удаление снимает метку со всех объектов – это делает ON DELETE CASCADE. */
export function deleteTag(id: string): void {
  ctx().db.prepare('DELETE FROM tags WHERE id = ?').run(id)
}

/** Ручная постановка и снятие метки на протоколе. */
export function setProtocolTag(protocolId: string, tagId: string, applied: boolean): void {
  const db = ctx().db
  if (applied) {
    db.prepare(
      'INSERT OR IGNORE INTO protocol_tags (protocol_id, tag_id, auto, rule_id) VALUES (?, ?, 0, NULL)'
    ).run(protocolId, tagId)
    return
  }
  const row = db
    .prepare('SELECT auto FROM protocol_tags WHERE protocol_id = ? AND tag_id = ?')
    .get(protocolId, tagId) as { auto: number } | undefined
  if (row && bool(row.auto)) {
    throw new Error('Эту метку поставило правило автопокраски, вручную её снять нельзя')
  }
  db.prepare('DELETE FROM protocol_tags WHERE protocol_id = ? AND tag_id = ?').run(
    protocolId,
    tagId
  )
}

/* ── Правила ─────────────────────────────────────────────────────────────── */

export function listRules(): TagRule[] {
  const rows = ctx()
    .db.prepare('SELECT id, tag_id, condition, value, enabled FROM tag_rules ORDER BY created_at')
    .all() as {
    id: string
    tag_id: string
    condition: TagRuleCondition
    value: string
    enabled: number
  }[]

  return rows.map((row) => ({
    id: row.id,
    tagId: row.tag_id,
    condition: row.condition,
    value: row.value,
    enabled: bool(row.enabled),
    matchCount: countMatches(row.condition, row.value)
  }))
}

export function createRule(
  tagId: string,
  condition: TagRuleCondition,
  value: string,
  enabled: boolean
): TagRule {
  const id = uuid()
  ctx()
    .db.prepare(
      `INSERT INTO tag_rules (id, tag_id, condition, value, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(id, tagId, condition, value.trim(), flag(enabled), nowStamp())
  recomputeAll()
  const created = listRules().find((rule) => rule.id === id)
  if (!created) throw new Error('Правило не сохранилось')
  return created
}

export function updateRule(
  id: string,
  tagId: string,
  condition: TagRuleCondition,
  value: string,
  enabled: boolean
): TagRule {
  ctx()
    .db.prepare(
      'UPDATE tag_rules SET tag_id = ?, condition = ?, value = ?, enabled = ? WHERE id = ?'
    )
    .run(tagId, condition, value.trim(), flag(enabled), id)
  recomputeAll()
  const updated = listRules().find((rule) => rule.id === id)
  if (!updated) throw new Error(`Правило ${id} не найдено`)
  return updated
}

export function deleteRule(id: string): void {
  ctx().db.prepare('DELETE FROM tag_rules WHERE id = ?').run(id)
}

/**
 * Условие правила в виде куска SQL. Все пять условий описаны здесь и только
 * здесь: и пересчёт, и подсчёт «сколько протоколов попадает» ходят сюда же.
 */
function conditionSql(condition: TagRuleCondition): string {
  switch (condition) {
    case 'has_overdue_task':
      return `EXISTS (SELECT 1 FROM tasks t WHERE t.protocol_id = p.id
                        AND t.due_date IS NOT NULL AND t.due_date < @today
                        AND t.status NOT IN ('done', 'cancelled'))`
    case 'all_tasks_done':
      return `EXISTS (SELECT 1 FROM tasks t WHERE t.protocol_id = p.id)
              AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.protocol_id = p.id
                                AND t.status NOT IN ('done', 'cancelled'))`
    case 'no_tasks':
      return 'NOT EXISTS (SELECT 1 FROM tasks t WHERE t.protocol_id = p.id)'
    case 'meeting_type_is':
      return 'p.meeting_type_id = @value'
    case 'text_contains':
      return `EXISTS (SELECT 1 FROM agenda_items a WHERE a.protocol_id = p.id
                        AND (ru_lower(a.title) LIKE @like OR ru_lower(a.listened) LIKE @like
                             OR ru_lower(a.spoke) LIKE @like OR ru_lower(a.decided) LIKE @like))`
  }
}

function conditionParams(condition: TagRuleCondition, value: string): Record<string, unknown> {
  switch (condition) {
    case 'has_overdue_task':
      return { today: today() }
    case 'meeting_type_is':
      return { value }
    case 'text_contains':
      return { like: `%${value.toLowerCase()}%` }
    default:
      return {}
  }
}

function countMatches(condition: TagRuleCondition, value: string): number {
  const row = ctx()
    .db.prepare(`SELECT COUNT(*) AS count FROM protocols p WHERE ${conditionSql(condition)}`)
    .get(conditionParams(condition, value)) as { count: number }
  return row.count
}

/**
 * Пересчитывает автометки. Вызывается при сохранении протокола и при смене
 * статуса поручения – то есть тогда, когда условие могло измениться.
 */
export function recomputeAll(): void {
  const db = ctx().db
  const rules = db
    .prepare('SELECT id, tag_id, condition, value FROM tag_rules WHERE enabled = 1')
    .all() as { id: string; tag_id: string; condition: TagRuleCondition; value: string }[]

  db.transaction(() => {
    // Автометки ставятся заново целиком: так снимаются те, чьё условие ушло.
    db.prepare('DELETE FROM protocol_tags WHERE auto = 1').run()

    for (const rule of rules) {
      db.prepare(
        `INSERT OR IGNORE INTO protocol_tags (protocol_id, tag_id, auto, rule_id)
         SELECT p.id, @tagId, 1, @ruleId FROM protocols p WHERE ${conditionSql(rule.condition)}`
      ).run({ ...conditionParams(rule.condition, rule.value), tagId: rule.tag_id, ruleId: rule.id })
    }
  })()
}

/** Пересчёт для одного протокола – после его сохранения. */
export function recomputeProtocol(protocolId: string): void {
  const db = ctx().db
  const rules = db
    .prepare('SELECT id, tag_id, condition, value FROM tag_rules WHERE enabled = 1')
    .all() as { id: string; tag_id: string; condition: TagRuleCondition; value: string }[]

  db.transaction(() => {
    db.prepare('DELETE FROM protocol_tags WHERE auto = 1 AND protocol_id = ?').run(protocolId)
    for (const rule of rules) {
      db.prepare(
        `INSERT OR IGNORE INTO protocol_tags (protocol_id, tag_id, auto, rule_id)
         SELECT p.id, @tagId, 1, @ruleId FROM protocols p
         WHERE p.id = @protocolId AND ${conditionSql(rule.condition)}`
      ).run({
        ...conditionParams(rule.condition, rule.value),
        tagId: rule.tag_id,
        ruleId: rule.id,
        protocolId
      })
    }
  })()
}
