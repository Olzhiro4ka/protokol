import type { Phrase, PhraseKind } from '../../../shared/types'
import { nowStamp } from '../../../shared/dates'
import { ctx, uuid } from '../context'
import { MIGRATIONS } from '../migrations'

/**
 * Типовые формулировки. Подсказка – это выборка по префиксу из таблицы,
 * отсортированная по частоте: никакой языковой модели здесь нет и не будет.
 *
 * Пополняется набор сам: начала абзацев, которые встречаются в базе чаще
 * порога, становятся подсказками. Пороги собраны здесь, а не размазаны
 * по запросам.
 */

/** Короче этого запоминать нечего: «Принять» подсказкой не будет. */
export const MIN_PHRASE_LENGTH = 15
/** Длиннее – это уже не формулировка, а целый абзац. */
export const MAX_PHRASE_LENGTH = 80
/** «Встретившиеся более трёх раз» – значит начиная с четвёртого. */
export const MIN_REPEATS = 3
/** Сколько подсказок показывать. */
export const SUGGEST_LIMIT = 5
/** С какого числа введённых символов подсказка появляется. */
export const MIN_PREFIX = 3

interface PhraseRow {
  id: string
  text: string
  kind: PhraseKind
  uses: number
}

/** Где искать повторы для каждого вида формулировки. */
const SOURCE: Record<PhraseKind, { table: string; column: string }> = {
  listened: { table: 'agenda_items', column: 'listened' },
  decided: { table: 'agenda_items', column: 'decided' },
  task: { table: 'tasks', column: 'text' }
}

export function listPhrases(): Phrase[] {
  return ctx()
    .db.prepare('SELECT id, text, kind, uses FROM phrases ORDER BY kind, ru_lower(text)')
    .all() as PhraseRow[]
}

/**
 * Подсказки по началу набранного. Сравнение без учёта регистра: человек
 * набирает «приня», а формулировка записана с прописной.
 */
export function suggestPhrases(kind: PhraseKind, prefix: string, limit = SUGGEST_LIMIT): Phrase[] {
  const start = prefix.trim()
  if (start.length < MIN_PREFIX) return []

  return ctx()
    .db.prepare(
      `SELECT id, text, kind, uses FROM phrases
       WHERE kind = @kind AND ru_lower(text) LIKE ru_lower(@prefix) || '%'
         AND ru_lower(text) <> ru_lower(@prefix)
       ORDER BY uses DESC, length(text), ru_lower(text)
       LIMIT @limit`
    )
    .all({ kind, prefix: start, limit }) as PhraseRow[]
}

export function savePhrase(input: { id: string | null; text: string; kind: PhraseKind }): Phrase {
  const db = ctx().db
  const text = input.text.trim()
  if (!text) throw new Error('Формулировка не может быть пустой')

  const id = input.id ?? uuid()
  const stamp = nowStamp()

  if (input.id) {
    db.prepare(
      'UPDATE phrases SET text = @text, kind = @kind, updated_at = @stamp WHERE id = @id'
    ).run({ id, text, kind: input.kind, stamp })
  } else {
    db.prepare(
      `INSERT INTO phrases (id, text, kind, uses, updated_at)
       VALUES (@id, @text, @kind, 0, @stamp)
       ON CONFLICT (kind, text) DO UPDATE SET updated_at = @stamp`
    ).run({ id, text, kind: input.kind, stamp })
  }

  const saved = db
    .prepare('SELECT id, text, kind, uses FROM phrases WHERE kind = ? AND text = ?')
    .get(input.kind, text) as PhraseRow | undefined
  if (!saved) throw new Error('Формулировка не сохранилась')
  return saved
}

export function deletePhrase(id: string): void {
  ctx().db.prepare('DELETE FROM phrases WHERE id = ?').run(id)
}

/**
 * Возврат к исходному набору. Строки берутся из той же миграции, что создала
 * таблицу: второго списка формулировок в коде нет, расходиться нечему.
 */
export function resetPhrases(): number {
  const migration = MIGRATIONS.find((item) => item.name === '006_phrases')
  if (!migration) throw new Error('Исходный набор формулировок не найден')
  const inserts = migration.sql.slice(migration.sql.indexOf('INSERT INTO phrases'))

  const db = ctx().db
  db.transaction(() => {
    db.prepare('DELETE FROM phrases').run()
    db.exec(inserts)
  })()

  return (db.prepare('SELECT COUNT(*) AS count FROM phrases').get() as { count: number }).count
}

/* ── Пополнение ──────────────────────────────────────────────────────────── */

/**
 * Начала абзацев: первое предложение или первые MAX_PHRASE_LENGTH символов.
 * Нумерация пунктов РЕШИЛИ отбрасывается – «2. Малыгиной М.В. ...» и
 * «5. Малыгиной М.В. ...» это одно и то же начало.
 */
export function phraseCandidates(text: string): string[] {
  const found: string[] = []
  for (const paragraph of text.split(/\n+/)) {
    const clean = paragraph
      .replace(/^\s*\d+[.)]\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!clean) continue

    const sentence = /^[^.;!?]+[.;!?]?/.exec(clean)?.[0]?.trim() ?? clean
    const candidate = (
      sentence.length <= MAX_PHRASE_LENGTH ? sentence : clean.slice(0, MAX_PHRASE_LENGTH)
    ).trim()
    if (candidate.length < MIN_PHRASE_LENGTH) continue
    found.push(candidate)
  }
  return found
}

/** Сколько раз такое начало уже встречается в базе. */
function repeats(kind: PhraseKind, candidate: string): number {
  const source = SOURCE[kind]
  const row = ctx()
    .db.prepare(
      `SELECT COUNT(*) AS count FROM ${source.table}
       WHERE instr(ru_lower(${source.column}), ru_lower(@text)) > 0`
    )
    .get({ text: candidate }) as { count: number }
  return row.count
}

/**
 * Запоминает формулировки протокола: то, что человек пишет из раза в раз,
 * должно подсказываться. Редкое не запоминается – набор подсказок, в котором
 * лежит всё подряд, бесполезен.
 */
export function learnFromProtocol(protocolId: string): void {
  const db = ctx().db
  const items = db
    .prepare('SELECT listened, decided FROM agenda_items WHERE protocol_id = ?')
    .all(protocolId) as { listened: string; decided: string }[]
  const tasks = db.prepare('SELECT text FROM tasks WHERE protocol_id = ?').all(protocolId) as {
    text: string
  }[]

  const byKind: Record<PhraseKind, string[]> = {
    listened: items.flatMap((item) => phraseCandidates(item.listened ?? '')),
    decided: items.flatMap((item) => phraseCandidates(item.decided ?? '')),
    task: tasks.flatMap((task) => phraseCandidates(task.text ?? ''))
  }

  const stamp = nowStamp()
  for (const kind of Object.keys(byKind) as PhraseKind[]) {
    for (const candidate of new Set(byKind[kind])) {
      const count = repeats(kind, candidate)
      if (count <= MIN_REPEATS) continue
      db.prepare(
        `INSERT INTO phrases (id, text, kind, uses, updated_at)
         VALUES (@id, @text, @kind, @uses, @stamp)
         ON CONFLICT (kind, text) DO UPDATE SET uses = @uses, updated_at = @stamp`
      ).run({ id: uuid(), text: candidate, kind, uses: count, stamp })
    }
  }
}
