import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addDays, today } from '@shared/dates'
import { closeContext, initContext } from '@main/db/context'
import { createProtocol, listProtocolTags } from '@main/db/repositories/protocols'
import { createTask, setTaskStatus } from '@main/db/repositories/tasks'
import { saveMeetingType } from '@main/db/repositories/dictionaries'
import { createRule, createTag, recomputeAll, setProtocolTag } from '@main/db/repositories/tags'
import { ensureDataDirLayout } from '@main/services/dataDir'

/** Правила автопокраски проверяются на настоящей базе во временной папке. */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-rules-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

function makeProtocol(number: string, options: { decided?: string; typeId?: string } = {}): string {
  return createProtocol({
    number,
    date: today(),
    meetingTypeId: options.typeId ?? null,
    orgFullName: 'АО «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    templateId: null,
    participants: [],
    agenda: [
      {
        id: null,
        title: 'Вопрос',
        speakers: [],
        listened: '',
        spoke: '',
        spokePeople: [],
        decided: options.decided ?? ''
      }
    ]
  })
}

function addTask(protocolId: string, dueOffset: number | null): string {
  return createTask({
    protocolId,
    agendaItemId: null,
    itemNumber: '1',
    assigneeId: null,
    assigneeName: 'Малыгина М.В.',
    text: 'Поручение',
    dueDate: dueOffset === null ? null : addDays(today(), dueOffset),
    status: 'new',
    result: ''
  }).id
}

describe('правило «есть просроченное поручение»', () => {
  it('ставит метку протоколу с просроченным поручением', () => {
    const tag = createTag('на контроле у ГД', 1, '')
    createRule(tag.id, 'has_overdue_task', '', true)

    const overdue = makeProtocol('1/ГД')
    addTask(overdue, -5)
    const fine = makeProtocol('2/ГД')
    addTask(fine, 5)

    recomputeAll()

    expect(listProtocolTags(overdue).map((item) => item.name)).toEqual(['на контроле у ГД'])
    expect(listProtocolTags(fine)).toEqual([])
  })

  it('снимает метку, когда поручение выполнили', () => {
    const tag = createTag('на контроле у ГД', 1, '')
    createRule(tag.id, 'has_overdue_task', '', true)

    const protocolId = makeProtocol('1/ГД')
    const taskId = addTask(protocolId, -5)
    recomputeAll()
    expect(listProtocolTags(protocolId)).toHaveLength(1)

    setTaskStatus(taskId, 'done', 'Сделано')
    recomputeAll()
    expect(listProtocolTags(protocolId)).toEqual([])
  })

  it('автометку нельзя снять вручную', () => {
    const tag = createTag('на контроле у ГД', 1, '')
    createRule(tag.id, 'has_overdue_task', '', true)
    const protocolId = makeProtocol('1/ГД')
    addTask(protocolId, -5)
    recomputeAll()

    expect(() => setProtocolTag(protocolId, tag.id, false)).toThrow(/правило/)
  })
})

describe('остальные условия', () => {
  it('«все поручения выполнены» не срабатывает на протоколе без поручений', () => {
    const tag = createTag('закрыт', 4, '')
    createRule(tag.id, 'all_tasks_done', '', true)

    const empty = makeProtocol('1/ГД')
    const closed = makeProtocol('2/ГД')
    const taskId = addTask(closed, 5)
    setTaskStatus(taskId, 'done')

    recomputeAll()

    expect(listProtocolTags(empty)).toEqual([])
    expect(listProtocolTags(closed).map((item) => item.name)).toEqual(['закрыт'])
  })

  it('«нет поручений» помечает только пустые протоколы', () => {
    const tag = createTag('без поручений', 3, '')
    createRule(tag.id, 'no_tasks', '', true)

    const empty = makeProtocol('1/ГД')
    const withTask = makeProtocol('2/ГД')
    addTask(withTask, 5)

    recomputeAll()

    expect(listProtocolTags(empty)).toHaveLength(1)
    expect(listProtocolTags(withTask)).toEqual([])
  })

  it('«вид совещания равен» сравнивает справочник', () => {
    const type = saveMeetingType({
      id: null,
      name: 'Бюджетная комиссия',
      genitive: 'заседания бюджетной комиссии',
      code: 'БК',
      sortOrder: 0
    })
    const tag = createTag('бюджет', 2, '')
    createRule(tag.id, 'meeting_type_is', type.id, true)

    const budget = makeProtocol('1/БК', { typeId: type.id })
    const other = makeProtocol('2/ГД')

    recomputeAll()

    expect(listProtocolTags(budget).map((item) => item.name)).toEqual(['бюджет'])
    expect(listProtocolTags(other)).toEqual([])
  })

  it('«в тексте встречается слово» ищет по всем блокам вопроса', () => {
    const tag = createTag('требует юридической проверки', 7, '')
    createRule(tag.id, 'text_contains', 'договор', true)

    const legal = makeProtocol('1/ГД', { decided: 'Проверить договор поставки.' })
    const plain = makeProtocol('2/ГД', { decided: 'Принять к сведению справку.' })

    recomputeAll()

    expect(listProtocolTags(legal)).toHaveLength(1)
    expect(listProtocolTags(plain)).toEqual([])
  })

  it('отключённое правило не срабатывает', () => {
    const tag = createTag('без поручений', 3, '')
    createRule(tag.id, 'no_tasks', '', false)
    const protocolId = makeProtocol('1/ГД')

    recomputeAll()

    expect(listProtocolTags(protocolId)).toEqual([])
  })

  it('ручная метка остаётся на месте после пересчёта', () => {
    const auto = createTag('без поручений', 3, '')
    const manual = createTag('важное', 6, '')
    createRule(auto.id, 'no_tasks', '', true)

    const protocolId = makeProtocol('1/ГД')
    setProtocolTag(protocolId, manual.id, true)
    recomputeAll()

    const names = listProtocolTags(protocolId).map((item) => item.name)
    expect(names).toContain('важное')
    expect(names).toContain('без поручений')
  })
})
