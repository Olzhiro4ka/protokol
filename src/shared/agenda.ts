import type { PersonRef, SpokePerson } from './types'

/**
 * Сборка текста вопроса повестки. Одни и те же функции используют лист на
 * экране, выгрузка в Word и поисковый индекс: расходиться им нельзя.
 */

/** «Докладчик - М.В. Малыгина» или «Докладчики - М.В. Малыгина, И.М. Победин». */
export function speakersLine(speakers: PersonRef[]): string {
  const names = speakers.map((person) => person.name.trim()).filter(Boolean)
  if (names.length === 0) return ''
  const label = names.length === 1 ? 'Докладчик' : 'Докладчики'
  return `${label} - ${names.join(', ')}`
}

/**
 * Абзацы блока ВЫСТУПИЛИ.
 *
 * Первым идёт общий абзац: выступившие, за которыми не записана отдельная
 * реплика, и свободный текст блока. Дальше – по абзацу на каждого, у кого
 * реплика записана отдельно: «И.Ю. Павлюченко. Предложено ...».
 */
export function spokeParagraphs(spokePeople: SpokePerson[], spoke: string): string[] {
  const shared = spokePeople
    .filter((person) => !person.text.trim())
    .map((person) => person.name.trim())
    .filter(Boolean)
  const general = spoke.trim()

  const paragraphs: string[] = []
  if (shared.length > 0) {
    const names = `${shared.join(', ')}.`
    paragraphs.push(general ? `${names} ${general}` : names)
  } else if (general) {
    paragraphs.push(general)
  }

  for (const person of spokePeople) {
    const text = person.text.trim()
    if (!text) continue
    const name = person.name.trim()
    paragraphs.push(name ? `${name}. ${text}` : text)
  }

  return paragraphs
    .flatMap((paragraph) => paragraph.split('\n'))
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

/** Тот же блок одним текстом – для поискового индекса. */
export function spokeText(spokePeople: SpokePerson[], spoke: string): string {
  return spokeParagraphs(spokePeople, spoke).join('\n')
}
