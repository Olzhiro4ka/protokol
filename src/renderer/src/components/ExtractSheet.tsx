import type { DocumentFormat, Participant, ProtocolFull } from '@shared/types'
import { formatDate } from '@shared/dates'
import { PagedDocument, paragraphBlocks } from './DocumentSheet'
import type { Block, SheetVariant } from './DocumentSheet'

/**
 * Выписка из протокола для одного участника. Состав и порядок – те же, что в
 * Word-версии (src/main/services/docx/extract.ts): шапка протокола, только те
 * вопросы, где человек значится, и только его поручения.
 */

interface ExtractSheetProps {
  protocol: ProtocolFull
  participant: Participant
  format: DocumentFormat
  variant?: SheetVariant
  onReady?: () => void
}

export function ExtractSheet({
  protocol,
  participant,
  format,
  variant = 'screen',
  onReady
}: ExtractSheetProps): JSX.Element {
  return (
    <PagedDocument
      blocks={extractBlocks(protocol, participant)}
      format={format}
      variant={variant}
      onReady={onReady}
    />
  )
}

/** Что попадает в выписку: поручения человека и вопросы, где он участвовал. */
export function extractContent(
  protocol: ProtocolFull,
  participant: Participant
): { tasks: ProtocolFull['tasks']; items: ProtocolFull['agenda'] } {
  const tasks = protocol.tasks.filter((task) =>
    participant.personId
      ? task.assigneeId === participant.personId
      : task.assigneeName === participant.name
  )
  const ownItemIds = new Set(tasks.map((task) => task.agendaItemId))
  const items = protocol.agenda.filter(
    (item) =>
      ownItemIds.has(item.id) ||
      (participant.personId !== null &&
        (item.speakers.some((person) => person.personId === participant.personId) ||
          item.spokePeople.some((person) => person.personId === participant.personId)))
  )
  return { tasks, items }
}

function extractBlocks(protocol: ProtocolFull, participant: Participant): Block[] {
  const chair = protocol.participants.find((person) => person.role === 'chair')
  const secretary = protocol.participants.find((person) => person.role === 'secretary')
  const { tasks, items } = extractContent(protocol, participant)

  const blocks: Block[] = []
  const add = (key: string, node: Block['node']): void => {
    blocks.push({ key, node })
  }

  add(
    'org',
    <p className="text-center font-bold uppercase tracking-[0.04em]">
      {protocol.orgFullName || 'Наименование организации не заполнено'}
    </p>
  )
  if (protocol.orgShortName) {
    add(
      'org-short',
      <p className="text-center font-bold tracking-[0.04em]">({protocol.orgShortName})</p>
    )
  }

  add(
    'title',
    <p className="mt-[1.6em] text-center text-[1.2em] font-bold tracking-[0.14em]">
      ВЫПИСКА ИЗ ПРОТОКОЛА
    </p>
  )
  add(
    'date',
    <div className="mt-[1.2em] flex justify-between">
      <span>{formatDate(protocol.date)}</span>
      <span>№ {protocol.number}</span>
    </div>
  )
  add('city', <p className="text-center">{protocol.city}</p>)

  if (protocol.meetingTypeGenitive) {
    add('kind', <p className="mt-[1em] text-center font-bold">{protocol.meetingTypeGenitive}</p>)
  }

  add('chair', <p className="mt-[1.4em]">Председательствующий - {chair?.name || '–'}</p>)
  add('secretary', <p>Секретарь - {secretary?.name || '–'}</p>)
  add(
    'given',
    <p className="mt-[1em]">
      Выписка выдана: {participant.name}
      {participant.position ? `, ${participant.position}` : ''}.
    </p>
  )

  if (items.length === 0 && tasks.length === 0) {
    add(
      'empty',
      <p className="mt-[1em]">
        На этом совещании поручений и выступлений за указанным лицом не значится.
      </p>
    )
  }

  items.forEach((item) => {
    const number = protocol.agenda.indexOf(item) + 1
    add(
      `item-${item.id}`,
      <p className="mt-[1.4em] font-bold">
        {number}. {item.title || 'Вопрос без заголовка'}
      </p>
    )
    if (item.listened.trim()) {
      add(`listened-label-${item.id}`, <p className="mt-[0.8em] font-bold">СЛУШАЛИ:</p>)
      blocks.push(...paragraphBlocks(`listened-${item.id}`, item.listened, true))
    }
    if (item.decided.trim()) {
      add(`decided-label-${item.id}`, <p className="mt-[0.8em] font-bold">РЕШИЛИ:</p>)
      blocks.push(...paragraphBlocks(`decided-${item.id}`, item.decided))
    }
  })

  if (tasks.length > 0) {
    add('tasks-label', <p className="mt-[1.4em] font-bold">Поручения:</p>)
    tasks.forEach((task, index) => {
      add(
        `task-${task.id}`,
        <p className="indent-[1.25em]">
          {index + 1}. {task.text.replace(/[.\s]+$/, '')}.
          {task.dueDate ? ` Срок ${formatDate(task.dueDate)}.` : ''}
        </p>
      )
    })
  }

  add(
    'sign-secretary',
    <div className="mt-[3em] flex justify-between">
      <span>Секретарь</span>
      <span>{secretary?.name || ''}</span>
    </div>
  )

  return blocks
}
