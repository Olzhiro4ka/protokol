import { describe, expect, it } from 'vitest'
import type { AgendaItem, Participant, ProtocolFull, Task } from '@shared/types'
import { hasErrors, validateProtocol } from '@main/services/validateProtocol'
import type { ValidationContext } from '@main/services/validateProtocol'

/**
 * Каждое правило проверяется отдельно: берётся заведомо годный протокол и
 * ломается ровно в одном месте. Так видно, что правило срабатывает именно
 * на своей причине и не тянет за собой соседние замечания.
 */

const TODAY = '2026-03-12'
const CONTEXT: ValidationContext = { today: TODAY, numberTaken: false }

function participant(role: Participant['role'], name: string): Participant {
  return {
    id: `p-${role}-${name}`,
    personId: null,
    role,
    name,
    position: '',
    note: '',
    sortOrder: 0
  }
}

function item(overrides: Partial<AgendaItem> = {}): AgendaItem {
  return {
    id: 'a1',
    position: 1,
    title: 'О приказе',
    speakers: [],
    listened: 'Слушали доклад.',
    spoke: '',
    spokePeople: [],
    decided: 'Принять к сведению.',
    ...overrides
  }
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    protocolId: 'pr1',
    agendaItemId: 'a1',
    itemNumber: '1',
    assigneeId: 'chel-1',
    assigneeName: 'М.В. Малыгина',
    text: 'Сделать запрос',
    dueDate: '2026-03-20',
    status: 'new',
    result: '',
    doneAt: null,
    sourceTaskId: null,
    ...overrides
  }
}

/** Протокол без замечаний: от него отталкиваются все проверки. */
function sound(overrides: Partial<ProtocolFull> = {}): ProtocolFull {
  return {
    id: 'pr1',
    number: '5/ГД',
    date: '2026-03-10',
    meetingTypeId: null,
    meetingTypeName: '',
    meetingTypeGenitive: '',
    orgFullName: 'Акционерное общество «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    status: 'draft',
    signedAt: null,
    templateId: null,
    createdAt: '',
    updatedAt: '',
    participants: [
      participant('chair', 'И.М. Победин'),
      participant('secretary', 'О.Н. Ильина'),
      participant('present', 'М.В. Малыгина')
    ],
    agenda: [item()],
    tasks: [task()],
    tags: [],
    ...overrides
  }
}

function codes(protocol: ProtocolFull, context: ValidationContext = CONTEXT): string[] {
  return validateProtocol(protocol, context).map((issue) => issue.code)
}

describe('замечаний нет', () => {
  it('годный протокол проходит проверку молча', () => {
    expect(validateProtocol(sound(), CONTEXT)).toEqual([])
    expect(hasErrors([])).toBe(false)
  })
})

describe('шапка', () => {
  it('видит незаполненные реквизиты организации', () => {
    expect(codes(sound({ orgFullName: '   ' }))).toContain('no-organization')
    expect(codes(sound({ city: '' }))).toContain('no-organization')
  })

  it('видит занятый номер и говорит, какой именно', () => {
    const issues = validateProtocol(sound(), { today: TODAY, numberTaken: true })
    const issue = issues.find((found) => found.code === 'number-taken')
    expect(issue?.level).toBe('error')
    expect(issue?.text).toContain('5/ГД')
    expect(issue?.text).toContain('2026')
    expect(issue?.anchor).toBe('number')
  })

  it('видит дату в будущем', () => {
    const issues = validateProtocol(sound({ date: '2026-03-13' }), CONTEXT)
    const issue = issues.find((found) => found.code === 'future-date')
    expect(issue?.level).toBe('warning')
    expect(issue?.text).toContain('13.03.2026')
  })

  it('сегодняшнюю дату будущей не считает', () => {
    expect(codes(sound({ date: TODAY }))).not.toContain('future-date')
  })
})

describe('состав', () => {
  it('видит отсутствие председательствующего', () => {
    const protocol = sound({
      participants: [
        participant('secretary', 'О.Н. Ильина'),
        participant('present', 'М.В. Малыгина')
      ]
    })
    const issue = validateProtocol(protocol, CONTEXT).find((found) => found.code === 'no-chair')
    expect(issue?.level).toBe('error')
    expect(issue?.anchor).toBe('chair')
  })

  it('видит отсутствие секретаря', () => {
    const protocol = sound({
      participants: [participant('chair', 'И.М. Победин'), participant('present', 'М.В. Малыгина')]
    })
    const issue = validateProtocol(protocol, CONTEXT).find((found) => found.code === 'no-secretary')
    expect(issue?.level).toBe('error')
    expect(issue?.anchor).toBe('secretary')
  })

  it('видит пустой состав, кроме председателя и секретаря', () => {
    const protocol = sound({
      participants: [participant('chair', 'И.М. Победин'), participant('secretary', 'О.Н. Ильина')]
    })
    const issue = validateProtocol(protocol, CONTEXT).find(
      (found) => found.code === 'no-participants'
    )
    expect(issue?.level).toBe('warning')
  })

  it('на совсем пустом составе говорит и про председателя, и про секретаря', () => {
    expect(codes(sound({ participants: [] }))).toEqual(
      expect.arrayContaining(['no-chair', 'no-secretary', 'no-participants'])
    )
  })
})

describe('повестка', () => {
  it('видит протокол без вопросов', () => {
    const issue = validateProtocol(sound({ agenda: [], tasks: [] }), CONTEXT).find(
      (found) => found.code === 'no-agenda'
    )
    expect(issue?.level).toBe('error')
    expect(issue?.anchor).toBe('agenda')
  })

  it('видит пустое РЕШИЛИ и называет номер вопроса', () => {
    const protocol = sound({ agenda: [item({ decided: '   \n ' })] })
    const issue = validateProtocol(protocol, CONTEXT).find(
      (found) => found.code === 'empty-decided'
    )
    expect(issue?.level).toBe('error')
    expect(issue?.text).toContain('Вопрос 1')
    expect(issue?.text).toContain('О приказе')
    expect(issue?.anchor).toBe('agenda:a1:decided')
  })

  it('на вопросе без заголовка обходится номером', () => {
    const protocol = sound({ agenda: [item({ title: '', decided: '' })] })
    const issue = validateProtocol(protocol, CONTEXT).find(
      (found) => found.code === 'empty-decided'
    )
    expect(issue?.text).toBe('Вопрос 1: не заполнено РЕШИЛИ')
  })

  it('длинный заголовок в замечании обрезается', () => {
    const protocol = sound({ agenda: [item({ title: 'О'.repeat(200), decided: '' })] })
    const issue = validateProtocol(protocol, CONTEXT).find(
      (found) => found.code === 'empty-decided'
    )
    expect(issue?.text.length).toBeLessThan(120)
    expect(issue?.text).toContain('…')
  })
})

describe('поручения', () => {
  it('видит поручение без исполнителя', () => {
    const protocol = sound({ tasks: [task({ assigneeId: null, assigneeName: '' })] })
    const issue = validateProtocol(protocol, CONTEXT).find(
      (found) => found.code === 'task-no-assignee'
    )
    expect(issue?.level).toBe('warning')
    expect(issue?.text).toContain('Сделать запрос')
    expect(issue?.anchor).toBe('task:t1')
  })

  it('видит поручение без срока', () => {
    const protocol = sound({ tasks: [task({ dueDate: null })] })
    expect(codes(protocol)).toContain('task-no-due')
  })

  it('без срока не жалуется ещё и на порядок дат', () => {
    const protocol = sound({ tasks: [task({ dueDate: null })] })
    expect(codes(protocol)).not.toContain('task-due-before-protocol')
  })

  it('видит срок раньше даты протокола', () => {
    const protocol = sound({ date: '2026-03-10', tasks: [task({ dueDate: '2026-03-01' })] })
    const issue = validateProtocol(protocol, CONTEXT).find(
      (found) => found.code === 'task-due-before-protocol'
    )
    expect(issue?.level).toBe('warning')
    expect(issue?.text).toContain('01.03.2026')
    expect(issue?.text).toContain('10.03.2026')
  })

  it('срок в день протокола нарушением не считает', () => {
    const protocol = sound({ date: '2026-03-10', tasks: [task({ dueDate: '2026-03-10' })] })
    expect(codes(protocol)).not.toContain('task-due-before-protocol')
  })
})

describe('уровни', () => {
  it('пустой протокол даёт и ошибки, и предупреждения', () => {
    const empty = sound({
      orgFullName: '',
      city: '',
      participants: [],
      agenda: [],
      tasks: []
    })
    const issues = validateProtocol(empty, CONTEXT)

    expect(hasErrors(issues)).toBe(true)
    expect(issues.some((issue) => issue.level === 'warning')).toBe(true)
  })

  it('одни предупреждения ошибками не считаются', () => {
    const issues = validateProtocol(sound({ tasks: [task({ dueDate: null })] }), CONTEXT)
    expect(hasErrors(issues)).toBe(false)
  })
})
