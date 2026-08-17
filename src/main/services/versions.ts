import type {
  ProtocolFull,
  ProtocolVersion,
  ProtocolVersionDetail,
  VersionReason
} from '../../shared/types'
import { formatDate } from '../../shared/dates'
import { nowStamp } from '../../shared/dates'
import { withCount } from '../../shared/plural'
import { ctx, uuid } from '../db/context'
import { getProtocol } from '../db/repositories/protocols'

/**
 * Редакции протокола. При каждом подписании и каждом возврате в черновик
 * содержимое сохраняется целиком: история изменений помнит, что событие
 * было, но не помнит, что именно подписали.
 *
 * Снимки не удаляются никогда – ни при правке, ни при отмене действия. Это
 * доказательство, а не кеш.
 */

/** Снять снимок текущего состояния протокола. */
export function saveVersion(protocolId: string, reason: VersionReason): ProtocolVersion | null {
  const protocol = getProtocol(protocolId)
  if (!protocol) return null

  const db = ctx().db
  const previous = db
    .prepare('SELECT MAX(version) AS last FROM protocol_versions WHERE protocol_id = ?')
    .get(protocolId) as { last: number | null }

  const entry: ProtocolVersion = {
    id: uuid(),
    protocolId,
    version: (previous.last ?? 0) + 1,
    createdAt: nowStamp(),
    reason
  }

  db.prepare(
    `INSERT INTO protocol_versions (id, protocol_id, version, created_at, reason, payload)
     VALUES (@id, @protocolId, @version, @createdAt, @reason, @payload)`
  ).run({ ...entry, payload: JSON.stringify(protocol) })

  return entry
}

export function listVersions(protocolId: string): ProtocolVersion[] {
  const rows = ctx()
    .db.prepare(
      `SELECT id, protocol_id, version, created_at, reason
       FROM protocol_versions WHERE protocol_id = ? ORDER BY version DESC`
    )
    .all(protocolId) as {
    id: string
    protocol_id: string
    version: number
    created_at: string
    reason: VersionReason
  }[]

  return rows.map((row) => ({
    id: row.id,
    protocolId: row.protocol_id,
    version: row.version,
    createdAt: row.created_at,
    reason: row.reason
  }))
}

export function getVersion(versionId: string): ProtocolVersionDetail {
  const row = ctx()
    .db.prepare(
      `SELECT id, protocol_id, version, created_at, reason, payload
       FROM protocol_versions WHERE id = ?`
    )
    .get(versionId) as
    | {
        id: string
        protocol_id: string
        version: number
        created_at: string
        reason: VersionReason
        payload: string
      }
    | undefined
  if (!row) throw new Error('Редакция не найдена')

  const snapshot = JSON.parse(row.payload) as ProtocolFull
  const current = getProtocol(row.protocol_id)

  return {
    version: {
      id: row.id,
      protocolId: row.protocol_id,
      version: row.version,
      createdAt: row.created_at,
      reason: row.reason
    },
    snapshot,
    differences: current
      ? compareProtocols(snapshot, current)
      : ['Протокол удалён, сравнивать не с чем']
  }
}

/**
 * Чем редакция отличается от нынешнего протокола. Полного сравнения текстов
 * не делаем: нужен ответ на вопрос «где искать разницу», а не разметка
 * посимвольных правок.
 */
export function compareProtocols(before: ProtocolFull, after: ProtocolFull): string[] {
  const differences: string[] = []

  const field = (label: string, left: string, right: string): void => {
    if (left === right) return
    differences.push(`${label}: было «${left || 'пусто'}», стало «${right || 'пусто'}»`)
  }

  field('Номер', before.number, after.number)
  field('Дата', formatDate(before.date), formatDate(after.date))
  field('Вид совещания', before.meetingTypeName, after.meetingTypeName)
  field('Организация', before.orgFullName, after.orgFullName)
  field('Место составления', before.city, after.city)

  /* Состав */

  const composition = (protocol: ProtocolFull): string[] =>
    protocol.participants.map((person) => `${person.role}|${person.name}|${person.position}`)
  const beforePeople = composition(before)
  const afterPeople = composition(after)
  if (beforePeople.join('\n') !== afterPeople.join('\n')) {
    differences.push(
      `Состав участников: было ${withCount(beforePeople.length, 'человек', 'человека', 'человек')}, стало ${withCount(afterPeople.length, 'человек', 'человека', 'человек')}`
    )
  }

  /* Вопросы */

  const afterById = new Map(after.agenda.map((item) => [item.id, item]))
  const beforeById = new Map(before.agenda.map((item) => [item.id, item]))

  before.agenda.forEach((item, index) => {
    const name = `Вопрос ${index + 1} «${item.title || 'без заголовка'}»`
    const now = afterById.get(item.id)
    if (!now) {
      differences.push(`${name}: удалён`)
      return
    }
    const changed: string[] = []
    if (item.title !== now.title) changed.push('заголовок')
    if (item.listened !== now.listened) changed.push('СЛУШАЛИ')
    if (item.spoke !== now.spoke) changed.push('ВЫСТУПИЛИ')
    if (item.decided !== now.decided) changed.push('РЕШИЛИ')
    if (changed.length > 0) differences.push(`${name}: изменено ${changed.join(', ')}`)
  })

  after.agenda.forEach((item, index) => {
    if (beforeById.has(item.id)) return
    differences.push(`Вопрос ${index + 1} «${item.title || 'без заголовка'}»: добавлен`)
  })

  /* Поручения */

  const taskLine = (protocol: ProtocolFull): string[] =>
    protocol.tasks.map((task) => `${task.text}|${task.assigneeName}|${task.dueDate ?? ''}`)
  const beforeTasks = taskLine(before)
  const afterTasks = taskLine(after)
  if (beforeTasks.join('\n') !== afterTasks.join('\n')) {
    differences.push(
      `Поручения: было ${withCount(beforeTasks.length, 'поручение', 'поручения', 'поручений')}, стало ${withCount(afterTasks.length, 'поручение', 'поручения', 'поручений')}`
    )
  }

  return differences
}
