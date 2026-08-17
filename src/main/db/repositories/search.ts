import type {
  ProtocolStatus,
  SearchFacet,
  SearchFacets,
  SearchHit,
  SearchHitKind,
  SearchResponse,
  SearchSelection
} from '../../../shared/types'
import { SEARCH_HIT_LABEL } from '../../../shared/types'
import { spokeText } from '../../../shared/agenda'
import { stem, stemText, tokenize } from '../../services/stemmer'
import { ctx } from '../context'
import { parsePeopleJson } from './protocols'

/**
 * Поиск на FTS5 по двум столбцам: raw – как написано, stem – основы слов.
 * Запрос ищет и там, и там, поэтому «министерство» находит «министерства»,
 * а «Малыгина» находит «Малыгиной».
 *
 * Номера протоколов, фамилии участников и названия меток – короткие строки,
 * их выгоднее искать прямым сравнением, чем держать в поисковом индексе.
 */

const MARK_OPEN = '[['
const MARK_CLOSE = ']]'

/** Вес поля при ранжировании: заголовки вопросов и поручения важнее. */
const FIELD_WEIGHT: Record<SearchHitKind, number> = {
  title: 2.5,
  decided: 1.6,
  task: 2.0,
  listened: 1,
  spoke: 1,
  person: 1.2,
  number: 3,
  tag: 1.2
}

/* ── Индексация ──────────────────────────────────────────────────────────── */

export function reindexProtocol(protocolId: string): void {
  const db = ctx().db

  db.transaction(() => {
    db.prepare('DELETE FROM protocols_fts WHERE protocol_id = ?').run(protocolId)

    // Реплики выступивших лежат в JSON рядом с общим текстом блока. В индекс
    // они попадают тем же полем spoke – иначе поиск не найдёт сказанное.
    const items = (
      db
        .prepare(
          `SELECT id, title, listened, spoke, spoke_people, decided
           FROM agenda_items WHERE protocol_id = ?`
        )
        .all(protocolId) as {
        id: string
        title: string
        listened: string
        spoke: string
        spoke_people: string
        decided: string
      }[]
    ).map((item) => ({
      ...item,
      spoke: spokeText(parsePeopleJson(item.spoke_people), item.spoke)
    }))

    const insert = db.prepare(
      `INSERT INTO protocols_fts (raw, stem, protocol_id, agenda_item_id, field)
       VALUES (?, ?, ?, ?, ?)`
    )

    for (const item of items) {
      const fields: [SearchHitKind, string][] = [
        ['title', item.title],
        ['listened', item.listened],
        ['spoke', item.spoke],
        ['decided', item.decided]
      ]
      for (const [field, text] of fields) {
        if (!text.trim()) continue
        insert.run(text, stemText(text), protocolId, item.id, field)
      }
    }
  })()
}

export function reindexTasksOfProtocol(protocolId: string): void {
  const db = ctx().db
  db.transaction(() => {
    db.prepare('DELETE FROM tasks_fts WHERE protocol_id = ?').run(protocolId)
    const tasks = db
      .prepare('SELECT id, text FROM tasks WHERE protocol_id = ?')
      .all(protocolId) as { id: string; text: string }[]
    const insert = db.prepare(
      'INSERT INTO tasks_fts (raw, stem, task_id, protocol_id) VALUES (?, ?, ?, ?)'
    )
    for (const task of tasks) {
      if (!task.text.trim()) continue
      insert.run(task.text, stemText(task.text), task.id, protocolId)
    }
  })()
}

/** Полная переиндексация – после восстановления из копии или импорта. */
export function reindexAll(): void {
  const db = ctx().db
  db.prepare('DELETE FROM protocols_fts').run()
  db.prepare('DELETE FROM tasks_fts').run()
  const ids = db.prepare('SELECT id FROM protocols').all() as { id: string }[]
  for (const row of ids) {
    reindexProtocol(row.id)
    reindexTasksOfProtocol(row.id)
  }
}

/* ── Запрос ──────────────────────────────────────────────────────────────── */

/**
 * Превращает запрос пользователя в выражение FTS5. Каждое слово ищется
 * с хвостовой звёздочкой и по исходной форме, и по основе.
 */
export function buildMatch(query: string): string | null {
  const tokens = tokenize(query)
  if (tokens.length === 0) return null

  return tokens
    .map((token) => {
      const base = stem(token)
      const raw = `raw : "${token}" *`
      const stemmed = `stem : "${base}" *`
      return `(${raw} OR ${stemmed})`
    })
    .join(' AND ')
}

interface RawHit {
  protocol_id: string
  field: SearchHitKind
  snippet: string
  score: number
}

export function search(query: string, selection: SearchSelection = {}): SearchResponse {
  const db = ctx().db
  const match = buildMatch(query)
  if (!match) {
    return { hits: [], facets: emptyFacets(), totalHits: 0, totalProtocols: 0 }
  }

  const hits: RawHit[] = []

  // Тексты протоколов.
  const textRows = db
    .prepare(
      `SELECT protocol_id, field,
              snippet(protocols_fts, 0, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 14) AS snippet,
              bm25(protocols_fts, 1.0, 0.4) AS rank
       FROM protocols_fts WHERE protocols_fts MATCH ?`
    )
    .all(match) as { protocol_id: string; field: SearchHitKind; snippet: string; rank: number }[]

  for (const row of textRows) {
    hits.push({
      protocol_id: row.protocol_id,
      field: row.field,
      snippet: row.snippet,
      // bm25 в SQLite отрицательный, чем меньше – тем лучше. Приводим к росту.
      score: -row.rank * (FIELD_WEIGHT[row.field] ?? 1)
    })
  }

  // Тексты поручений.
  const taskRows = db
    .prepare(
      `SELECT protocol_id,
              snippet(tasks_fts, 0, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 14) AS snippet,
              bm25(tasks_fts, 1.0, 0.4) AS rank
       FROM tasks_fts WHERE tasks_fts MATCH ?`
    )
    .all(match) as { protocol_id: string; snippet: string; rank: number }[]

  for (const row of taskRows) {
    hits.push({
      protocol_id: row.protocol_id,
      field: 'task',
      snippet: row.snippet,
      score: -row.rank * FIELD_WEIGHT.task
    })
  }

  hits.push(...matchNumbers(query), ...matchPeople(query), ...matchTags(query))

  return assemble(hits, selection)
}

/** Номер протокола ищется по подстроке: «1/ГД» короче любого слова. */
function matchNumbers(query: string): RawHit[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return []
  const rows = ctx()
    .db.prepare('SELECT id, number FROM protocols WHERE ru_lower(number) LIKE ?')
    .all(`%${trimmed}%`) as { id: string; number: string }[]
  return rows.map((row) => ({
    protocol_id: row.id,
    field: 'number' as const,
    snippet: highlightSubstring(`№ ${row.number}`, trimmed),
    score: FIELD_WEIGHT.number
  }))
}

/** Фамилии участников – по основе слова, чтобы «Малыгина» нашла «Малыгиной». */
function matchPeople(query: string): RawHit[] {
  const tokens = tokenize(query)
  if (tokens.length === 0) return []
  const stems = tokens.map((token) => stem(token))

  const rows = ctx()
    .db.prepare(
      `SELECT DISTINCT pp.protocol_id, pp.name_snapshot, pp.position_snapshot
       FROM protocol_participants pp`
    )
    .all() as { protocol_id: string; name_snapshot: string; position_snapshot: string }[]

  const found: RawHit[] = []
  for (const row of rows) {
    const nameStems = tokenize(row.name_snapshot).map((token) => stem(token))
    if (!stems.some((needle) => nameStems.some((word) => word.startsWith(needle)))) continue
    const label = row.position_snapshot
      ? `${row.name_snapshot}, ${row.position_snapshot}`
      : row.name_snapshot
    found.push({
      protocol_id: row.protocol_id,
      field: 'person',
      snippet: highlightSubstring(label, tokens[0] ?? ''),
      score: FIELD_WEIGHT.person
    })
  }
  return found
}

function matchTags(query: string): RawHit[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return []
  const rows = ctx()
    .db.prepare(
      `SELECT pt.protocol_id, t.name FROM protocol_tags pt
       JOIN tags t ON t.id = pt.tag_id
       WHERE ru_lower(t.name) LIKE ?`
    )
    .all(`%${trimmed}%`) as { protocol_id: string; name: string }[]
  return rows.map((row) => ({
    protocol_id: row.protocol_id,
    field: 'tag' as const,
    snippet: highlightSubstring(`метка «${row.name}»`, trimmed),
    score: FIELD_WEIGHT.tag
  }))
}

function highlightSubstring(text: string, needle: string): string {
  if (!needle) return text
  const index = text.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0) return text
  return (
    text.slice(0, index) +
    MARK_OPEN +
    text.slice(index, index + needle.length) +
    MARK_CLOSE +
    text.slice(index + needle.length)
  )
}

/* ── Сборка ответа и фасеты ──────────────────────────────────────────────── */

interface ProtocolMeta {
  id: string
  number: string
  date: string
  meetingTypeName: string
  status: ProtocolStatus
}

function assemble(rawHits: RawHit[], selection: SearchSelection): SearchResponse {
  const db = ctx().db
  const ids = [...new Set(rawHits.map((hit) => hit.protocol_id))]
  if (ids.length === 0) {
    return { hits: [], facets: emptyFacets(), totalHits: 0, totalProtocols: 0 }
  }

  const placeholders = ids.map(() => '?').join(', ')
  const metaRows = db
    .prepare(
      `SELECT id, number, date, meeting_type_name, status FROM protocols WHERE id IN (${placeholders})`
    )
    .all(...ids) as {
    id: string
    number: string
    date: string
    meeting_type_name: string
    status: ProtocolStatus
  }[]

  const meta = new Map<string, ProtocolMeta>(
    metaRows.map((row) => [
      row.id,
      {
        id: row.id,
        number: row.number,
        date: row.date,
        meetingTypeName: row.meeting_type_name,
        status: row.status
      }
    ])
  )

  const participants = new Map<string, { id: string; name: string }[]>()
  const participantRows = db
    .prepare(
      `SELECT protocol_id, person_id, name_snapshot FROM protocol_participants
       WHERE protocol_id IN (${placeholders}) AND person_id IS NOT NULL`
    )
    .all(...ids) as { protocol_id: string; person_id: string; name_snapshot: string }[]
  for (const row of participantRows) {
    const list = participants.get(row.protocol_id) ?? []
    list.push({ id: row.person_id, name: row.name_snapshot })
    participants.set(row.protocol_id, list)
  }

  const tags = new Map<string, { id: string; name: string }[]>()
  const tagRows = db
    .prepare(
      `SELECT pt.protocol_id, t.id, t.name FROM protocol_tags pt
       JOIN tags t ON t.id = pt.tag_id WHERE pt.protocol_id IN (${placeholders})`
    )
    .all(...ids) as { protocol_id: string; id: string; name: string }[]
  for (const row of tagRows) {
    const list = tags.get(row.protocol_id) ?? []
    list.push({ id: row.id, name: row.name })
    tags.set(row.protocol_id, list)
  }

  const all: SearchHit[] = rawHits.flatMap((hit) => {
    const info = meta.get(hit.protocol_id)
    if (!info) return []
    return [
      {
        protocolId: info.id,
        protocolNumber: info.number,
        protocolDate: info.date,
        meetingTypeName: info.meetingTypeName,
        kind: hit.field,
        snippet: hit.snippet,
        score: hit.score
      }
    ]
  })

  // Фасеты считаются по всему набору совпадений, до применения выбора,
  // иначе выбранный фильтр обнулял бы собственный счётчик.
  const facets = buildFacets(all, meta, participants, tags)

  const filtered = all.filter((hit) => {
    const info = meta.get(hit.protocolId)
    if (!info) return false
    if (selection.kind?.length && !selection.kind.includes(hit.kind)) return false
    if (selection.year?.length && !selection.year.includes(info.date.slice(0, 4))) return false
    if (selection.status?.length && !selection.status.includes(info.status)) return false
    if (selection.personId?.length) {
      const list = participants.get(hit.protocolId) ?? []
      if (!list.some((person) => selection.personId?.includes(person.id))) return false
    }
    if (selection.tagId?.length) {
      const list = tags.get(hit.protocolId) ?? []
      if (!list.some((tag) => selection.tagId?.includes(tag.id))) return false
    }
    return true
  })

  filtered.sort((left, right) => right.score - left.score)

  return {
    hits: filtered.slice(0, 200),
    facets,
    totalHits: filtered.length,
    totalProtocols: new Set(filtered.map((hit) => hit.protocolId)).size
  }
}

function buildFacets(
  hits: SearchHit[],
  meta: Map<string, ProtocolMeta>,
  participants: Map<string, { id: string; name: string }[]>,
  tags: Map<string, { id: string; name: string }[]>
): SearchFacets {
  const kind = new Map<string, number>()
  const year = new Map<string, number>()
  const person = new Map<string, { name: string; count: number }>()
  const tag = new Map<string, { name: string; count: number }>()
  const status = new Map<string, number>()

  const seenPerson = new Set<string>()
  const seenTag = new Set<string>()

  for (const hit of hits) {
    kind.set(hit.kind, (kind.get(hit.kind) ?? 0) + 1)
    const info = meta.get(hit.protocolId)
    if (!info) continue
    const yearKey = info.date.slice(0, 4)
    year.set(yearKey, (year.get(yearKey) ?? 0) + 1)
    status.set(info.status, (status.get(info.status) ?? 0) + 1)

    for (const item of participants.get(hit.protocolId) ?? []) {
      const key = `${hit.protocolId}:${item.id}`
      if (seenPerson.has(key)) continue
      seenPerson.add(key)
      const entry = person.get(item.id) ?? { name: item.name, count: 0 }
      entry.count += 1
      person.set(item.id, entry)
    }
    for (const item of tags.get(hit.protocolId) ?? []) {
      const key = `${hit.protocolId}:${item.id}`
      if (seenTag.has(key)) continue
      seenTag.add(key)
      const entry = tag.get(item.id) ?? { name: item.name, count: 0 }
      entry.count += 1
      tag.set(item.id, entry)
    }
  }

  const byCount = (left: SearchFacet, right: SearchFacet): number => right.count - left.count

  return {
    kind: [...kind.entries()]
      .map(([key, count]) => ({ key, label: SEARCH_HIT_LABEL[key as SearchHitKind], count }))
      .sort(byCount),
    year: [...year.entries()]
      .map(([key, count]) => ({ key, label: key, count }))
      .sort((left, right) => right.key.localeCompare(left.key)),
    person: [...person.entries()]
      .map(([key, value]) => ({ key, label: value.name, count: value.count }))
      .sort(byCount),
    tag: [...tag.entries()]
      .map(([key, value]) => ({ key, label: value.name, count: value.count }))
      .sort(byCount),
    status: [...status.entries()].map(([key, count]) => ({ key, label: key, count })).sort(byCount)
  }
}

function emptyFacets(): SearchFacets {
  return { kind: [], year: [], person: [], tag: [], status: [] }
}
