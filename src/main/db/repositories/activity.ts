import type { ActivityEntry } from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { ctx, uuid } from '../context'

/**
 * История изменений. Пишется на действия, которые пользователь потом может
 * захотеть объяснить: подписание, возврат в черновик, появление поручения.
 */

export interface ActivityInput {
  entity: string
  entityId: string
  protocolId?: string | null
  action: string
  details?: string
}

export function logActivity(input: ActivityInput): void {
  ctx()
    .db.prepare(
      `INSERT INTO activity_log (id, entity, entity_id, protocol_id, action, details, at)
       VALUES (@id, @entity, @entityId, @protocolId, @action, @details, @at)`
    )
    .run({
      id: uuid(),
      entity: input.entity,
      entityId: input.entityId,
      protocolId: input.protocolId ?? null,
      action: input.action,
      details: input.details ?? '',
      at: nowStamp()
    })
}

export function listActivity(protocolId: string, limit = 50): ActivityEntry[] {
  const rows = ctx()
    .db.prepare(
      `SELECT id, entity, entity_id, protocol_id, action, details, at
       FROM activity_log WHERE protocol_id = ? ORDER BY at DESC LIMIT ?`
    )
    .all(protocolId, limit) as {
    id: string
    entity: string
    entity_id: string
    protocol_id: string | null
    action: string
    details: string
    at: string
  }[]

  return rows.map((row) => ({
    id: row.id,
    entity: row.entity,
    entityId: row.entity_id,
    protocolId: row.protocol_id,
    action: row.action,
    details: row.details,
    at: row.at
  }))
}
