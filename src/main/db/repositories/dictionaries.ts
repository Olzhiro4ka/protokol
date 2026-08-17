import type { MeetingTemplate, MeetingType, ParticipantRole } from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { ctx, uuid } from '../context'

/** Виды совещаний и шаблоны с постоянным составом. */

export function listMeetingTypes(): MeetingType[] {
  const rows = ctx()
    .db.prepare(
      'SELECT id, name, genitive, code, sort_order FROM meeting_types ORDER BY sort_order, name'
    )
    .all() as { id: string; name: string; genitive: string; code: string; sort_order: number }[]
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    genitive: row.genitive,
    code: row.code,
    sortOrder: row.sort_order
  }))
}

export function saveMeetingType(
  input: Omit<MeetingType, 'id'> & { id: string | null }
): MeetingType {
  const db = ctx().db
  const id = input.id ?? uuid()
  if (input.id) {
    db.prepare(
      'UPDATE meeting_types SET name = ?, genitive = ?, code = ?, sort_order = ? WHERE id = ?'
    ).run(input.name.trim(), input.genitive.trim(), input.code.trim(), input.sortOrder, id)
  } else {
    db.prepare(
      'INSERT INTO meeting_types (id, name, genitive, code, sort_order) VALUES (?, ?, ?, ?, ?)'
    ).run(id, input.name.trim(), input.genitive.trim(), input.code.trim(), input.sortOrder)
  }
  const saved = listMeetingTypes().find((type) => type.id === id)
  if (!saved) throw new Error('Вид совещания не сохранился')
  return saved
}

export function deleteMeetingType(id: string): void {
  ctx().db.prepare('DELETE FROM meeting_types WHERE id = ?').run(id)
}

/* ── Шаблоны совещаний ───────────────────────────────────────────────────── */

export function listTemplates(): MeetingTemplate[] {
  const db = ctx().db
  const rows = db
    .prepare('SELECT id, name, meeting_type_id, agenda FROM templates ORDER BY name')
    .all() as { id: string; name: string; meeting_type_id: string | null; agenda: string }[]

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    meetingTypeId: row.meeting_type_id,
    agenda: parseAgenda(row.agenda),
    participants: listTemplateParticipants(row.id)
  }))
}

function parseAgenda(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    return []
  }
}

function listTemplateParticipants(templateId: string): MeetingTemplate['participants'] {
  const rows = ctx()
    .db.prepare(
      `SELECT tp.person_id, tp.role, tp.sort_order,
              p.last_name, p.first_name, p.middle_name,
              COALESCE(pos.name, '') AS position
       FROM template_participants tp
       JOIN people p ON p.id = tp.person_id
       LEFT JOIN positions pos ON pos.id = p.position_id
       WHERE tp.template_id = ? ORDER BY tp.sort_order`
    )
    .all(templateId) as {
    person_id: string
    role: ParticipantRole
    sort_order: number
    last_name: string
    first_name: string
    middle_name: string
    position: string
  }[]

  return rows.map((row) => ({
    personId: row.person_id,
    role: row.role,
    name: buildInitials(row.first_name, row.middle_name, row.last_name),
    position: row.position,
    sortOrder: row.sort_order
  }))
}

function buildInitials(first: string, middle: string, last: string): string {
  const initials = [first.charAt(0), middle.charAt(0)]
    .filter(Boolean)
    .map((letter) => `${letter}.`)
    .join('')
  return initials ? `${initials} ${last}` : last
}

export function saveTemplate(input: {
  id: string | null
  name: string
  meetingTypeId: string | null
  agenda: string[]
  participants: { personId: string; role: ParticipantRole }[]
}): MeetingTemplate {
  const db = ctx().db
  const id = input.id ?? uuid()
  const stamp = nowStamp()

  db.transaction(() => {
    if (input.id) {
      db.prepare(
        'UPDATE templates SET name = ?, meeting_type_id = ?, agenda = ?, updated_at = ? WHERE id = ?'
      ).run(input.name.trim(), input.meetingTypeId, JSON.stringify(input.agenda), stamp, id)
    } else {
      db.prepare(
        `INSERT INTO templates (id, name, meeting_type_id, agenda, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(id, input.name.trim(), input.meetingTypeId, JSON.stringify(input.agenda), stamp, stamp)
    }

    db.prepare('DELETE FROM template_participants WHERE template_id = ?').run(id)
    const insert = db.prepare(
      `INSERT INTO template_participants (id, template_id, person_id, role, sort_order)
       VALUES (?, ?, ?, ?, ?)`
    )
    input.participants.forEach((participant, index) => {
      insert.run(uuid(), id, participant.personId, participant.role, index)
    })
  })()

  const saved = listTemplates().find((template) => template.id === id)
  if (!saved) throw new Error('Шаблон не сохранился')
  return saved
}

export function deleteTemplate(id: string): void {
  ctx().db.prepare('DELETE FROM templates WHERE id = ?').run(id)
}

/* ── Организация ─────────────────────────────────────────────────────────── */

export function ensureOrganization(fullName: string, shortName: string, city: string): void {
  const db = ctx().db
  const existing = db.prepare('SELECT id FROM organizations LIMIT 1').get() as
    { id: string } | undefined
  if (existing) {
    db.prepare('UPDATE organizations SET full_name = ?, short_name = ?, city = ? WHERE id = ?').run(
      fullName,
      shortName,
      city,
      existing.id
    )
    return
  }
  db.prepare(
    'INSERT INTO organizations (id, full_name, short_name, city, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(uuid(), fullName, shortName, city, nowStamp())
}
