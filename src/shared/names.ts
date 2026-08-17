/**
 * Имена людей: инициалы, снимок имени для протокола и дательный падеж
 * фамилии для блока РЕШИЛИ.
 *
 * Склонение – набор правил, а не словарь и тем более не ИИ. Правила покрывают
 * обычные русские фамилии; несклоняемые (Павлюченко, Черных) остаются как есть.
 * Подстановка всегда попадает в поле ввода, где её видно и можно поправить –
 * ошибка правила стоит одной правки, а не испорченного протокола.
 */

export interface NameParts {
  lastName: string
  firstName: string
  middleName: string
}

export type Gender = 'male' | 'female'

/** «М.В.» – инициалы через точку без пробела. Пусто, если имени нет. */
export function initialsOf(person: NameParts): string {
  return [person.firstName.charAt(0), person.middleName.charAt(0)]
    .filter(Boolean)
    .map((letter) => `${letter.toUpperCase()}.`)
    .join('')
}

/** «М.В. Малыгина» – так человек пишется в составе участников и в СЛУШАЛИ. */
export function nameWithInitials(person: NameParts): string {
  const initials = initialsOf(person)
  return initials ? `${initials} ${person.lastName}` : person.lastName
}

/** «Малыгина М.В.» – так человек пишется в списках и в поле исполнителя. */
export function surnameWithInitials(person: NameParts): string {
  const initials = initialsOf(person)
  return initials ? `${person.lastName} ${initials}` : person.lastName
}

/** «Малыгиной М.В.» – так поручение адресуется в блоке РЕШИЛИ. */
export function dativeWithInitials(person: NameParts): string {
  const initials = initialsOf(person)
  const surname = dativeSurname(person.lastName, guessGender(person))
  return initials ? `${surname} ${initials}` : surname
}

/**
 * Пол по отчеству: «Владимировна» – женщина, «Владимирович» – мужчина.
 * Отчества нет – смотрим на окончание фамилии, это последняя зацепка.
 */
export function guessGender(person: NameParts): Gender {
  const middle = person.middleName.toLowerCase()
  if (middle.endsWith('на')) return 'female'
  if (middle.endsWith('ич') || middle.endsWith('оглы') || middle.endsWith('улы')) return 'male'

  const last = person.lastName.toLowerCase()
  if (/(ова|ева|ёва|ина|ына|ская|цкая|ая)$/.test(last)) return 'female'
  return 'male'
}

/** Фамилии, которые не склоняются ни в каком падеже. */
function indeclinable(lower: string): boolean {
  // -ко, -енко, -аго, -яго, -ово, -ых, -их и всё, что кончается не на -а/-я
  // и не на согласную: Дюма, Гюго, Шевченко, Черных.
  if (/(ко|аго|яго|ово|ых|их)$/.test(lower)) return true
  return /[оеиуэюы]$/.test(lower)
}

/**
 * Дательный падеж фамилии: кому. Пустая строка остаётся пустой,
 * несклоняемая фамилия возвращается без изменений.
 */
export function dativeSurname(lastName: string, gender: Gender): string {
  const surname = lastName.trim()
  if (!surname) return ''
  const lower = surname.toLowerCase()

  // Двойная фамилия склоняется по частям: Мамин-Сибиряк → Мамину-Сибиряку.
  if (surname.includes('-')) {
    return surname
      .split('-')
      .map((part) => dativeSurname(part, gender))
      .join('-')
  }

  if (indeclinable(lower)) return surname

  if (gender === 'female') {
    // Малыгина → Малыгиной: меняется только последняя буква.
    if (/(ова|ева|ёва|ина|ына)$/.test(lower)) return replaceEnd(surname, 1, 'ой')
    // Рябовская → Рябовской.
    if (/ая$/.test(lower)) return replaceEnd(surname, 2, 'ой')
    // Кваша → Кваше, Гаврилия → Гаврилии.
    if (/ия$/.test(lower)) return replaceEnd(surname, 1, 'и')
    if (/[ая]$/.test(lower)) return replaceEnd(surname, 1, 'е')
    // Женская фамилия без окончания -а/-я не склоняется: Иванов, Черных.
    return surname
  }

  // Иванов → Иванову, Малыгин → Малыгину, Победин → Победину.
  if (/(ов|ев|ёв|ин|ын)$/.test(lower)) return `${surname}у`
  // Рябовский → Рябовскому, Белый → Белому, Толстой → Толстому.
  if (/(ий|ый|ой)$/.test(lower)) return replaceEnd(surname, 2, 'ому')
  // Кваша → Кваше, Гаврилия → Гаврилии.
  if (/ия$/.test(lower)) return replaceEnd(surname, 1, 'и')
  if (/[ая]$/.test(lower)) return replaceEnd(surname, 1, 'е')
  // Оканчивается на согласную или на -ь: Павлюк → Павлюку, Гоголь → Гоголю.
  if (/ь$/.test(lower)) return replaceEnd(surname, 1, 'ю')
  return `${surname}у`
}

function replaceEnd(value: string, cut: number, ending: string): string {
  return value.slice(0, value.length - cut) + ending
}
