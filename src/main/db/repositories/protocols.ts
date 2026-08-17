import type {
  AgendaItem,
  AppliedTag,
  LabelColor,
  Participant,
  ParticipantRole,
  Protocol,
  ProtocolFilter,
  ProtocolFull,
  ProtocolInput,
  ProtocolRow,
  ProtocolStatus,
  SpokePerson
} from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { bumpNumber } from '../../../shared/numbering'
import { bool, ctx, uuid } from '../context'
import { logActivity } from './activity'
import { listTasksOfProtocol } from './tasks'

/**
 * Протоколы. Снимки организации, вида совещания и должностей участников
 * пишутся при сохранении: справочники потом можно менять свободно.
 */

interface ProtocolDbRow {
  id: string
  number: string
  date: string
  meeting_type_id: string | null
  meeting_type_name: string
  meeting_type_genitive: string
  org_full_name: string
  org_short_name: string
  city: string
  status: ProtocolStatus
  signed_at: string | null
  template_id: string | null
  created_at: string
  updated_at: string
}

function toProtocol(row: ProtocolDbRow): Protocol {
  return {
    id: row.id,
    number: row.number,
    date: row.date,
    meetingTypeId: row.meeting_type_id,
    meetingTypeName: row.meeting_type_name,
    meetingTypeGenitive: row.meeting_type_genitive,
    orgFullName: row.org_full_name,
    orgShortName: row.org_short_name,
    city: row.city,
    status: row.status,
    signedAt: row.signed_at,
    templateId: row.template_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/* ── Чтение ──────────────────────────────────────────────────────────────── */

export function getProtocol(id: string): ProtocolFull | null {
  const db = ctx().db
  const row = db.prepare('SELECT * FROM protocols WHERE id = ?').get(id) as
    ProtocolDbRow | undefined
  if (!row) return null

  return {
    ...toProtocol(row),
    participants: listParticipants(id),
    agenda: listAgenda(id),
    tasks: listTasksOfProtocol(id),
    tags: listProtocolTags(id)
  }
}

export function listParticipants(protocolId: string): Participant[] {
  const rows = ctx()
    .db.prepare(
      `SELECT id, person_id, role, position_snapshot, name_snapshot, note, sort_order
       FROM protocol_participants WHERE protocol_id = ? ORDER BY sort_order, rowid`
    )
    .all(protocolId) as {
    id: string
    person_id: string | null
    role: ParticipantRole
    position_snapshot: string
    name_snapshot: string
    note: string
    sort_order: number
  }[]

  return rows.map((row) => ({
    id: row.id,
    personId: row.person_id,
    role: row.role,
    name: row.name_snapshot,
    position: row.position_snapshot,
    note: row.note,
    sortOrder: row.sort_order
  }))
}

export function listAgenda(protocolId: string): AgendaItem[] {
  const rows = ctx()
    .db.prepare(
      `SELECT id, position, title, speakers, listened, spoke, spoke_people, decided
       FROM agenda_items WHERE protocol_id = ? ORDER BY position`
    )
    .all(protocolId) as {
    id: string
    position: number
    title: string
    speakers: string
    listened: string
    spoke: string
    spoke_people: string
    decided: string
  }[]

  return rows.map((row) => ({
    id: row.id,
    position: row.position,
    title: row.title,
    speakers: parsePeopleJson(row.speakers).map(({ personId, name }) => ({ personId, name })),
    listened: row.listened,
    spoke: row.spoke,
    spokePeople: parsePeopleJson(row.spoke_people),
    decided: row.decided
  }))
}

/**
 * Разбор JSON со списком людей. Чужой или испорченный JSON не должен ронять
 * загрузку протокола: непонятные элементы просто отбрасываются. Поле text
 * появилось позже остальных, у старых записей его нет.
 */
export function parsePeopleJson(value: string): SpokePerson[] {
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item): SpokePerson[] => {
      if (!item || typeof item !== 'object') return []
      const record = item as { personId?: unknown; name?: unknown; text?: unknown }
      if (typeof record.name !== 'string') return []
      return [
        {
          personId: typeof record.personId === 'string' ? record.personId : null,
          name: record.name,
          text: typeof record.text === 'string' ? record.text : ''
        }
      ]
    })
  } catch {
    return []
  }
}

export function listProtocolTags(protocolId: string): AppliedTag[] {
  const rows = ctx()
    .db.prepare(
      `SELECT t.id, t.name, t.color, pt.auto
       FROM protocol_tags pt
       JOIN tags t ON t.id = pt.tag_id
       WHERE pt.protocol_id = ?
       ORDER BY pt.auto, t.name`
    )
    .all(protocolId) as { id: string; name: string; color: number; auto: number }[]

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color as LabelColor,
    auto: bool(row.auto)
  }))
}

/* ── Список с фильтрами ──────────────────────────────────────────────────── */

interface Conditions {
  where: string
  params: Record<string, unknown>
}

function buildConditions(filter: ProtocolFilter): Conditions {
  const clauses: string[] = []
  const params: Record<string, unknown> = {}

  if (filter.dateFrom) {
    clauses.push('p.date >= @dateFrom')
    params.dateFrom = filter.dateFrom
  }
  if (filter.dateTo) {
    clauses.push('p.date <= @dateTo')
    params.dateTo = filter.dateTo
  }
  if (filter.meetingTypeId) {
    clauses.push('p.meeting_type_id = @meetingTypeId')
    params.meetingTypeId = filter.meetingTypeId
  }
  if (filter.participantId) {
    clauses.push(
      'EXISTS (SELECT 1 FROM protocol_participants pp WHERE pp.protocol_id = p.id AND pp.person_id = @participantId)'
    )
    params.participantId = filter.participantId
  }
  if (filter.tagId) {
    clauses.push(
      'EXISTS (SELECT 1 FROM protocol_tags pt WHERE pt.protocol_id = p.id AND pt.tag_id = @tagId)'
    )
    params.tagId = filter.tagId
  }
  if (filter.status && filter.status.length > 0) {
    const names = filter.status.map((_, index) => `@status${index}`)
    clauses.push(`p.status IN (${names.join(', ')})`)
    filter.status.forEach((value, index) => {
      params[`status${index}`] = value
    })
  }
  if (filter.query && filter.query.trim()) {
    // Быстрый поиск по номеру и теме – по подстроке, без стеммера:
    // полноценный поиск живёт на отдельном экране.
    clauses.push(
      `(ru_lower(p.number) LIKE @query
        OR ru_lower(p.meeting_type_name) LIKE @query
        OR EXISTS (SELECT 1 FROM agenda_items a WHERE a.protocol_id = p.id AND ru_lower(a.title) LIKE @query))`
    )
    params.query = `%${filter.query.trim().toLowerCase()}%`
  }

  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

const SORT_COLUMNS: Record<NonNullable<ProtocolFilter['sort']>['column'], string> = {
  number: 'CAST(p.number AS INTEGER), p.number',
  date: 'p.date',
  meetingType: 'p.meeting_type_name',
  chair: 'chair',
  taskCount: 'task_count',
  status: 'p.status'
}

export function listProtocols(filter: ProtocolFilter = {}): ProtocolRow[] {
  const { where, params } = buildConditions(filter)
  const sort = filter.sort ?? { column: 'date', direction: 'desc' }
  const direction = sort.direction === 'asc' ? 'ASC' : 'DESC'
  const orderBy = SORT_COLUMNS[sort.column] ?? SORT_COLUMNS.date

  const rows = ctx()
    .db.prepare(
      `SELECT p.id, p.number, p.date, p.meeting_type_name, p.status,
              COALESCE((SELECT pp.name_snapshot FROM protocol_participants pp
                        WHERE pp.protocol_id = p.id AND pp.role = 'chair' LIMIT 1), '') AS chair,
              (SELECT COUNT(*) FROM tasks t WHERE t.protocol_id = p.id) AS task_count
       FROM protocols p
       ${where}
       ORDER BY ${orderBy} ${direction}, p.date DESC
       LIMIT @limit OFFSET @offset`
    )
    .all({ ...params, limit: filter.limit ?? 500, offset: filter.offset ?? 0 }) as {
    id: string
    number: string
    date: string
    meeting_type_name: string
    status: ProtocolStatus
    chair: string
    task_count: number
  }[]

  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    date: row.date,
    meetingTypeName: row.meeting_type_name,
    chair: row.chair,
    taskCount: row.task_count,
    status: row.status,
    tags: listProtocolTags(row.id)
  }))
}

export function countProtocols(filter: ProtocolFilter = {}): number {
  const { where, params } = buildConditions(filter)
  const row = ctx()
    .db.prepare(`SELECT COUNT(*) AS count FROM protocols p ${where}`)
    .get(params) as { count: number }
  return row.count
}

export function listNumbersOfYear(year: string): string[] {
  const rows = ctx()
    .db.prepare('SELECT number FROM protocols WHERE substr(date, 1, 4) = ?')
    .all(year) as { number: string }[]
  return rows.map((row) => row.number)
}

/* ── Запись ──────────────────────────────────────────────────────────────── */

function meetingTypeSnapshot(id: string | null): { name: string; genitive: string } {
  if (!id) return { name: '', genitive: '' }
  const row = ctx().db.prepare('SELECT name, genitive FROM meeting_types WHERE id = ?').get(id) as
    { name: string; genitive: string } | undefined
  return row ?? { name: '', genitive: '' }
}

/** Номер занят другим протоколом того же года. */
export function isNumberTaken(error: unknown): boolean {
  return error instanceof Error && error.message.includes('idx_protocols_number_year')
}

/**
 * Тот же номер в том же году стоит у другого протокола. Уникальный индекс
 * такого не допустит при записи, но проверка перед подписанием должна
 * сказать об этом заранее, а не ошибкой базы.
 */
export function numberTakenByOther(protocolId: string, number: string, date: string): boolean {
  const row = ctx()
    .db.prepare(
      `SELECT 1 FROM protocols
       WHERE number = ? AND substr(date, 1, 4) = ? AND id <> ? LIMIT 1`
    )
    .get(number, date.slice(0, 4), protocolId)
  return Boolean(row)
}

/** Сколько раз подбирать свободный номер, прежде чем сдаться. */
const NUMBER_ATTEMPTS = 100

/**
 * Создание протокола. Номер приходит вычисленным, но между вычислением
 * и записью его мог занять другой протокол: тогда берётся следующий
 * свободный, а не показывается ошибка про индекс базы.
 */
export function createProtocol(input: ProtocolInput): string {
  const db = ctx().db
  const id = uuid()
  const stamp = nowStamp()
  const type = meetingTypeSnapshot(input.meetingTypeId)
  let number = input.number

  const write = db.transaction((value: string) => {
    db.prepare(
      `INSERT INTO protocols (id, number, date, meeting_type_id, meeting_type_name,
                              meeting_type_genitive, org_full_name, org_short_name, city,
                              status, template_id, created_at, updated_at)
       VALUES (@id, @number, @date, @meetingTypeId, @name, @genitive, @orgFull, @orgShort,
               @city, 'draft', @templateId, @stamp, @stamp)`
    ).run({
      id,
      number: value,
      date: input.date,
      meetingTypeId: input.meetingTypeId,
      name: type.name,
      genitive: type.genitive,
      orgFull: input.orgFullName,
      orgShort: input.orgShortName,
      city: input.city,
      templateId: input.templateId,
      stamp
    })
    writeParticipants(id, input)
    writeAgenda(id, input)
  })

  for (let attempt = 0; ; attempt += 1) {
    try {
      write(number)
      break
    } catch (error) {
      if (!isNumberTaken(error) || attempt >= NUMBER_ATTEMPTS) throw error
      number = bumpNumber(number)
    }
  }

  logActivity({ entity: 'protocol', entityId: id, protocolId: id, action: 'Протокол создан' })
  return id
}

export function saveProtocol(id: string, input: ProtocolInput): void {
  const db = ctx().db
  const type = meetingTypeSnapshot(input.meetingTypeId)

  db.transaction(() => {
    db.prepare(
      `UPDATE protocols
       SET number = @number, date = @date, meeting_type_id = @meetingTypeId,
           meeting_type_name = @name, meeting_type_genitive = @genitive,
           org_full_name = @orgFull, org_short_name = @orgShort, city = @city,
           template_id = @templateId, updated_at = @stamp
       WHERE id = @id`
    ).run({
      id,
      number: input.number,
      date: input.date,
      meetingTypeId: input.meetingTypeId,
      name: type.name,
      genitive: type.genitive,
      orgFull: input.orgFullName,
      orgShort: input.orgShortName,
      city: input.city,
      templateId: input.templateId,
      stamp: nowStamp()
    })
    writeParticipants(id, input)
    writeAgenda(id, input)
  })()
}

function writeParticipants(protocolId: string, input: ProtocolInput): void {
  const db = ctx().db
  db.prepare('DELETE FROM protocol_participants WHERE protocol_id = ?').run(protocolId)
  const insert = db.prepare(
    `INSERT INTO protocol_participants
       (id, protocol_id, person_id, role, position_snapshot, name_snapshot, note, sort_order)
     VALUES (@id, @protocolId, @personId, @role, @position, @name, @note, @sortOrder)`
  )
  input.participants.forEach((participant, index) => {
    insert.run({
      id: uuid(),
      protocolId,
      personId: participant.personId,
      role: participant.role,
      position: participant.position,
      name: participant.name,
      note: participant.note,
      sortOrder: index
    })
  })
}

/**
 * Вопросы переписываются с сохранением идентификаторов: к ним привязаны
 * поручения и выделения маркером. Вопрос, которого больше нет в форме,
 * удаляется вместе со своими поручениями – так работает ON DELETE CASCADE.
 */
function writeAgenda(protocolId: string, input: ProtocolInput): void {
  const db = ctx().db
  const keep = new Set(
    input.agenda.map((item) => item.id).filter((value): value is string => !!value)
  )

  const existing = db
    .prepare('SELECT id FROM agenda_items WHERE protocol_id = ?')
    .all(protocolId) as { id: string }[]
  for (const item of existing) {
    if (!keep.has(item.id)) {
      db.prepare('DELETE FROM agenda_items WHERE id = ?').run(item.id)
    }
  }

  const insert = db.prepare(
    `INSERT INTO agenda_items
       (id, protocol_id, position, title, speaker_id, speaker_snapshot, speakers,
        listened, spoke, spoke_people, decided)
     VALUES (@id, @protocolId, @position, @title, @speakerId, @speaker, @speakers,
             @listened, @spoke, @spokePeople, @decided)`
  )
  const update = db.prepare(
    `UPDATE agenda_items
     SET position = @position, title = @title, speaker_id = @speakerId,
         speaker_snapshot = @speaker, speakers = @speakers, listened = @listened,
         spoke = @spoke, spoke_people = @spokePeople, decided = @decided
     WHERE id = @id`
  )

  input.agenda.forEach((item, index) => {
    // Первый докладчик дублируется в старые столбцы: по speaker_id ищут
    // вопросы человека объединение дублей и карточка сотрудника.
    const first = item.speakers[0]
    const params = {
      id: item.id ?? uuid(),
      protocolId,
      position: index + 1,
      title: item.title,
      speakerId: first?.personId ?? null,
      speaker: first?.name ?? '',
      speakers: JSON.stringify(item.speakers),
      listened: item.listened,
      spoke: item.spoke,
      spokePeople: JSON.stringify(item.spokePeople),
      decided: item.decided
    }
    if (item.id && keep.has(item.id)) {
      const changed = update.run(params)
      if (changed.changes === 0) insert.run(params)
    } else {
      insert.run(params)
    }
  })
}

export function setProtocolStatus(id: string, status: ProtocolStatus): void {
  const db = ctx().db
  const stamp = nowStamp()
  db.prepare(
    `UPDATE protocols
     SET status = @status, signed_at = CASE WHEN @status = 'signed' THEN @stamp ELSE signed_at END,
         updated_at = @stamp
     WHERE id = @id`
  ).run({ id, status, stamp })

  const action =
    status === 'signed'
      ? 'Протокол подписан'
      : status === 'archived'
        ? 'Протокол отправлен в архив'
        : 'Протокол возвращён в черновик'
  logActivity({ entity: 'protocol', entityId: id, protocolId: id, action })
}

export function deleteProtocol(id: string): void {
  ctx().db.prepare('DELETE FROM protocols WHERE id = ?').run(id)
}

/** Идентификаторы вопросов – нужны редактору после сохранения. */
export function agendaIds(protocolId: string): string[] {
  const rows = ctx()
    .db.prepare('SELECT id FROM agenda_items WHERE protocol_id = ? ORDER BY position')
    .all(protocolId) as { id: string }[]
  return rows.map((row) => row.id)
}
