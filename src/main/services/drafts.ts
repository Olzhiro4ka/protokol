import type { EditorDraft, DraftState, PendingDraft, ProtocolInput } from '../../shared/types'
import { nowStamp } from '../../shared/dates'
import { ctx } from '../db/context'

/**
 * Несохранённые правки редактора. Пишутся отдельно от основного сохранения и
 * чаще него: между двумя срабатываниями автосохранения набранный текст живёт
 * только в памяти окна, и падение процесса уносит его с собой.
 *
 * Строка здесь живёт ровно до успешного сохранения протокола. Поэтому
 * непустая строка означает одно: есть что восстанавливать.
 */

export function putDraft(protocolId: string, payload: ProtocolInput): EditorDraft {
  const updatedAt = nowStamp()
  ctx()
    .db.prepare(
      `INSERT INTO editor_drafts (protocol_id, payload, updated_at)
       VALUES (@protocolId, @payload, @updatedAt)
       ON CONFLICT (protocol_id) DO UPDATE
       SET payload = @payload, updated_at = @updatedAt`
    )
    .run({ protocolId, payload: JSON.stringify(payload), updatedAt })
  return { protocolId, payload, updatedAt }
}

export function dropDraft(protocolId: string): boolean {
  return (
    ctx().db.prepare('DELETE FROM editor_drafts WHERE protocol_id = ?').run(protocolId).changes > 0
  )
}

/**
 * Черновик протокола вместе с ответом на единственный важный вопрос: новее
 * ли он того, что лежит в самом протоколе. Сравнение делается здесь, где обе
 * отметки времени под рукой.
 */
export function getDraft(protocolId: string): DraftState {
  const row = ctx()
    .db.prepare('SELECT payload, updated_at FROM editor_drafts WHERE protocol_id = ?')
    .get(protocolId) as { payload: string; updated_at: string } | undefined
  if (!row) return { draft: null, newer: false }

  const protocol = ctx()
    .db.prepare('SELECT updated_at FROM protocols WHERE id = ?')
    .get(protocolId) as { updated_at: string } | undefined

  const draft: EditorDraft = {
    protocolId,
    payload: JSON.parse(row.payload) as ProtocolInput,
    updatedAt: row.updated_at
  }

  const newer = protocol ? stamp(row.updated_at) > stamp(protocol.updated_at) : true
  return { draft, newer }
}

function stamp(value: string): number {
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? 0 : time
}

/** Протоколы, у которых остались несохранённые правки. Для экрана «Сегодня». */
export function pendingDrafts(): PendingDraft[] {
  const rows = ctx()
    .db.prepare(
      `SELECT d.protocol_id, d.updated_at, p.number, p.date
       FROM editor_drafts d JOIN protocols p ON p.id = d.protocol_id
       WHERE d.updated_at > p.updated_at
       ORDER BY d.updated_at DESC`
    )
    .all() as { protocol_id: string; updated_at: string; number: string; date: string }[]

  return rows.map((row) => ({
    protocolId: row.protocol_id,
    number: row.number,
    date: row.date,
    updatedAt: row.updated_at
  }))
}
