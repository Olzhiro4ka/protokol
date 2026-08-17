import type { Person, PersonInput } from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { bool, ctx, flag, uuid } from '../context'

/**
 * Справочник людей. Должность живёт отдельной таблицей, чтобы одна и та же
 * формулировка не расползалась по написаниям.
 */

interface PersonRow {
  id: string
  last_name: string
  first_name: string
  middle_name: string
  position_id: string | null
  position: string | null
  email: string
  phone: string
  active: number
}

function toPerson(row: PersonRow): Person {
  return {
    id: row.id,
    lastName: row.last_name,
    firstName: row.first_name,
    middleName: row.middle_name,
    positionId: row.position_id,
    position: row.position ?? '',
    email: row.email,
    phone: row.phone,
    active: bool(row.active)
  }
}

const SELECT = `
  SELECT p.id, p.last_name, p.first_name, p.middle_name, p.position_id,
         pos.name AS position, p.email, p.phone, p.active
  FROM people p
  LEFT JOIN positions pos ON pos.id = p.position_id
`

/** «И.О. Фамилия» – так участник выглядит в документе. */
export function initialsName(person: {
  lastName: string
  firstName: string
  middleName: string
}): string {
  const first = person.firstName.trim().charAt(0)
  const middle = person.middleName.trim().charAt(0)
  const initials = [first, middle]
    .filter(Boolean)
    .map((letter) => `${letter}.`)
    .join('')
  return initials ? `${initials} ${person.lastName}` : person.lastName
}

/** «Фамилия И.О.» – так человек выглядит в списках интерфейса. */
export function listName(person: {
  lastName: string
  firstName: string
  middleName: string
}): string {
  const first = person.firstName.trim().charAt(0)
  const middle = person.middleName.trim().charAt(0)
  const initials = [first, middle]
    .filter(Boolean)
    .map((letter) => `${letter}.`)
    .join('')
  return initials ? `${person.lastName} ${initials}` : person.lastName
}

export function listPeople(includeInactive = true): Person[] {
  const where = includeInactive ? '' : 'WHERE p.active = 1'
  const rows = ctx()
    .db.prepare(`${SELECT} ${where} ORDER BY p.last_name, p.first_name`)
    .all() as PersonRow[]
  return rows.map(toPerson)
}

export function getPerson(id: string): Person | null {
  const row = ctx().db.prepare(`${SELECT} WHERE p.id = ?`).get(id) as PersonRow | undefined
  return row ? toPerson(row) : null
}

/** Ищет должность по названию, создаёт при отсутствии. */
export function ensurePosition(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  const db = ctx().db
  const existing = db.prepare('SELECT id FROM positions WHERE name = ?').get(trimmed) as
    { id: string } | undefined
  if (existing) return existing.id
  const id = uuid()
  db.prepare('INSERT INTO positions (id, name) VALUES (?, ?)').run(id, trimmed)
  return id
}

export function listPositions(): { id: string; name: string }[] {
  return ctx().db.prepare('SELECT id, name FROM positions ORDER BY name').all() as {
    id: string
    name: string
  }[]
}

export function createPerson(input: PersonInput): Person {
  const db = ctx().db
  const id = uuid()
  const stamp = nowStamp()
  db.prepare(
    `INSERT INTO people (id, last_name, first_name, middle_name, position_id, email, phone, active, created_at, updated_at)
     VALUES (@id, @lastName, @firstName, @middleName, @positionId, @email, @phone, @active, @stamp, @stamp)`
  ).run({
    id,
    lastName: input.lastName.trim(),
    firstName: input.firstName.trim(),
    middleName: input.middleName.trim(),
    positionId: ensurePosition(input.position),
    email: input.email.trim(),
    phone: input.phone.trim(),
    active: flag(input.active),
    stamp
  })
  const created = getPerson(id)
  if (!created) throw new Error('Человек не сохранился')
  return created
}

export function updatePerson(id: string, input: PersonInput): Person {
  ctx()
    .db.prepare(
      `UPDATE people
       SET last_name = @lastName, first_name = @firstName, middle_name = @middleName,
           position_id = @positionId, email = @email, phone = @phone,
           active = @active, updated_at = @stamp
       WHERE id = @id`
    )
    .run({
      id,
      lastName: input.lastName.trim(),
      firstName: input.firstName.trim(),
      middleName: input.middleName.trim(),
      positionId: ensurePosition(input.position),
      email: input.email.trim(),
      phone: input.phone.trim(),
      active: flag(input.active),
      stamp: nowStamp()
    })
  const updated = getPerson(id)
  if (!updated) throw new Error(`Человек ${id} не найден`)
  return updated
}

/**
 * Объединение дублей: все связи уходят на оставшуюся запись, вторая удаляется.
 * Снимки имён и должностей в старых протоколах не трогаем – они на то и снимки.
 */
export function mergePeople(keepId: string, mergeId: string): Person {
  if (keepId === mergeId) throw new Error('Выбраны две одинаковые записи')
  const db = ctx().db
  const keep = getPerson(keepId)
  const merged = getPerson(mergeId)
  if (!keep) throw new Error('Запись, которую оставляем, не найдена')
  if (!merged) throw new Error('Запись, которую присоединяем, не найдена')

  db.transaction(() => {
    db.prepare('UPDATE protocol_participants SET person_id = ? WHERE person_id = ?').run(
      keepId,
      mergeId
    )
    db.prepare('UPDATE agenda_items SET speaker_id = ? WHERE speaker_id = ?').run(keepId, mergeId)
    // Докладчики и выступившие лежат списком в JSON. Ссылка на человека
    // записывается через JSON.stringify без пробелов, поэтому подстрока
    // «"personId":"…"» встречается ровно там, где нужно.
    db.prepare(
      `UPDATE agenda_items
       SET speakers = replace(speakers, @from, @to),
           spoke_people = replace(spoke_people, @from, @to)
       WHERE speakers LIKE @like OR spoke_people LIKE @like`
    ).run({
      from: `"personId":"${mergeId}"`,
      to: `"personId":"${keepId}"`,
      like: `%"personId":"${mergeId}"%`
    })
    db.prepare('UPDATE tasks SET assignee_id = ? WHERE assignee_id = ?').run(keepId, mergeId)
    // Состав шаблона мог содержать обе записи – тогда останется одна.
    db.prepare(
      `DELETE FROM template_participants
       WHERE person_id = @mergeId
         AND EXISTS (
           SELECT 1 FROM template_participants other
           WHERE other.template_id = template_participants.template_id
             AND other.person_id = @keepId
             AND other.role = template_participants.role
         )`
    ).run({ keepId, mergeId })
    db.prepare('UPDATE template_participants SET person_id = ? WHERE person_id = ?').run(
      keepId,
      mergeId
    )
    db.prepare('DELETE FROM people WHERE id = ?').run(mergeId)
  })()

  const result = getPerson(keepId)
  if (!result) throw new Error('Запись не найдена после объединения')
  return result
}

/** Сколько записей ссылается на человека. Показывается перед удалением. */
export interface PersonUsage {
  protocols: number
  tasks: number
  templates: number
}

export function personUsage(id: string): PersonUsage {
  const db = ctx().db
  const one = (sql: string): number => (db.prepare(sql).get(id) as { count: number }).count

  return {
    protocols: one(
      'SELECT COUNT(DISTINCT protocol_id) AS count FROM protocol_participants WHERE person_id = ?'
    ),
    tasks: one('SELECT COUNT(*) AS count FROM tasks WHERE assignee_id = ?'),
    templates: one(
      'SELECT COUNT(DISTINCT template_id) AS count FROM template_participants WHERE person_id = ?'
    )
  }
}

/**
 * Удаление человека из справочника.
 *
 * Протоколы остаются целыми: имя и должность участника хранятся снимком на
 * день совещания, а ссылка на справочник по внешнему ключу становится пустой.
 * Из состава шаблонов запись убирается совсем – туда подставлять уже некого.
 */
export function deletePerson(id: string): void {
  const db = ctx().db
  const person = getPerson(id)
  if (!person) throw new Error('Человек не найден')
  db.prepare('DELETE FROM people WHERE id = ?').run(id)
}

/**
 * Подбор по фамилии для автоподстановки в редакторе.
 * Ищет по началу фамилии и по началу имени.
 */
export function suggestPeople(query: string, limit = 8): Person[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return []
  const rows = ctx()
    .db.prepare(
      `${SELECT}
       WHERE p.active = 1
         AND (ru_lower(p.last_name) LIKE @prefix OR ru_lower(p.first_name) LIKE @prefix)
       ORDER BY p.last_name
       LIMIT @limit`
    )
    .all({ prefix: `${trimmed}%`, limit }) as PersonRow[]
  return rows.map(toPerson)
}
