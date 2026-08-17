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
import type {
  DocumentFormat,
  Organization,
  Person,
  TaskRow,
  TaskStatus
} from '../../../shared/types'
import { TASK_STATUS_LABEL } from '../../../shared/types'
import { formatDate } from '../../../shared/dates'
import { blank, buildDocument, line } from './common'

/**
 * Сводка поручений: по человеку или по всем, за период. Таблица с границами –
 * это рабочий документ для совещания, а не документ по ГОСТ.
 */

const HEAD = ['Срок', 'Поручение', 'Исполнитель', 'Протокол', 'Статус']

/**
 * Кегль таблицы – доля от кегля документа. Пять столбцов основным кеглем на
 * A4 не помещаются: дата и слово «выполнено» переносятся посередине слова.
 */
const TABLE_SCALE = 0.8

function cell(text: string, bold: boolean, width: number, size: number): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    children: [
      new Paragraph({
        alignment: AlignmentType.LEFT,
        children: [new TextRun({ text, bold, size })]
      })
    ]
  })
}

/** Доли столбцов в процентах. Те же, что у листа на экране и в PDF. */
const WIDTHS = [15, 40, 17, 13, 15]

function statusText(status: TaskStatus, overdue: boolean): string {
  return overdue ? `${TASK_STATUS_LABEL[status]}, просрочено` : TASK_STATUS_LABEL[status]
}

export function taskSummaryDocument(
  tasks: TaskRow[],
  options: {
    organization: Organization
    person: Person | null
    periodFrom: string | null
    periodTo: string | null
    format: DocumentFormat
  }
): Document {
  const { organization, person, periodFrom, periodTo, format } = options
  const parts: FileChild[] = []

  if (organization.fullName) {
    parts.push(line(organization.fullName.toUpperCase(), { center: true, bold: true }))
  }
  parts.push(blank())
  parts.push(
    line(person ? 'ПОРУЧЕНИЯ ПО ИСПОЛНИТЕЛЮ' : 'СВОДКА ПОРУЧЕНИЙ', {
      center: true,
      bold: true,
      spacing: 40
    })
  )
  if (person) {
    const position = person.position ? `, ${person.position}` : ''
    parts.push(
      line(`${person.lastName} ${person.firstName} ${person.middleName}${position}`, {
        center: true
      })
    )
  }

  const period =
    periodFrom || periodTo
      ? `Период: ${periodFrom ? `с ${formatDate(periodFrom)}` : 'без начальной даты'} ${
          periodTo ? `по ${formatDate(periodTo)}` : 'без конечной даты'
        }.`
      : 'Период: все сроки.'
  parts.push(line(period, { center: true }))
  parts.push(blank())

  if (tasks.length === 0) {
    parts.push(line('Под выбранные условия не попало ни одного поручения.'))
    return buildDocument(format, parts)
  }

  const tableSize = Math.round(format.size * 2 * TABLE_SCALE)
  const width = (index: number): number => WIDTHS[index] ?? 20

  parts.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'auto' },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'auto' },
        left: { style: BorderStyle.SINGLE, size: 4, color: 'auto' },
        right: { style: BorderStyle.SINGLE, size: 4, color: 'auto' },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'auto' },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'auto' }
      },
      rows: [
        new TableRow({
          tableHeader: true,
          children: HEAD.map((title, index) => cell(title, true, width(index), tableSize))
        }),
        ...tasks.map(
          (task) =>
            new TableRow({
              children: [
                cell(formatDate(task.dueDate) || 'без срока', false, width(0), tableSize),
                cell(task.text, false, width(1), tableSize),
                cell(task.assigneeName || 'не указан', false, width(2), tableSize),
                cell(`№ ${task.protocolNumber}`, false, width(3), tableSize),
                cell(statusText(task.status, task.overdue), false, width(4), tableSize)
              ]
            })
        )
      ]
    })
  )

  const overdue = tasks.filter((task) => task.overdue).length
  const done = tasks.filter((task) => task.status === 'done').length
  parts.push(blank())
  parts.push(line(`Всего поручений: ${tasks.length}. Выполнено: ${done}. Просрочено: ${overdue}.`))

  return buildDocument(format, parts)
}

export function taskSummaryFileName(person: Person | null): string {
  return person
    ? `Поручения - ${person.lastName} ${person.firstName.charAt(0)}.docx`
    : 'Сводка поручений.docx'
}
