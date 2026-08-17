import { copyFileSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Attachment } from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { ctx, uuid } from '../context'

/** Вложения. Файл копируется в data/attachments, оригинал не трогаем. */

export function listAttachments(protocolId: string): Attachment[] {
  const rows = ctx()
    .db.prepare(
      'SELECT id, protocol_id, file_name, stored_name, size, added_at FROM attachments WHERE protocol_id = ? ORDER BY added_at'
    )
    .all(protocolId) as {
    id: string
    protocol_id: string
    file_name: string
    stored_name: string
    size: number
    added_at: string
  }[]

  return rows.map((row) => ({
    id: row.id,
    protocolId: row.protocol_id,
    fileName: row.file_name,
    storedName: row.stored_name,
    size: row.size,
    addedAt: row.added_at
  }))
}

export function addAttachment(protocolId: string, sourcePath: string): Attachment {
  const context = ctx()
  const fileName = basename(sourcePath)
  const storedName = `${uuid()}${extname(fileName)}`
  const target = join(context.dataDir, 'attachments', storedName)

  copyFileSync(sourcePath, target)
  const size = statSync(target).size
  const id = uuid()

  context.db
    .prepare(
      `INSERT INTO attachments (id, protocol_id, file_name, stored_name, size, added_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(id, protocolId, fileName, storedName, size, nowStamp())

  const created = listAttachments(protocolId).find((item) => item.id === id)
  if (!created) throw new Error('Вложение не сохранилось')
  return created
}

export function deleteAttachment(id: string): void {
  const context = ctx()
  const row = context.db.prepare('SELECT stored_name FROM attachments WHERE id = ?').get(id) as
    { stored_name: string } | undefined
  context.db.prepare('DELETE FROM attachments WHERE id = ?').run(id)
  if (row) {
    rmSync(join(context.dataDir, 'attachments', row.stored_name), { force: true })
  }
}

export function attachmentPath(id: string): string | null {
  const context = ctx()
  const row = context.db.prepare('SELECT stored_name FROM attachments WHERE id = ?').get(id) as
    { stored_name: string } | undefined
  return row ? join(context.dataDir, 'attachments', row.stored_name) : null
}
