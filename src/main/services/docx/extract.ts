import type { Document } from 'docx'
import type { FileChild } from 'docx'
import type { DocumentFormat, Participant, ProtocolFull } from '../../../shared/types'
import { formatDate } from '../../../shared/dates'
import { blank, buildDocument, docContext, line, multiline, twoColumns } from './common'

/**
 * Выписка из протокола для одного участника: шапка протокола, затем только
 * те вопросы, где человек значится, и только его поручения. Остальное в
 * выписку не попадает – в этом её смысл.
 */

export function extractDocument(
  protocol: ProtocolFull,
  participant: Participant,
  format: DocumentFormat
): Document {
  const ctx = docContext(format)
  const chair = protocol.participants.find((person) => person.role === 'chair')
  const secretary = protocol.participants.find((person) => person.role === 'secretary')

  const own = protocol.tasks.filter((task) =>
    participant.personId
      ? task.assigneeId === participant.personId
      : task.assigneeName === participant.name
  )
  const ownItemIds = new Set(own.map((task) => task.agendaItemId))
  const items = protocol.agenda.filter(
    (item) =>
      ownItemIds.has(item.id) ||
      (participant.personId !== null &&
        (item.speakers.some((person) => person.personId === participant.personId) ||
          item.spokePeople.some((person) => person.personId === participant.personId)))
  )

  const parts: FileChild[] = []

  parts.push(line(protocol.orgFullName.toUpperCase(), { center: true, bold: true }))
  if (protocol.orgShortName) {
    parts.push(line(`(${protocol.orgShortName})`, { center: true, bold: true }))
  }
  parts.push(blank())
  parts.push(line('ВЫПИСКА ИЗ ПРОТОКОЛА', { center: true, bold: true, spacing: 40 }))
  parts.push(blank())
  parts.push(twoColumns(ctx, formatDate(protocol.date), `№ ${protocol.number}`))
  parts.push(line(protocol.city, { center: true }))

  if (protocol.meetingTypeGenitive) {
    parts.push(blank())
    parts.push(line(protocol.meetingTypeGenitive, { center: true, bold: true }))
  }

  parts.push(blank())
  parts.push(line(`Председательствующий - ${chair?.name ?? ''}`))
  parts.push(line(`Секретарь - ${secretary?.name ?? ''}`))
  parts.push(blank())
  parts.push(
    line(
      participant.position
        ? `Выписка выдана: ${participant.name}, ${participant.position}.`
        : `Выписка выдана: ${participant.name}.`
    )
  )

  if (items.length === 0 && own.length === 0) {
    parts.push(blank())
    parts.push(line('На этом совещании поручений и выступлений за указанным лицом не значится.'))
  }

  items.forEach((item) => {
    const number = protocol.agenda.indexOf(item) + 1
    parts.push(blank())
    parts.push(line(`${number}. ${item.title}`, { bold: true }))
    if (item.listened.trim()) {
      parts.push(line('СЛУШАЛИ:', { bold: true }))
      parts.push(...multiline(item.listened, { indent: true }))
    }
    if (item.decided.trim()) {
      parts.push(line('РЕШИЛИ:', { bold: true }))
      parts.push(...multiline(item.decided))
    }
  })

  if (own.length > 0) {
    parts.push(blank())
    parts.push(line('Поручения:', { bold: true }))
    own.forEach((task, index) => {
      const due = task.dueDate ? ` Срок ${formatDate(task.dueDate)}.` : ''
      parts.push(line(`${index + 1}. ${task.text.replace(/[.\s]+$/, '')}.${due}`, { indent: true }))
    })
  }

  parts.push(blank())
  parts.push(blank())
  parts.push(twoColumns(ctx, 'Секретарь', secretary?.name ?? ''))

  return buildDocument(format, parts)
}

export function extractFileName(protocol: ProtocolFull, participant: Participant): string {
  return `Выписка из протокола № ${protocol.number} - ${participant.name}.docx`
}
