import type { DocumentFormat, Organization, Person, TaskRow, TaskStatus } from '@shared/types'
import { TASK_STATUS_LABEL } from '@shared/types'
import { formatDate } from '@shared/dates'
import { PagedDocument } from './DocumentSheet'
import type { Block, SheetVariant } from './DocumentSheet'

/**
 * Сводка поручений. Состав и порядок – те же, что в Word-версии
 * (src/main/services/docx/taskSummary.ts): шапка, период, таблица, итоги.
 * Это рабочий документ к совещанию, а не документ по ГОСТ, поэтому у таблицы
 * есть границы.
 *
 * Строка таблицы – отдельный блок: длинная сводка рвётся по страницам между
 * строками. Шапка таблицы на следующих страницах не повторяется, в отличие
 * от Word: движок разбиения знает только о блоках и не знает о таблицах.
 */

const HEAD = ['Срок', 'Поручение', 'Исполнитель', 'Протокол', 'Статус']

/**
 * Доли столбцов в процентах. Те же, что в Word-версии. Узкие столбцы
 * рассчитаны на то, чтобы в них помещались целиком дата, слово «Протокол»
 * и слово «просрочено»: переносить слово посередине в документе нельзя.
 */
const WIDTHS = [15, 40, 17, 13, 15]

/**
 * Кегль таблицы – доля от кегля документа, как и в Word-версии. Пять
 * столбцов основным кеглем на A4 не помещаются.
 */
const TABLE_SCALE = '0.8em'

interface TaskSummarySheetProps {
  tasks: TaskRow[]
  organization: Organization
  person: Person | null
  periodFrom: string | null
  periodTo: string | null
  format: DocumentFormat
  variant?: SheetVariant
  onReady?: () => void
}

export function TaskSummarySheet({
  tasks,
  organization,
  person,
  periodFrom,
  periodTo,
  format,
  variant = 'screen',
  onReady
}: TaskSummarySheetProps): JSX.Element {
  return (
    <PagedDocument
      blocks={summaryBlocks({ tasks, organization, person, periodFrom, periodTo })}
      format={format}
      variant={variant}
      onReady={onReady}
    />
  )
}

/** Строка периода – одна и та же формулировка, что и в Word-версии. */
export function periodLine(periodFrom: string | null, periodTo: string | null): string {
  if (!periodFrom && !periodTo) return 'Период: все сроки.'
  const from = periodFrom ? `с ${formatDate(periodFrom)}` : 'без начальной даты'
  const to = periodTo ? `по ${formatDate(periodTo)}` : 'без конечной даты'
  return `Период: ${from} ${to}.`
}

function statusText(status: TaskStatus, overdue: boolean): string {
  return overdue ? `${TASK_STATUS_LABEL[status]}, просрочено` : TASK_STATUS_LABEL[status]
}

/**
 * Строка таблицы. Раскладка табличная, а не колонками flex: доли столбцов
 * заданы в процентах и должны держаться при любой длине текста, а длинное
 * слово обязано переноситься, а не выталкивать соседний столбец за край.
 */
function row(cells: string[], head: boolean): JSX.Element {
  return (
    <div
      className="w-full"
      style={{ display: 'table', tableLayout: 'fixed', fontSize: TABLE_SCALE }}
    >
      <div style={{ display: 'table-row' }}>
        {cells.map((text, index) => (
          <span
            key={HEAD[index]}
            className={`break-words border-b border-r border-line-strong px-[0.4em] py-[0.2em] align-top ${
              index === 0 ? 'border-l' : ''
            } ${head ? 'border-t font-bold' : ''}`}
            style={{ display: 'table-cell', width: `${WIDTHS[index]}%` }}
          >
            {text}
          </span>
        ))}
      </div>
    </div>
  )
}

function summaryBlocks({
  tasks,
  organization,
  person,
  periodFrom,
  periodTo
}: {
  tasks: TaskRow[]
  organization: Organization
  person: Person | null
  periodFrom: string | null
  periodTo: string | null
}): Block[] {
  const blocks: Block[] = []
  const add = (key: string, node: Block['node']): void => {
    blocks.push({ key, node })
  }

  if (organization.fullName) {
    add(
      'org',
      <p className="text-center font-bold uppercase tracking-[0.04em]">{organization.fullName}</p>
    )
  }
  add(
    'title',
    <p className="mt-[1.6em] text-center text-[1.2em] font-bold tracking-[0.14em]">
      {person ? 'ПОРУЧЕНИЯ ПО ИСПОЛНИТЕЛЮ' : 'СВОДКА ПОРУЧЕНИЙ'}
    </p>
  )
  if (person) {
    add(
      'person',
      <p className="text-center">
        {[person.lastName, person.firstName, person.middleName].filter(Boolean).join(' ')}
        {person.position ? `, ${person.position}` : ''}
      </p>
    )
  }
  add('period', <p className="text-center">{periodLine(periodFrom, periodTo)}</p>)

  if (tasks.length === 0) {
    add('empty', <p className="mt-[1.4em]">Под выбранные условия не попало ни одного поручения.</p>)
    return blocks
  }

  add('head', <div className="mt-[1.4em]">{row(HEAD, true)}</div>)
  tasks.forEach((task) => {
    add(
      `task-${task.id}`,
      row(
        [
          formatDate(task.dueDate) || 'без срока',
          task.text,
          task.assigneeName || 'не указан',
          `№ ${task.protocolNumber}`,
          statusText(task.status, task.overdue)
        ],
        false
      )
    )
  })

  const overdue = tasks.filter((task) => task.overdue).length
  const done = tasks.filter((task) => task.status === 'done').length
  add(
    'total',
    <p className="mt-[1.4em]">
      Всего поручений: {tasks.length}. Выполнено: {done}. Просрочено: {overdue}.
    </p>
  )

  return blocks
}
