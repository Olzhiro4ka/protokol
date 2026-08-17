import type { AgendaItemInput, DuplicateOptions, ParticipantInput } from '../../shared/types'
import { formatDate, today } from '../../shared/dates'
import { nameWithInitials } from '../../shared/names'
import { ctx } from '../db/context'
import { getPerson } from '../db/repositories/people'
import { createProtocol, getProtocol, listNumbersOfYear } from '../db/repositories/protocols'
import { listMeetingTypes } from '../db/repositories/dictionaries'
import { logActivity } from '../db/repositories/activity'
import { nextNumber } from './numbering'

/**
 * Создание протокола по образцу. Типовая комиссия заседает одним составом, и
 * набирать его заново каждый раз незачем.
 *
 * Состав берётся с актуальными должностями из справочника, а не со снимка
 * старого протокола: снимок описывает то совещание, а новое проводят люди в
 * их сегодняшних должностях. Старый протокол при этом не меняется ничем.
 */

/** Поручение считается невыполненным, пока его не закрыли и не отменили. */
function isOpen(status: string): boolean {
  return status !== 'done' && status !== 'cancelled'
}

/** Что и сколько будет скопировано – для диалога перед созданием. */
export function duplicateCounts(protocolId: string): {
  participants: number
  agenda: number
  openTasks: number
} {
  const source = getProtocol(protocolId)
  if (!source) throw new Error('Протокол не найден, возможно он удалён')
  return {
    participants: source.participants.length,
    agenda: source.agenda.length,
    openTasks: source.tasks.filter((task) => isOpen(task.status)).length
  }
}

export function duplicateProtocol(protocolId: string, options: DuplicateOptions): string {
  const source = getProtocol(protocolId)
  if (!source) throw new Error('Протокол не найден, возможно он удалён')

  const context = ctx()
  const date = today()
  const type = listMeetingTypes().find((item) => item.id === source.meetingTypeId) ?? null

  const participants: ParticipantInput[] = options.participants
    ? source.participants.map((person) => {
        // Должность и написание имени – сегодняшние. Если человека уже нет в
        // справочнике, остаётся снимок: другого источника про него нет.
        const current = person.personId ? getPerson(person.personId) : null
        return {
          personId: person.personId,
          role: person.role,
          name: current ? nameWithInitials(current) : person.name,
          position: current ? current.position : person.position,
          note: ''
        }
      })
    : []

  const agenda: AgendaItemInput[] = []

  if (options.agendaTitles) {
    for (const item of source.agenda) {
      agenda.push({
        id: null,
        title: item.title,
        speakers: [],
        listened: options.agendaTexts ? item.listened : '',
        spoke: options.agendaTexts ? item.spoke : '',
        spokePeople: [],
        decided: options.agendaTexts ? item.decided : ''
      })
    }
  }

  if (options.openTasks) {
    // Повестка из невыполненных поручений: обратный ход к переносу поручения.
    // Само поручение не трогаем – в новом протоколе появляется вопрос о том,
    // как оно исполняется, со ссылкой на исходный протокол.
    for (const task of source.tasks.filter((item) => isOpen(item.status))) {
      const due = task.dueDate ? `, срок ${formatDate(task.dueDate)}` : ''
      agenda.push({
        id: null,
        title: `О ходе исполнения поручения «${task.text}»`,
        speakers: [],
        listened:
          `Поручение из протокола № ${source.number} от ${formatDate(source.date)}` +
          `${task.itemNumber ? `, пункт ${task.itemNumber}` : ''}. ` +
          `Исполнитель ${task.assigneeName || 'не указан'}${due}.`,
        spoke: '',
        spokePeople: [],
        decided: ''
      })
    }
  }

  const created = createProtocol({
    number: nextNumber({
      template: context.settings.numbering,
      year: date.slice(0, 4),
      meetingType: type,
      existingNumbers: listNumbersOfYear(date.slice(0, 4))
    }),
    date,
    meetingTypeId: source.meetingTypeId,
    orgFullName: source.orgFullName,
    orgShortName: source.orgShortName,
    city: source.city,
    templateId: source.templateId,
    participants,
    agenda
  })

  logActivity({
    entity: 'protocol',
    entityId: created,
    protocolId: created,
    action: 'Создан по образцу',
    details: `образец – протокол № ${source.number} от ${formatDate(source.date)}`
  })

  return created
}
