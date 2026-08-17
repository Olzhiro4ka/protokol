import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProtocolFull } from '@shared/types'
import { today } from '@shared/dates'
import { closeContext, ctx, initContext } from '@main/db/context'
import {
  createProtocol,
  deleteProtocol,
  getProtocol,
  saveProtocol,
  setProtocolStatus
} from '@main/db/repositories/protocols'
import { createTask } from '@main/db/repositories/tasks'
import { ensureDataDirLayout } from '@main/services/dataDir'
import { compareProtocols, getVersion, listVersions, saveVersion } from '@main/services/versions'

/**
 * Редакции проверяются на настоящей базе: снимок должен читаться обратно тем
 * же, чем был записан, а сравнение – показывать, где искать разницу.
 */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-versions-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

function makeProtocol(): string {
  return createProtocol({
    number: '7/ГД',
    date: today(),
    meetingTypeId: null,
    orgFullName: 'АО «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    templateId: null,
    participants: [
      { personId: null, role: 'chair', name: 'И.М. Победин', position: 'директор', note: '' },
      { personId: null, role: 'secretary', name: 'О.Н. Ильина', position: 'секретарь', note: '' }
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
}

function current(protocolId: string): ProtocolFull {
  const protocol = getProtocol(protocolId)
  if (!protocol) throw new Error('протокол не найден')
  return protocol
}

function saveWith(protocolId: string, changes: Partial<Parameters<typeof saveProtocol>[1]>): void {
  const protocol = current(protocolId)
  saveProtocol(protocolId, {
    number: protocol.number,
    date: protocol.date,
    meetingTypeId: protocol.meetingTypeId,
    orgFullName: protocol.orgFullName,
    orgShortName: protocol.orgShortName,
    city: protocol.city,
    templateId: protocol.templateId,
    participants: protocol.participants.map((person) => ({
      personId: person.personId,
      role: person.role,
      name: person.name,
      position: person.position,
      note: person.note
    })),
    agenda: protocol.agenda.map((item) => ({
      id: item.id,
      title: item.title,
      speakers: item.speakers,
      listened: item.listened,
      spoke: item.spoke,
      spokePeople: item.spokePeople,
      decided: item.decided
    })),
    ...changes
  })
}

describe('снимок редакции', () => {
  it('читается обратно тем же, чем был записан', () => {
    const protocolId = makeProtocol()
    createTask({
      protocolId,
      agendaItemId: null,
      itemNumber: '1',
      assigneeId: null,
      assigneeName: 'М.В. Малыгина',
      text: 'Сделать запрос',
      dueDate: today(),
      status: 'new',
      result: ''
    })

    const before = current(protocolId)
    const entry = saveVersion(protocolId, 'signed')
    expect(entry?.version).toBe(1)
    if (!entry) throw new Error('редакция не создалась')

    const detail = getVersion(entry.id)
    expect(detail.snapshot).toEqual(before)
    expect(detail.differences).toEqual([])
  })

  it('нумерует редакции по порядку', () => {
    const protocolId = makeProtocol()
    expect(saveVersion(protocolId, 'signed')?.version).toBe(1)
    expect(saveVersion(protocolId, 'reverted')?.version).toBe(2)
    expect(saveVersion(protocolId, 'signed')?.version).toBe(3)

    const list = listVersions(protocolId)
    expect(list.map((version) => version.version)).toEqual([3, 2, 1])
    expect(list.map((version) => version.reason)).toEqual(['signed', 'reverted', 'signed'])
  })

  it('три подписания дают три редакции, и каждая открывается', () => {
    const protocolId = makeProtocol()

    setProtocolStatus(protocolId, 'signed')
    saveVersion(protocolId, 'signed')
    saveWith(protocolId, { number: '8/ГД' })
    setProtocolStatus(protocolId, 'signed')
    saveVersion(protocolId, 'signed')
    saveWith(protocolId, { number: '9/ГД' })
    setProtocolStatus(protocolId, 'signed')
    saveVersion(protocolId, 'signed')

    const list = listVersions(protocolId)
    expect(list).toHaveLength(3)

    const numbers = list.map((version) => getVersion(version.id).snapshot.number)
    expect(numbers).toEqual(['9/ГД', '8/ГД', '7/ГД'])
  })

  it('переживает удаление протокола', () => {
    const protocolId = makeProtocol()
    const entry = saveVersion(protocolId, 'signed')
    if (!entry) throw new Error('редакция не создалась')

    deleteProtocol(protocolId)

    const detail = getVersion(entry.id)
    expect(detail.snapshot.number).toBe('7/ГД')
    expect(detail.differences).toEqual(['Протокол удалён, сравнивать не с чем'])
  })

  it('у протокола, которого нет, снимок не делается', () => {
    expect(saveVersion('нет такого', 'signed')).toBeNull()
  })

  it('несуществующая редакция не открывается молча', () => {
    expect(() => getVersion('нет такой')).toThrowError(/Редакция не найдена/)
  })

  it('счётчик редакций у каждого протокола свой', () => {
    const first = makeProtocol()
    const second = createProtocol({
      number: '8/ГД',
      date: today(),
      meetingTypeId: null,
      orgFullName: '',
      orgShortName: '',
      city: '',
      templateId: null,
      participants: [],
      agenda: []
    })

    saveVersion(first, 'signed')
    saveVersion(first, 'signed')
    expect(saveVersion(second, 'signed')?.version).toBe(1)
  })
})

describe('сравнение с текущим протоколом', () => {
  it('видит правку шапки', () => {
    const protocolId = makeProtocol()
    const entry = saveVersion(protocolId, 'signed')
    if (!entry) throw new Error('редакция не создалась')

    saveWith(protocolId, { number: '8/ГД', city: 'Тверь' })

    const differences = getVersion(entry.id).differences
    expect(differences.some((line) => line.startsWith('Номер:'))).toBe(true)
    expect(differences.some((line) => line.includes('Тверь'))).toBe(true)
  })

  it('видит правку текста вопроса и называет, какого блока', () => {
    const protocolId = makeProtocol()
    const entry = saveVersion(protocolId, 'signed')
    if (!entry) throw new Error('редакция не создалась')

    const item = current(protocolId).agenda[0]
    if (!item) throw new Error('вопрос не найден')
    saveWith(protocolId, {
      agenda: [
        {
          id: item.id,
          title: item.title,
          speakers: [],
          listened: item.listened,
          spoke: '',
          spokePeople: [],
          decided: 'Принять к сведению с учётом замечаний.'
        }
      ]
    })

    const differences = getVersion(entry.id).differences
    expect(differences.some((line) => line.includes('изменено РЕШИЛИ'))).toBe(true)
  })

  it('видит добавленный и удалённый вопрос', () => {
    const before = current(makeProtocol())
    const withExtra: ProtocolFull = {
      ...before,
      agenda: [
        ...before.agenda,
        {
          id: 'new-item',
          position: 2,
          title: 'О сроках',
          speakers: [],
          listened: '',
          spoke: '',
          spokePeople: [],
          decided: ''
        }
      ]
    }

    expect(compareProtocols(before, withExtra)).toEqual(['Вопрос 2 «О сроках»: добавлен'])
    expect(compareProtocols(withExtra, before)).toEqual(['Вопрос 2 «О сроках»: удалён'])
  })

  it('видит изменение состава и числа поручений', () => {
    const before = current(makeProtocol())
    const after: ProtocolFull = {
      ...before,
      participants: before.participants.slice(0, 1),
      tasks: [
        {
          id: 't1',
          protocolId: before.id,
          agendaItemId: null,
          itemNumber: '1',
          assigneeId: null,
          assigneeName: 'М.В. Малыгина',
          text: 'Сделать запрос',
          dueDate: null,
          status: 'new',
          result: '',
          doneAt: null,
          sourceTaskId: null
        }
      ]
    }

    const differences = compareProtocols(before, after)
    expect(differences.some((line) => line.startsWith('Состав участников:'))).toBe(true)
    expect(differences.some((line) => line.startsWith('Поручения:'))).toBe(true)
  })

  it('на одинаковых протоколах молчит', () => {
    const protocol = current(makeProtocol())
    expect(compareProtocols(protocol, protocol)).toEqual([])
  })
})

describe('снимки и события', () => {
  it('таблица редакций не связана внешним ключом с протоколами', () => {
    const protocolId = makeProtocol()
    saveVersion(protocolId, 'signed')
    deleteProtocol(protocolId)

    const rows = ctx().db.prepare('SELECT COUNT(*) AS count FROM protocol_versions').get() as {
      count: number
    }
    expect(rows.count).toBe(1)
  })
})
