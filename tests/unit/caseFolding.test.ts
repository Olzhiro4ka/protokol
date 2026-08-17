import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeContext, ctx, initContext } from '@main/db/context'
import { createPerson, suggestPeople } from '@main/db/repositories/people'
import { createProtocol, listProtocols } from '@main/db/repositories/protocols'
import { ensureDataDirLayout } from '@main/services/dataDir'

/**
 * Встроенная в SQLite функция lower() приводит к нижнему регистру только
 * латиницу. Русский текст она оставляет как есть, поэтому поиск по фамилии
 * и по слову молча не находил ничего. Здесь проверяется замена – ru_lower.
 */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-case-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

describe('регистр в русском тексте', () => {
  it('ru_lower опускает регистр кириллицы, встроенный lower – нет', () => {
    const row = ctx()
      .db.prepare("SELECT lower('Малыгина') AS built_in, ru_lower('Малыгина') AS ours")
      .get() as { built_in: string; ours: string }

    expect(row.built_in).toBe('Малыгина')
    expect(row.ours).toBe('малыгина')
  })

  it('подсказка по фамилии срабатывает независимо от регистра ввода', () => {
    createPerson({
      lastName: 'Малыгина',
      firstName: 'Мария',
      middleName: 'Викторовна',
      position: 'директор по правовым вопросам',
      email: '',
      phone: '',
      active: true
    })

    expect(suggestPeople('малыг').map((person) => person.lastName)).toEqual(['Малыгина'])
    expect(suggestPeople('Малыг').map((person) => person.lastName)).toEqual(['Малыгина'])
    expect(suggestPeople('МАЛЫГ').map((person) => person.lastName)).toEqual(['Малыгина'])
  })

  it('быстрый поиск по таблице протоколов не зависит от регистра', () => {
    createProtocol({
      number: '1/ГД',
      date: '2017-01-30',
      meetingTypeId: null,
      orgFullName: 'АО «Ресурс»',
      orgShortName: 'АО «Ресурс»',
      city: 'Москва',
      templateId: null,
      participants: [],
      agenda: [
        {
          id: null,
          title: 'О приказе Министерства имущественных отношений',
          speakers: [],
          listened: '',
          spoke: '',
          spokePeople: [],
          decided: ''
        }
      ]
    })

    expect(listProtocols({ query: 'министерства' })).toHaveLength(1)
    expect(listProtocols({ query: 'МИНИСТЕРСТВА' })).toHaveLength(1)
    expect(listProtocols({ query: 'гд' })).toHaveLength(1)
  })
})
