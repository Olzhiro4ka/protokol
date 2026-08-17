import type { ProtocolFull, ValidationIssue } from '../../shared/types'
import { formatDate } from '../../shared/dates'

/**
 * Проверка протокола перед подписанием. Чистая функция: на входе протокол и
 * то, чего в нём самом не видно, на выходе список замечаний.
 *
 * Ошибка – документ не соответствует ГОСТ Р 7.0.97-2016 или противоречит сам
 * себе. Предупреждение – так бывает, но стоит посмотреть ещё раз. Подписать
 * можно и с тем, и с другим: решает человек, а не программа. Наше дело –
 * показать, что именно не так, и довести до нужного поля.
 */

export interface ValidationContext {
  /** Сегодняшняя дата в формате ГГГГ-ММ-ДД. */
  today: string
  /** Номер занят другим протоколом того же года. */
  numberTaken: boolean
}

/** Короткая цитата поручения или заголовка: длинный текст в списке не нужен. */
function short(text: string, limit = 60): string {
  const value = text.trim().replace(/\s+/g, ' ')
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

export function validateProtocol(
  protocol: ProtocolFull,
  context: ValidationContext
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  /* Шапка */

  if (!protocol.orgFullName.trim() || !protocol.city.trim()) {
    issues.push({
      level: 'error',
      code: 'no-organization',
      text: 'Не заполнены реквизиты организации: наименование или место составления',
      anchor: 'organization'
    })
  }

  if (context.numberTaken) {
    issues.push({
      level: 'error',
      code: 'number-taken',
      text: `Номер ${protocol.number} уже занят другим протоколом ${protocol.date.slice(0, 4)} года`,
      anchor: 'number'
    })
  }

  if (protocol.date > context.today) {
    issues.push({
      level: 'warning',
      code: 'future-date',
      text: `Дата протокола ${formatDate(protocol.date)} ещё не наступила`,
      anchor: 'date'
    })
  }

  /* Состав */

  if (!protocol.participants.some((person) => person.role === 'chair')) {
    issues.push({
      level: 'error',
      code: 'no-chair',
      text: 'Не указан председательствующий',
      anchor: 'chair'
    })
  }

  if (!protocol.participants.some((person) => person.role === 'secretary')) {
    issues.push({
      level: 'error',
      code: 'no-secretary',
      text: 'Не указан секретарь',
      anchor: 'secretary'
    })
  }

  // Присутствовавшие, приглашённые и отсутствовавшие. Председатель и секретарь
  // не в счёт: совещание вдвоём – это уже состав, но список пуст.
  const others = protocol.participants.filter(
    (person) => person.role !== 'chair' && person.role !== 'secretary'
  )
  if (others.length === 0) {
    issues.push({
      level: 'warning',
      code: 'no-participants',
      text: 'В протоколе нет ни одного участника, кроме председательствующего и секретаря',
      anchor: 'participants'
    })
  }

  /* Повестка */

  if (protocol.agenda.length === 0) {
    issues.push({
      level: 'error',
      code: 'no-agenda',
      text: 'В протоколе нет ни одного вопроса',
      anchor: 'agenda'
    })
  }

  protocol.agenda.forEach((item, index) => {
    if (item.decided.trim()) return
    issues.push({
      level: 'error',
      code: 'empty-decided',
      text: `Вопрос ${index + 1}${item.title.trim() ? ` «${short(item.title)}»` : ''}: не заполнено РЕШИЛИ`,
      anchor: `agenda:${item.id}:decided`
    })
  })

  /* Поручения */

  for (const task of protocol.tasks) {
    const name = `Поручение «${short(task.text)}»`

    if (!task.assigneeName.trim() && !task.assigneeId) {
      issues.push({
        level: 'warning',
        code: 'task-no-assignee',
        text: `${name}: не указан исполнитель`,
        anchor: `task:${task.id}`
      })
    }

    if (!task.dueDate) {
      issues.push({
        level: 'warning',
        code: 'task-no-due',
        text: `${name}: не указан срок`,
        anchor: `task:${task.id}`
      })
      continue
    }

    if (task.dueDate < protocol.date) {
      issues.push({
        level: 'warning',
        code: 'task-due-before-protocol',
        text: `${name}: срок ${formatDate(task.dueDate)} раньше даты протокола ${formatDate(protocol.date)}`,
        anchor: `task:${task.id}`
      })
    }
  }

  return issues
}

/** Есть ли среди замечаний те, что мешают документу быть протоколом. */
export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.level === 'error')
}
