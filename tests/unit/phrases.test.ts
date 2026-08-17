import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProtocolInput } from '@shared/types'
import { today } from '@shared/dates'
import { closeContext, initContext } from '@main/db/context'
import { createProtocol } from '@main/db/repositories/protocols'
import {
  MIN_PHRASE_LENGTH,
  deletePhrase,
  learnFromProtocol,
  listPhrases,
  phraseCandidates,
  resetPhrases,
  savePhrase,
  suggestPhrases
} from '@main/db/repositories/phrases'
import { ensureDataDirLayout } from '@main/services/dataDir'

/**
 * Подсказка формулировок – это выборка по префиксу из таблицы. Проверяется
 * то, от чего зависит поведение поля: что подсказка появляется на своё начало,
 * не появляется на чужое, и что редкое в набор не попадает.
 */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-phrases-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

function protocol(overrides: Partial<ProtocolInput> = {}): ProtocolInput {
  return {
    number: '1/ГД',
    date: today(),
    meetingTypeId: null,
    orgFullName: 'АО «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    templateId: null,
    participants: [],
    agenda: [],
    ...overrides
  }
}

function agendaItem(decided: string): ProtocolInput['agenda'][number] {
  return {
    id: null,
    title: 'Вопрос',
    speakers: [],
    listened: '',
    spoke: '',
    spokePeople: [],
    decided
  }
}

describe('начальный набор', () => {
  it('приезжает вместе с базой и разложен по трём полям', () => {
    const all = listPhrases()
    expect(all.length).toBeGreaterThanOrEqual(25)
    for (const kind of ['listened', 'decided', 'task'] as const) {
      expect(all.filter((phrase) => phrase.kind === kind).length).toBeGreaterThan(0)
    }
  })

  it('«Приня» предлагает «Принять к сведению»', () => {
    const found = suggestPhrases('decided', 'Приня')
    expect(found.length).toBeGreaterThan(0)
    expect(found.some((phrase) => phrase.text.startsWith('Принять к сведению'))).toBe(true)
  })

  it('регистр набранного значения не имеет', () => {
    expect(suggestPhrases('decided', 'приня').length).toBe(
      suggestPhrases('decided', 'Приня').length
    )
  })

  it('меньше трёх символов не подсказывает ничего', () => {
    expect(suggestPhrases('decided', 'Пр')).toHaveLength(0)
  })

  it('не подсказывает формулировки чужого поля', () => {
    expect(suggestPhrases('listened', 'Приня')).toHaveLength(0)
  })

  it('показывает не больше пяти подсказок', () => {
    for (let index = 0; index < 8; index += 1) {
      savePhrase({ id: null, text: `Утвердить документ номер ${index}`, kind: 'decided' })
    }
    expect(suggestPhrases('decided', 'Утверд').length).toBeLessThanOrEqual(5)
  })
})

describe('свои формулировки', () => {
  it('добавляются, правятся и удаляются', () => {
    const added = savePhrase({ id: null, text: 'Обеспечить контроль ', kind: 'task' })
    expect(suggestPhrases('task', 'Обеспечить к')).toHaveLength(1)

    savePhrase({ id: added.id, text: 'Обеспечить круглосуточный контроль ', kind: 'task' })
    expect(suggestPhrases('task', 'Обеспечить кр')).toHaveLength(1)

    deletePhrase(added.id)
    expect(suggestPhrases('task', 'Обеспечить к')).toHaveLength(0)
  })

  it('пустая формулировка не сохраняется', () => {
    expect(() => savePhrase({ id: null, text: '   ', kind: 'task' })).toThrow()
  })

  it('сброс возвращает исходный набор и убирает добавленное', () => {
    savePhrase({ id: null, text: 'Совсем своя формулировка', kind: 'task' })
    const count = resetPhrases()
    expect(count).toBe(listPhrases().length)
    expect(suggestPhrases('task', 'Совсем')).toHaveLength(0)
  })
})

describe('начала абзацев', () => {
  it('берёт первое предложение и отбрасывает номер пункта', () => {
    expect(phraseCandidates('2. Направить запрос в Министерство. Срок – месяц.')).toEqual([
      'Направить запрос в Министерство.'
    ])
  })

  it('короткое начало не запоминает', () => {
    expect(phraseCandidates('Принять.')).toEqual([])
    expect('Принять.'.length).toBeLessThan(MIN_PHRASE_LENGTH)
  })

  it('разбирает абзацы по отдельности', () => {
    expect(
      phraseCandidates('Принять к сведению информацию.\n\nПодготовить предложения по вопросу.')
    ).toHaveLength(2)
  })
})

describe('пополнение набора', () => {
  const text = 'Подготовить справку о выполнении плана до конца месяца.'

  function saveProtocolWith(times: number): void {
    for (let index = 0; index < times; index += 1) {
      createProtocol(protocol({ number: `${index + 1}/ГД`, agenda: [agendaItem(text)] }))
    }
  }

  it('редкая формулировка в набор не попадает', () => {
    saveProtocolWith(2)
    learnFromProtocol(createProtocol(protocol({ number: '99/ГД', agenda: [agendaItem(text)] })))
    // Три вхождения – это ещё не «более трёх раз».
    expect(suggestPhrases('decided', 'Подготовить справку')).toHaveLength(0)
  })

  it('повторившаяся более трёх раз становится подсказкой', () => {
    saveProtocolWith(3)
    const last = createProtocol(protocol({ number: '100/ГД', agenda: [agendaItem(text)] }))
    learnFromProtocol(last)

    const found = suggestPhrases('decided', 'Подготовить справку')
    expect(found).toHaveLength(1)
    expect(found[0]?.text).toBe(text)
    expect(found[0]?.uses).toBeGreaterThan(3)
  })
})
