import type { ParsedTask, Person } from '../../shared/types'
import { addDays, endOfMonth, fromIso, makeIso } from '../../shared/dates'

/**
 * Разбор блока РЕШИЛИ на поручения. Никакого ИИ: только правила.
 *
 * Разбор ничего не записывает в базу. Он возвращает предложение, которое
 * пользователь подтверждает, правит или отклоняет. Поэтому парсер обязан
 * честно признаваться, когда не уверен, а не угадывать.
 */

/** Окончания, которые отрезаются при сравнении фамилий. Длинные – первыми. */
const CASE_ENDINGS = [
  'ому',
  'ему',
  'ого',
  'его',
  'ой',
  'ей',
  'ым',
  'им',
  'ий',
  'ый',
  'ая',
  'ых',
  'а',
  'я',
  'у',
  'ю',
  'е',
  'ы',
  'и'
]

const MONTHS: Record<string, number> = {
  январ: 1,
  феврал: 2,
  март: 3,
  апрел: 4,
  ма: 5,
  июн: 6,
  июл: 7,
  август: 8,
  сентябр: 9,
  октябр: 10,
  ноябр: 11,
  декабр: 12
}

/**
 * Основа фамилии для сравнения. «Малыгиной» и «Малыгина» дают «малыгин»,
 * «Павлюченко» не меняется – несклоняемые фамилии трогать нельзя.
 */
export function surnameBase(surname: string): string {
  const lower = surname.toLowerCase().replace(/ё/g, 'е')
  for (const ending of CASE_ENDINGS) {
    if (lower.length - ending.length >= 4 && lower.endsWith(ending)) {
      return lower.slice(0, lower.length - ending.length)
    }
  }
  return lower
}

interface NameMention {
  /** Как записано в тексте: «Малыгиной М.В.». */
  surface: string
  surname: string
  initials: string[]
  start: number
  end: number
}

/** Фамилия с инициалами: «Малыгиной М.В.», «Иванову С.В.», «Победину И.». */
const NAME_PATTERN = /([А-ЯЁ][а-яё]{2,})\s+([А-ЯЁ])\.\s*(?:([А-ЯЁ])\.)?/g

export function findNames(text: string): NameMention[] {
  const found: NameMention[] = []
  NAME_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = NAME_PATTERN.exec(text)) !== null) {
    found.push({
      surface: match[0],
      surname: match[1] ?? '',
      initials: [match[2], match[3]].filter((value): value is string => !!value),
      start: match.index,
      end: match.index + match[0].length
    })
  }
  return found
}

interface MatchResult {
  person: Person | null
  reason: string
}

/**
 * Сопоставление со справочником: сравниваем основы фамилий, потом инициалы.
 * Ноль или больше одного совпадения – исполнитель остаётся пустым.
 */
export function matchPerson(mention: NameMention, people: Person[]): MatchResult {
  const base = surnameBase(mention.surname)
  const bySurname = people.filter((person) => surnameBase(person.lastName) === base)

  if (bySurname.length === 0) {
    return { person: null, reason: `«${mention.surname}» нет в справочнике, уточните исполнителя` }
  }

  const byInitials = bySurname.filter((person) => {
    const first = person.firstName.charAt(0).toUpperCase()
    const middle = person.middleName.charAt(0).toUpperCase()
    if (mention.initials[0] && mention.initials[0].toUpperCase() !== first) return false
    if (mention.initials[1] && mention.initials[1].toUpperCase() !== middle) return false
    return true
  })

  const candidates = byInitials.length > 0 ? byInitials : bySurname
  if (candidates.length === 1) return { person: candidates[0] ?? null, reason: '' }

  return {
    person: null,
    reason: `под «${mention.surname}» подходит несколько человек, уточните исполнителя`
  }
}

interface DueMatch {
  date: string | null
  start: number
  end: number
  /** Срок написан, но разобрать его не удалось. */
  unclear: boolean
}

/**
 * Срок поручения. Относительные сроки считаются от даты протокола –
 * «в течение 10 дней» на совещании 30.01.2017 это 09.02.2017.
 */
export function findDue(text: string, protocolDate: string): DueMatch | null {
  // до 01.02.2017 / в срок до 01.02.2017 / до 15.03
  const numeric = /(?:в\s+срок\s+)?до\s+(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/i.exec(text)
  if (numeric) {
    const day = Number(numeric[1])
    const month = Number(numeric[2])
    const year = resolveYear(numeric[3], protocolDate, month, day)
    const iso = makeIso(year, month, day)
    return {
      date: iso,
      start: numeric.index,
      end: numeric.index + numeric[0].length,
      unclear: iso === null
    }
  }

  // до 1 февраля 2017 г. / в срок до 1 февраля
  const verbal = /(?:в\s+срок\s+)?до\s+(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?(?:\s*г\.?)?/i.exec(text)
  if (verbal) {
    const day = Number(verbal[1])
    const month = monthByName(verbal[2] ?? '')
    if (month !== null) {
      const year = resolveYear(verbal[3], protocolDate, month, day)
      const iso = makeIso(year, month, day)
      return {
        date: iso,
        start: verbal.index,
        end: verbal.index + verbal[0].length,
        unclear: iso === null
      }
    }
  }

  // в течение 10 дней / в течение месяца
  const within = /в\s+течение\s+(\d{1,3})\s+(дн|кален)[а-яё]*/i.exec(text)
  if (within) {
    const days = Number(within[1])
    return {
      date: addDays(protocolDate, days),
      start: within.index,
      end: within.index + within[0].length,
      unclear: false
    }
  }

  // до конца месяца / до конца текущего месяца
  const monthEnd = /до\s+конца\s+(?:текущего\s+)?месяца/i.exec(text)
  if (monthEnd) {
    return {
      date: endOfMonth(protocolDate),
      start: monthEnd.index,
      end: monthEnd.index + monthEnd[0].length,
      unclear: false
    }
  }

  return null
}

function monthByName(word: string): number | null {
  const lower = word.toLowerCase().replace(/ё/g, 'е')
  for (const [stem, month] of Object.entries(MONTHS)) {
    if (lower.startsWith(stem)) return month
  }
  return null
}

/**
 * Год для срока без года. Берётся год протокола, но если дата уже прошла
 * относительно совещания, значит имелся в виду следующий год.
 */
function resolveYear(
  raw: string | undefined,
  protocolDate: string,
  month: number,
  day: number
): number {
  if (raw) {
    const value = Number(raw)
    return value < 100 ? 2000 + value : value
  }
  const base = fromIso(protocolDate)
  const year = base.getUTCFullYear()
  const candidate = makeIso(year, month, day)
  if (candidate && candidate < protocolDate) return year + 1
  return year
}

/* ── Разбиение на пункты ─────────────────────────────────────────────────── */

export interface DecidedItem {
  number: string
  text: string
}

/**
 * Нумерованные пункты разбиваются по номерам, ненумерованный текст –
 * по абзацам. Номер пункта сохраняется: он нужен в выписке.
 */
export function splitDecided(text: string): DecidedItem[] {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  const marker = /(?:^|\n)\s*(\d{1,2})[.)]\s+/g
  const positions: { number: string; start: number; contentStart: number }[] = []
  let match: RegExpExecArray | null
  while ((match = marker.exec(normalized)) !== null) {
    positions.push({
      number: match[1] ?? '',
      start: match.index,
      contentStart: match.index + match[0].length
    })
  }

  if (positions.length > 0) {
    return positions.map((position, index) => {
      const end = positions[index + 1]?.start ?? normalized.length
      return {
        number: position.number,
        text: normalized.slice(position.contentStart, end).trim()
      }
    })
  }

  return normalized
    .split(/\n\s*\n|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => ({ number: String(index + 1), text: line }))
}

/* ── Сборка предложения ──────────────────────────────────────────────────── */

/** Убирает из текста упоминание исполнителя и срок, чистит края. */
function buildText(source: string, cuts: { start: number; end: number }[]): string {
  let result = source
  for (const cut of [...cuts].sort((left, right) => right.start - left.start)) {
    result = result.slice(0, cut.start) + ' ' + result.slice(cut.end)
  }
  result = result
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s,;:––-]+/, '')
    // Текст поручения – не предложение, а формулировка задания:
    // завершающая точка после вырезанного срока только мешает.
    .replace(/[\s,;:.]+$/, '')
    .trim()
  if (!result) return result
  return result.charAt(0).toUpperCase() + result.slice(1)
}

/**
 * Главная функция. На вход – текст блока РЕШИЛИ, дата протокола и справочник.
 * На выход – предложенные поручения. Пункт без исполнителя и без срока
 * поручением не считается: «Принять к сведению приказ...» это констатация.
 */
export function parseDecided(text: string, protocolDate: string, people: Person[]): ParsedTask[] {
  const proposals: ParsedTask[] = []

  for (const item of splitDecided(text)) {
    const names = findNames(item.text)
    const due = findDue(item.text, protocolDate)

    // Ни исполнителя, ни срока – это не поручение.
    if (names.length === 0 && !due) continue

    const dueCut = due ? [{ start: due.start, end: due.end }] : []

    if (names.length === 0) {
      proposals.push({
        itemNumber: item.number,
        text: buildText(item.text, dueCut),
        assigneeId: null,
        assigneeName: '',
        dueDate: due?.date ?? null,
        needsReview: true,
        reviewReason: 'исполнитель не указан, уточните'
      })
      continue
    }

    // Несколько фамилий в одном пункте – по поручению на каждого.
    for (const mention of names) {
      const matched = matchPerson(mention, people)
      const cuts = [{ start: mention.start, end: mention.end }, ...dueCut]
      const reasons: string[] = []
      if (matched.reason) reasons.push(matched.reason)
      if (!due) reasons.push('срок не указан')
      else if (due.unclear) reasons.push('срок написан неразборчиво')

      proposals.push({
        itemNumber: item.number,
        text: buildText(item.text, cuts),
        assigneeId: matched.person?.id ?? null,
        assigneeName: matched.person ? personLabel(matched.person) : mention.surface.trim(),
        dueDate: due?.date ?? null,
        needsReview: matched.person === null,
        reviewReason: reasons.join('; ')
      })
    }
  }

  return proposals
}

function personLabel(person: Person): string {
  const initials = [person.firstName.charAt(0), person.middleName.charAt(0)]
    .filter(Boolean)
    .map((letter) => `${letter}.`)
    .join('')
  return initials ? `${person.lastName} ${initials}` : person.lastName
}
