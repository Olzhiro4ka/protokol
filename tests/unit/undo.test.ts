import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { today } from '@shared/dates'
import { closeContext, ctx, initContext } from '@main/db/context'
import {
  createProtocol,
  deleteProtocol,
  getProtocol,
  saveProtocol
} from '@main/db/repositories/protocols'
import { createTask, deleteTask, listTasks } from '@main/db/repositories/tasks'
import { createPerson, getPerson, mergePeople } from '@main/db/repositories/people'
import { createTag, deleteTag, listTags, setProtocolTag } from '@main/db/repositories/tags'
import { ensureDataDirLayout } from '@main/services/dataDir'
import {
  apply,
  dropEntry,
  lastEntry,
  push,
  snapshotAgendaItems,
  snapshotMerge,
  snapshotParticipants,
  snapshotProtocol,
  snapshotTag,
  snapshotTask,
  trim
} from '@main/services/undo'

/**
 * Отмена проверяется на настоящей базе: удалили, вернули, сравнили строки.
 * Сравнение идёт по всем столбцам, а не по паре полей, – смысл журнала
 * именно в том, что запись возвращается такой же, какой была.
 */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-undo-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

/**
 * Все строки таблицы для сравнения «до и после». Порядок задаётся содержимым
 * строк, а не rowid: после возврата строки лежат в файле иначе, и сравнивать
 * надо набор, а не порядок хранения.
 */
function dump(table: string, where = ''): string[] {
  const rows = ctx().db.prepare(`SELECT * FROM ${table} ${where}`).all() as unknown[]
  return rows.map((row) => JSON.stringify(row)).sort()
}

function makeProtocol(number = '1/ГД'): string {
  return createProtocol({
    number,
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

function addTask(protocolId: string, agendaItemId: string | null): string {
  return createTask({
    protocolId,
    agendaItemId,
    itemNumber: '1',
    assigneeId: null,
    assigneeName: 'М.В. Малыгина',
    text: 'Сделать запрос',
    dueDate: today(),
    status: 'new',
    result: ''
  }).id
}

describe('удалить и вернуть протокол', () => {
  it('возвращает протокол со всеми связями в прежнем виде', () => {
    const protocolId = makeProtocol()
    const item = getProtocol(protocolId)?.agenda[0]
    if (!item) throw new Error('вопрос не создался')
    addTask(protocolId, item.id)

    const before = {
      protocols: dump('protocols'),
      participants: dump('protocol_participants'),
      agenda: dump('agenda_items'),
      tasks: dump('tasks')
    }

    const entryId = push('protocol', 'Протокол № 1/ГД', snapshotProtocol(protocolId))
    deleteProtocol(protocolId)
    expect(dump('protocols')).toHaveLength(0)
    expect(dump('tasks')).toHaveLength(0)

    const result = apply(entryId)
    expect(result.renamed).toBe(false)
    expect(dump('protocols')).toEqual(before.protocols)
    expect(dump('protocol_participants')).toEqual(before.participants)
    expect(dump('agenda_items')).toEqual(before.agenda)
    expect(dump('tasks')).toEqual(before.tasks)
  })

  it('возвращает метки протокола вместе с ним', () => {
    const protocolId = makeProtocol()
    const tag = createTag('на контроле', 3, '')
    setProtocolTag(protocolId, tag.id, true)
    const before = dump('protocol_tags')

    const entryId = push('protocol', 'Протокол', snapshotProtocol(protocolId))
    deleteProtocol(protocolId)
    apply(entryId)

    expect(dump('protocol_tags')).toEqual(before)
  })

  it('после возврата запись журнала исчезает', () => {
    const protocolId = makeProtocol()
    const entryId = push('protocol', 'Протокол', snapshotProtocol(protocolId))
    deleteProtocol(protocolId)
    apply(entryId)

    expect(lastEntry()).toBeNull()
  })

  it('вернуть дважды нельзя: журнал честно говорит, что отменять нечего', () => {
    const protocolId = makeProtocol()
    const entryId = push('protocol', 'Протокол', snapshotProtocol(protocolId))
    deleteProtocol(protocolId)
    apply(entryId)

    expect(() => apply(entryId)).toThrowError(/Отменять уже нечего/)
  })
})

describe('удалить и вернуть вопрос повестки', () => {
  it('возвращает вопрос вместе с его поручениями', () => {
    const protocolId = makeProtocol()
    const item = getProtocol(protocolId)?.agenda[0]
    if (!item) throw new Error('вопрос не создался')
    addTask(protocolId, item.id)

    const beforeAgenda = dump('agenda_items')
    const beforeTasks = dump('tasks')

    const entryId = push('agenda-item', 'Вопрос «О приказе»', snapshotAgendaItems([item.id]))
    // Вопрос уходит так же, как из редактора: сохранением протокола без него.
    saveProtocol(protocolId, {
      number: '1/ГД',
      date: today(),
      meetingTypeId: null,
      orgFullName: 'АО «Ресурс»',
      orgShortName: 'АО «Ресурс»',
      city: 'Москва',
      templateId: null,
      participants: [],
      agenda: []
    })
    expect(dump('agenda_items')).toHaveLength(0)
    expect(listTasks({ protocolId })).toHaveLength(0)

    apply(entryId)
    expect(dump('agenda_items')).toEqual(beforeAgenda)
    expect(dump('tasks')).toEqual(beforeTasks)
  })

  it('возвращает вопрос на его место в повестке, а не в конец', () => {
    const protocolId = createProtocol({
      number: '5/ГД',
      date: today(),
      meetingTypeId: null,
      orgFullName: '',
      orgShortName: '',
      city: '',
      templateId: null,
      participants: [],
      agenda: ['Первый', 'Второй', 'Третий'].map((title) => ({
        id: null,
        title,
        speakers: [],
        listened: '',
        spoke: '',
        spokePeople: [],
        decided: ''
      }))
    })

    const items = getProtocol(protocolId)?.agenda ?? []
    const second = items[1]
    if (!second) throw new Error('вопросов меньше, чем ожидалось')

    const entryId = push('agenda-item', 'Вопрос «Второй»', snapshotAgendaItems([second.id]))
    // Убираем средний вопрос: оставшиеся перенумеровались в 1 и 2.
    saveProtocol(protocolId, {
      number: '5/ГД',
      date: today(),
      meetingTypeId: null,
      orgFullName: '',
      orgShortName: '',
      city: '',
      templateId: null,
      participants: [],
      agenda: [items[0], items[2]].map((item) => ({
        id: item?.id ?? null,
        title: item?.title ?? '',
        speakers: [],
        listened: '',
        spoke: '',
        spokePeople: [],
        decided: ''
      }))
    })

    apply(entryId)
    const titles = (getProtocol(protocolId)?.agenda ?? []).map((item) => item.title)
    expect(titles).toEqual(['Первый', 'Второй', 'Третий'])
  })
})

describe('удалить и вернуть участника', () => {
  it('возвращает строку состава в прежнем виде', () => {
    makeProtocol()
    const chair = ctx()
      .db.prepare("SELECT id FROM protocol_participants WHERE role = 'chair'")
      .get() as { id: string }
    const before = dump('protocol_participants')

    const entryId = push('participant', 'Участник И.М. Победин', snapshotParticipants([chair.id]))
    ctx().db.prepare('DELETE FROM protocol_participants WHERE id = ?').run(chair.id)
    expect(dump('protocol_participants')).toHaveLength(1)

    apply(entryId)
    expect(dump('protocol_participants')).toEqual(before)
  })
})

describe('удалить и вернуть поручение', () => {
  it('возвращает поручение и его метки', () => {
    const protocolId = makeProtocol()
    const taskId = addTask(protocolId, null)
    const tag = createTag('срочное', 5, '')
    ctx().db.prepare('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)').run(taskId, tag.id)

    const beforeTasks = dump('tasks')
    const beforeLinks = dump('task_tags', `WHERE task_id = '${taskId}'`)

    const entryId = push('task', 'Поручение «Сделать запрос»', snapshotTask(taskId))
    deleteTask(taskId)
    expect(dump('tasks')).toHaveLength(0)

    apply(entryId)
    expect(dump('tasks')).toEqual(beforeTasks)
    expect(dump('task_tags', `WHERE task_id = '${taskId}'`)).toEqual(beforeLinks)
  })
})

describe('удалить и вернуть метку', () => {
  it('возвращает метку вместе с расстановкой по протоколам', () => {
    const protocolId = makeProtocol()
    const tag = createTag('на контроле', 3, 'описание')
    setProtocolTag(protocolId, tag.id, true)

    const beforeTags = dump('tags')
    const beforeLinks = dump('protocol_tags')

    const entryId = push('tag', 'Метка «на контроле»', snapshotTag(tag.id))
    deleteTag(tag.id)
    expect(listTags()).toHaveLength(0)

    apply(entryId)
    expect(dump('tags')).toEqual(beforeTags)
    expect(dump('protocol_tags')).toEqual(beforeLinks)
  })
})

describe('отмена объединения людей', () => {
  it('возвращает присоединённую запись и все ссылки на неё', () => {
    const keep = createPerson({
      lastName: 'Малыгина',
      firstName: 'Мария',
      middleName: 'Викторовна',
      position: 'юрисконсульт',
      email: '',
      phone: '',
      active: true
    })
    const duplicate = createPerson({
      lastName: 'Малыгина',
      firstName: 'М',
      middleName: '',
      position: 'юрист',
      email: '',
      phone: '',
      active: true
    })

    const protocolId = createProtocol({
      number: '2/ГД',
      date: today(),
      meetingTypeId: null,
      orgFullName: 'АО «Ресурс»',
      orgShortName: 'АО «Ресурс»',
      city: 'Москва',
      templateId: null,
      participants: [
        {
          personId: duplicate.id,
          role: 'present',
          name: 'М.В. Малыгина',
          position: 'юрист',
          note: ''
        }
      ],
      agenda: [
        {
          id: null,
          title: 'Вопрос',
          speakers: [{ personId: duplicate.id, name: 'М.В. Малыгина' }],
          listened: '',
          spoke: '',
          spokePeople: [{ personId: duplicate.id, name: 'М.В. Малыгина', text: 'Реплика' }],
          decided: ''
        }
      ]
    })
    createTask({
      protocolId,
      agendaItemId: null,
      itemNumber: '1',
      assigneeId: duplicate.id,
      assigneeName: 'М.В. Малыгина',
      text: 'Поручение',
      dueDate: null,
      status: 'new',
      result: ''
    })

    const before = {
      people: dump('people'),
      participants: dump('protocol_participants'),
      agenda: dump('agenda_items'),
      tasks: dump('tasks')
    }

    const entryId = push('people-merge', 'Объединение', snapshotMerge(duplicate.id))
    mergePeople(keep.id, duplicate.id)
    expect(getPerson(duplicate.id)).toBeNull()

    apply(entryId)
    expect(dump('people')).toEqual(before.people)
    expect(dump('protocol_participants')).toEqual(before.participants)
    expect(dump('agenda_items')).toEqual(before.agenda)
    expect(dump('tasks')).toEqual(before.tasks)
  })
})

describe('журнал', () => {
  it('предлагает последнюю запись, а не первую', () => {
    const first = makeProtocol('1/ГД')
    const second = makeProtocol('2/ГД')
    push('protocol', 'Первый', snapshotProtocol(first))
    push('protocol', 'Второй', snapshotProtocol(second))

    expect(lastEntry()?.title).toBe('Второй')
  })

  it('хранит не больше двадцати записей', () => {
    const protocolId = makeProtocol()
    for (let index = 0; index < 25; index += 1) {
      push('protocol', `Запись ${index}`, snapshotProtocol(protocolId))
    }
    trim()

    const count = ctx().db.prepare('SELECT COUNT(*) AS count FROM undo_stack').get() as {
      count: number
    }
    expect(count.count).toBe(20)
  })

  it('чистит записи старше недели', () => {
    const protocolId = makeProtocol()
    const entryId = push('protocol', 'Старая', snapshotProtocol(protocolId))
    ctx()
      .db.prepare('UPDATE undo_stack SET created_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(), entryId)

    trim()
    expect(lastEntry()).toBeNull()
  })

  it('запись можно выбросить, не применяя', () => {
    const protocolId = makeProtocol()
    const entryId = push('protocol', 'Протокол', snapshotProtocol(protocolId))

    expect(dropEntry(entryId)).toBe(true)
    expect(lastEntry()).toBeNull()
    expect(getProtocol(protocolId)).not.toBeNull()
  })

  it('занятый идентификатор не мешает вернуть запись', () => {
    const protocolId = makeProtocol('3/ГД')
    const entryId = push('protocol', 'Протокол', snapshotProtocol(protocolId))
    deleteProtocol(protocolId)

    // Место освободилось, и его занял другой протокол с тем же id.
    ctx()
      .db.prepare(
        `INSERT INTO protocols (id, number, date, org_full_name, org_short_name, city,
                                status, created_at, updated_at)
         VALUES (?, '4/ГД', ?, '', '', '', 'draft', ?, ?)`
      )
      .run(protocolId, today(), new Date().toISOString(), new Date().toISOString())

    const result = apply(entryId)
    expect(result.renamed).toBe(true)

    // Оба протокола на месте, и у вернувшегося свой вопрос повестки.
    const rows = ctx().db.prepare('SELECT id, number FROM protocols').all() as {
      id: string
      number: string
    }[]
    expect(rows.map((row) => row.number).sort()).toEqual(['3/ГД', '4/ГД'])

    const restored = rows.find((row) => row.number === '3/ГД')
    expect(restored).toBeDefined()
    expect(restored?.id).not.toBe(protocolId)

    const items = ctx()
      .db.prepare('SELECT COUNT(*) AS count FROM agenda_items WHERE protocol_id = ?')
      .get(restored?.id) as { count: number }
    expect(items.count).toBe(1)
  })
})
