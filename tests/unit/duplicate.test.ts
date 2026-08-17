import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DuplicateOptions } from '@shared/types'
import { today } from '@shared/dates'
import { closeContext, initContext } from '@main/db/context'
import { createProtocol, getProtocol } from '@main/db/repositories/protocols'
import { createPerson, updatePerson } from '@main/db/repositories/people'
import { createTask, setTaskStatus } from '@main/db/repositories/tasks'
import { ensureDataDirLayout } from '@main/services/dataDir'
import { duplicateCounts, duplicateProtocol } from '@main/services/duplicate'

/**
 * Создание по образцу. Главное, что проверяется: образец не меняется ничем,
 * а должности в копии – сегодняшние, а не те, что были на том совещании.
 */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-duplicate-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

const ALL: DuplicateOptions = {
  participants: true,
  agendaTitles: true,
  agendaTexts: true,
  openTasks: true
}

function makeSource(): { protocolId: string; personId: string } {
  const person = createPerson({
    lastName: 'Малыгина',
    firstName: 'Марина',
    middleName: 'Викторовна',
    position: 'юрисконсульт',
    email: '',
    phone: '',
    active: true
  })

  const protocolId = createProtocol({
    number: '4/ГД',
    date: '2026-01-15',
    meetingTypeId: null,
    orgFullName: 'АО «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    templateId: null,
    participants: [
      { personId: null, role: 'chair', name: 'И.М. Победин', position: 'директор', note: '' },
      {
        personId: person.id,
        role: 'present',
        name: 'М.В. Малыгина',
        position: 'юрисконсульт',
        note: 'по видеосвязи'
      }
    ],
    agenda: [
      {
        id: null,
        title: 'О приказе',
        speakers: [],
        listened: 'Слушали доклад.',
        spoke: '',
        spokePeople: [],
        decided: 'Принять к сведению.'
      }
    ]
  })

  return { protocolId, personId: person.id }
}

function addTask(protocolId: string, text: string, status: 'new' | 'done'): string {
  const task = createTask({
    protocolId,
    agendaItemId: null,
    itemNumber: '1',
    assigneeId: null,
    assigneeName: 'М.В. Малыгина',
    text,
    dueDate: '2026-02-01',
    status: 'new',
    result: ''
  })
  if (status === 'done') setTaskStatus(task.id, 'done', 'сделано')
  return task.id
}

describe('что можно взять из образца', () => {
  it('считает участников, вопросы и невыполненные поручения', () => {
    const { protocolId } = makeSource()
    addTask(protocolId, 'Открытое поручение', 'new')
    addTask(protocolId, 'Закрытое поручение', 'done')

    expect(duplicateCounts(protocolId)).toEqual({ participants: 2, agenda: 1, openTasks: 1 })
  })

  it('на несуществующем протоколе объясняет, что случилось', () => {
    expect(() => duplicateCounts('нет такого')).toThrowError(/не найден/)
  })
})

describe('копия протокола', () => {
  it('берёт состав с сегодняшними должностями, а не со снимка', () => {
    const { protocolId, personId } = makeSource()
    // Человек получил повышение уже после того совещания.
    updatePerson(personId, {
      lastName: 'Малыгина',
      firstName: 'Марина',
      middleName: 'Викторовна',
      position: 'директор по правовым вопросам',
      email: '',
      phone: '',
      active: true
    })

    const copyId = duplicateProtocol(protocolId, ALL)
    const copy = getProtocol(copyId)
    const source = getProtocol(protocolId)

    const copied = copy?.participants.find((person) => person.personId === personId)
    expect(copied?.position).toBe('директор по правовым вопросам')

    // Образец не изменился: в нём должность на день совещания.
    const original = source?.participants.find((person) => person.personId === personId)
    expect(original?.position).toBe('юрисконсульт')
  })

  it('даёт свежий номер, сегодняшнюю дату и статус черновика', () => {
    const { protocolId } = makeSource()
    const copy = getProtocol(duplicateProtocol(protocolId, ALL))

    expect(copy?.date).toBe(today())
    expect(copy?.status).toBe('draft')
    expect(copy?.number).not.toBe('4/ГД')
  })

  it('по умолчанию копирует заголовки, но не тексты', () => {
    const { protocolId } = makeSource()
    const copy = getProtocol(
      duplicateProtocol(protocolId, {
        participants: true,
        agendaTitles: true,
        agendaTexts: false,
        openTasks: false
      })
    )

    expect(copy?.agenda[0]?.title).toBe('О приказе')
    expect(copy?.agenda[0]?.listened).toBe('')
    expect(copy?.agenda[0]?.decided).toBe('')
  })

  it('по запросу копирует и тексты', () => {
    const { protocolId } = makeSource()
    const copy = getProtocol(duplicateProtocol(protocolId, ALL))

    expect(copy?.agenda[0]?.listened).toBe('Слушали доклад.')
    expect(copy?.agenda[0]?.decided).toBe('Принять к сведению.')
  })

  it('не берёт ничего, если ничего не выбрано', () => {
    const { protocolId } = makeSource()
    const copy = getProtocol(
      duplicateProtocol(protocolId, {
        participants: false,
        agendaTitles: false,
        agendaTexts: false,
        openTasks: false
      })
    )

    expect(copy?.participants).toEqual([])
    expect(copy?.agenda).toEqual([])
  })
})

describe('повестка из невыполненных поручений', () => {
  it('делает вопрос на каждое открытое поручение и ссылается на образец', () => {
    const { protocolId } = makeSource()
    addTask(protocolId, 'Проверить договор', 'new')
    addTask(protocolId, 'Уже сделано', 'done')

    const copy = getProtocol(
      duplicateProtocol(protocolId, {
        participants: false,
        agendaTitles: false,
        agendaTexts: false,
        openTasks: true
      })
    )

    expect(copy?.agenda).toHaveLength(1)
    expect(copy?.agenda[0]?.title).toBe('О ходе исполнения поручения «Проверить договор»')
    expect(copy?.agenda[0]?.listened).toContain('№ 4/ГД от 15.01.2026')
    expect(copy?.agenda[0]?.listened).toContain('М.В. Малыгина')
  })

  it('поручения образца остаются на месте и не переносятся', () => {
    const { protocolId } = makeSource()
    addTask(protocolId, 'Проверить договор', 'new')

    const copyId = duplicateProtocol(protocolId, ALL)

    expect(getProtocol(protocolId)?.tasks).toHaveLength(1)
    expect(getProtocol(copyId)?.tasks).toHaveLength(0)
  })
})
