import type { ParsedParticipantLine } from './types'

/**
 * Разбор списка участников, вставленного текстом из письма или файла.
 * Никакого ИИ: правила и ничего кроме правил. Разбор ничего не записывает –
 * он возвращает предложение, которое человек подтверждает построчно,
 * как и разбор блока РЕШИЛИ.
 *
 * Понимаются привычные виды записи:
 *   Иванов И.И., начальник отдела
 *   Иванов Иван Иванович - начальник отдела
 *   И.И. Иванов
 *   Иванов И. И.
 * с нумерацией «1.», «1)», маркером «-» и любым числом лишних пробелов.
 */

/** Нумерация и маркеры в начале строки. */
const MARKER = /^\s*(?:\d+\s*[.)]|[-–—•*·])\s*/

/** Разделители между человеком и должностью. Запятая – последняя надежда. */
const SEPARATORS = [' - ', ' – ', ' — ', ' -- ', ', ', ',']

const SURNAME = /^[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?$/
const NAME_WORD = /^[А-ЯЁ][а-яё]+$/
/** «И.И.», «И. И.», «И.» – инициалы одним куском. */
const INITIALS = /^(?:[А-ЯЁ]\.\s*){1,2}$/

function cleanup(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/**
 * ИВАНОВ, набранный прописными, – это Иванов. Списки из писем часто приходят
 * именно так, и оставлять их в верхнем регистре нельзя: имя попадёт в
 * протокол как есть.
 */
function normalizeWord(word: string): string {
  if (!/^[А-ЯЁ-]{2,}$/.test(word)) return word
  return word
    .split('-')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join('-')
}

/** Буквы инициалов из «И.И.» или «И. И.». */
function initialsOf(chunk: string): string[] {
  return (chunk.match(/[А-ЯЁ]/g) ?? []).slice(0, 2)
}

function line(
  source: string,
  parts: Partial<Omit<ParsedParticipantLine, 'source'>>
): ParsedParticipantLine {
  return {
    source,
    lastName: '',
    firstName: '',
    middleName: '',
    initials: [],
    position: '',
    problem: '',
    ...parts
  }
}

/**
 * Отделяет должность от человека. Разбор идёт по первому разделителю, за
 * которым остаётся хоть что-то: «Иванов И.И., начальник отдела, к.т.н.» –
 * это человек и должность целиком, а не три части.
 */
function splitPosition(value: string): { name: string; position: string } {
  for (const separator of SEPARATORS) {
    const at = value.indexOf(separator)
    if (at <= 0) continue
    const name = cleanup(value.slice(0, at))
    const position = cleanup(value.slice(at + separator.length))
    if (name && position) return { name, position }
  }
  return { name: value, position: '' }
}

/** Разбор одной строки. Пустая строка возвращает null и в список не попадает. */
export function parseParticipantLine(raw: string): ParsedParticipantLine | null {
  const source = raw.trim()
  if (!source) return null

  const withoutMarker = cleanup(source.replace(MARKER, ''))
  if (!withoutMarker) return null

  if (withoutMarker.endsWith(':')) {
    return line(source, { problem: 'похоже на заголовок списка, а не на человека' })
  }

  const { name, position } = splitPosition(withoutMarker)
  const words = name.split(' ').filter(Boolean).map(normalizeWord)
  if (words.length === 0) return line(source, { problem: 'в строке нет фамилии' })

  if (!/[А-ЯЁа-яё]/.test(name)) {
    return line(source, { problem: 'фамилия записана не кириллицей' })
  }

  // «И.И. Иванов» и «И. И. Иванов»: инициалы стоят перед фамилией.
  const leading = words.slice(0, words.length - 1).join(' ')
  const last = words[words.length - 1] ?? ''
  if (words.length >= 2 && INITIALS.test(leading) && SURNAME.test(last)) {
    return line(source, { lastName: last, initials: initialsOf(leading), position })
  }

  const first = words[0] ?? ''
  if (!SURNAME.test(first)) {
    return line(source, { problem: 'первое слово не похоже на фамилию' })
  }

  const rest = words.slice(1).join(' ')

  // «Иванов И.И.», «Иванов И. И.», «Иванов И.»
  if (rest && INITIALS.test(rest)) {
    return line(source, { lastName: first, initials: initialsOf(rest), position })
  }

  // «Иванов Иван Иванович», «Иванов Иван»
  const nameWords = words.slice(1)
  if (
    nameWords.length > 0 &&
    nameWords.length <= 2 &&
    nameWords.every((word) => NAME_WORD.test(word))
  ) {
    return line(source, {
      lastName: first,
      firstName: nameWords[0] ?? '',
      middleName: nameWords[1] ?? '',
      position
    })
  }

  // Одна фамилия без имени – этого достаточно, чтобы поискать в справочнике.
  if (words.length === 1) return line(source, { lastName: first, position })

  return line(source, { problem: 'не удалось понять, где имя, а где должность' })
}

/** Разбор всего вставленного текста. Пустые строки просто пропускаются. */
export function parseParticipantsList(text: string): ParsedParticipantLine[] {
  return text
    .split(/\r?\n/)
    .map((raw) => parseParticipantLine(raw))
    .filter((item): item is ParsedParticipantLine => item !== null)
}

/** «Иванов И.И.» – как разобранная строка выглядит в предпросмотре. */
export function parsedName(item: ParsedParticipantLine): string {
  const initials = item.initials.length
    ? item.initials.map((letter) => `${letter}.`).join('')
    : [item.firstName.charAt(0), item.middleName.charAt(0)]
        .filter(Boolean)
        .map((letter) => `${letter.toUpperCase()}.`)
        .join('')
  return initials ? `${item.lastName} ${initials}` : item.lastName
}
