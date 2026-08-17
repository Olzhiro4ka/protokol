import type { Highlight, HighlightField, LabelColor } from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { ctx, uuid } from '../context'

/**
 * Выделения маркером. Кроме смещений храним сам выделенный текст: если блок
 * потом отредактируют, выделение находится по цитате, а не съезжает вслепую.
 */

interface HighlightRow {
  id: string
  protocol_id: string
  agenda_item_id: string | null
  field: HighlightField
  start_offset: number
  end_offset: number
  quote: string
  color: number
  note: string
  author: string
  created_at: string
}

function toHighlight(row: HighlightRow): Highlight {
  return {
    id: row.id,
    protocolId: row.protocol_id,
    agendaItemId: row.agenda_item_id,
    field: row.field,
    startOffset: row.start_offset,
    endOffset: row.end_offset,
    quote: row.quote,
    color: row.color as LabelColor,
    note: row.note,
    author: row.author,
    createdAt: row.created_at
  }
}

export function listHighlights(protocolId: string): Highlight[] {
  const rows = ctx()
    .db.prepare('SELECT * FROM highlights WHERE protocol_id = ? ORDER BY created_at')
    .all(protocolId) as HighlightRow[]
  return rows.map(toHighlight)
}

export interface HighlightInput {
  protocolId: string
  agendaItemId: string | null
  field: HighlightField
  startOffset: number
  endOffset: number
  quote: string
  color: LabelColor
  note: string
  author: string
}

export function createHighlight(input: HighlightInput): Highlight {
  const id = uuid()
  ctx()
    .db.prepare(
      `INSERT INTO highlights (id, protocol_id, agenda_item_id, field, start_offset, end_offset,
                               quote, color, note, author, created_at)
       VALUES (@id, @protocolId, @agendaItemId, @field, @startOffset, @endOffset,
               @quote, @color, @note, @author, @createdAt)`
    )
    .run({ id, ...input, createdAt: nowStamp() })

  const created = listHighlights(input.protocolId).find((item) => item.id === id)
  if (!created) throw new Error('Выделение не сохранилось')
  return created
}

export function updateHighlightNote(id: string, note: string, color: LabelColor): Highlight {
  const db = ctx().db
  db.prepare('UPDATE highlights SET note = ?, color = ? WHERE id = ?').run(note, color, id)
  const row = db.prepare('SELECT * FROM highlights WHERE id = ?').get(id) as
    HighlightRow | undefined
  if (!row) throw new Error(`Выделение ${id} не найдено`)
  return toHighlight(row)
}

export function deleteHighlight(id: string): void {
  ctx().db.prepare('DELETE FROM highlights WHERE id = ?').run(id)
}
