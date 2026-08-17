import {
  AlignmentType,
  BorderStyle,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from 'docx'
import type { Document, FileChild } from 'docx'
import type { DocumentFormat, Participant, ProtocolFull, Task } from '../../../shared/types'
import { formatDate } from '../../../shared/dates'
import { speakersLine, spokeParagraphs } from '../../../shared/agenda'
import { blank, buildDocument, docContext, line, multiline, twoColumns } from './common'
import type { DocContext } from './common'

/**
 * Полный протокол по ГОСТ Р 7.0.97-2016.
 *
 * Порядок элементов взят из макета документа: наименование организации,
 * ПРОТОКОЛ, дата и номер, место составления, заголовок к тексту, состав
 * участников, повестка, вопросы, подписи. Тот же порядок у листа на экране –
 * предпросмотр и файл обязаны совпадать.
 */

/** Таблица без границ: слева должность, справа инициалы и фамилия. */
function participantsTable(people: Participant[]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' }
    },
    rows: people.map(
      (person) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 60, type: WidthType.PERCENTAGE },
              margins: { right: 200 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [new TextRun(person.position)]
                })
              ]
            }),
            new TableCell({
              width: { size: 40, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [new TextRun(person.name)]
                })
              ]
            })
          ]
        })
    )
  })
}

/** Поручения по вопросу отдельными абзацами под текстом РЕШИЛИ. */
function itemTasks(tasks: Task[]): Paragraph[] {
  return tasks
    .filter((task) => task.assigneeName || task.dueDate)
    .map((task) => {
      const number = task.itemNumber ? `п. ${task.itemNumber}. ` : ''
      const who = task.assigneeName ? `${task.assigneeName} - ` : ''
      const due = task.dueDate ? `. Срок ${formatDate(task.dueDate)}.` : '.'
      return line(`${number}${who}${task.text.replace(/[.\s]+$/, '')}${due}`, { indent: true })
    })
}

function body(ctx: DocContext, protocol: ProtocolFull): FileChild[] {
  const chair = protocol.participants.find((person) => person.role === 'chair')
  const secretary = protocol.participants.find((person) => person.role === 'secretary')
  const present = protocol.participants.filter((person) => person.role === 'present')
  const invited = protocol.participants.filter((person) => person.role === 'invited')
  const absent = protocol.participants.filter((person) => person.role === 'absent')

  const parts: FileChild[] = []

  parts.push(line(protocol.orgFullName.toUpperCase(), { center: true, bold: true }))
  if (protocol.orgShortName) {
    parts.push(line(`(${protocol.orgShortName})`, { center: true, bold: true }))
  }
  parts.push(blank())
  parts.push(line('ПРОТОКОЛ', { center: true, bold: true, spacing: 60 }))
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

  if (present.length > 0) {
    parts.push(blank())
    parts.push(line('Присутствовали:'))
    parts.push(participantsTable(present))
  }
  if (invited.length > 0) {
    parts.push(blank())
    parts.push(line(`Приглашённые: ${invited.map((person) => person.name).join(', ')}.`))
  }
  if (absent.length > 0) {
    parts.push(blank())
    parts.push(
      line(
        `Отсутствовали: ${absent
          .map((person) => (person.note ? `${person.name} (${person.note})` : person.name))
          .join(', ')}.`
      )
    )
  }

  if (protocol.agenda.length > 0) {
    parts.push(blank())
    parts.push(line('ПОВЕСТКА ДНЯ:', { center: true, bold: true }))
    protocol.agenda.forEach((item, index) => {
      const speakers = speakersLine(item.speakers)
      parts.push(line(`${index + 1}. ${item.title}${speakers ? `. ${speakers}.` : '.'}`))
    })
  }

  protocol.agenda.forEach((item, index) => {
    parts.push(blank())
    parts.push(
      new Paragraph({
        children: [new TextRun(`${index + 1}. `), new TextRun({ text: 'СЛУШАЛИ:', bold: true })]
      })
    )
    parts.push(...multiline(item.listened, { indent: true }))

    const spoke = spokeParagraphs(item.spokePeople, item.spoke)
    if (spoke.length > 0) {
      parts.push(line('ВЫСТУПИЛИ:', { bold: true }))
      parts.push(...spoke.map((paragraph) => line(paragraph, { indent: true })))
    }

    parts.push(line('РЕШИЛИ:', { bold: true }))
    parts.push(...multiline(item.decided))
    parts.push(...itemTasks(protocol.tasks.filter((task) => task.agendaItemId === item.id)))
  })

  parts.push(blank())
  parts.push(blank())
  parts.push(twoColumns(ctx, 'Председательствующий', chair?.name ?? ''))
  parts.push(blank())
  parts.push(twoColumns(ctx, 'Секретарь', secretary?.name ?? ''))

  return parts
}

export function protocolDocument(protocol: ProtocolFull, format: DocumentFormat): Document {
  const ctx = docContext(format)
  return buildDocument(format, body(ctx, protocol))
}

export function protocolFileName(protocol: ProtocolFull): string {
  return `Протокол № ${protocol.number} от ${formatDate(protocol.date)}.docx`
}
