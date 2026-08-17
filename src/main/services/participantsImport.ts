import type { ParsedParticipantLine, ParticipantSuggestion, Person } from '../../shared/types'
import { parseParticipantsList } from '../../shared/participantsList'
import { surnameBase } from './taskParser'

/**
 * Вставленный список участников, сопоставленный со справочником.
 * Как и разбор РЕШИЛИ, ничего не записывает: возвращает предложение,
 * которое человек подтверждает построчно.
 *
 * Угадывать нельзя: если под фамилию подходит несколько человек, выбирает
 * человек, а не программа.
 */

/** Буквы инициалов строки: из «И.И.» или из полного имени. */
function initialsOf(line: ParsedParticipantLine): string[] {
  if (line.initials.length > 0) return line.initials
  return [line.firstName.charAt(0), line.middleName.charAt(0)].filter(Boolean)
}

function sameLetter(left: string, right: string): boolean {
  return left.toUpperCase() === right.toUpperCase()
}

export function suggestParticipants(text: string, people: Person[]): ParticipantSuggestion[] {
  return parseParticipantsList(text).map((line): ParticipantSuggestion => {
    if (line.problem) return { line, candidates: [], personId: null }

    const base = surnameBase(line.lastName)
    const bySurname = people.filter((person) => surnameBase(person.lastName) === base)
    const initials = initialsOf(line)

    const byInitials = bySurname.filter((person) => {
      const first = initials[0]
      const middle = initials[1]
      if (first && !sameLetter(first, person.firstName.charAt(0))) return false
      if (middle && !sameLetter(middle, person.middleName.charAt(0))) return false
      return true
    })

    const candidates = byInitials.length > 0 ? byInitials : bySurname

    // Один и тот же человек считается найденным только тогда, когда сошлись и
    // фамилия, и инициалы. Однофамилец с другими инициалами – это другой
    // человек, и подставлять его молча нельзя.
    const exact =
      byInitials.length === 1
        ? byInitials[0]
        : initials.length === 0 && bySurname.length === 1
          ? bySurname[0]
          : null

    return { line, candidates, personId: exact?.id ?? null }
  })
}
