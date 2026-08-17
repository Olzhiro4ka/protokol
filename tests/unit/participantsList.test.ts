import { describe, expect, it } from 'vitest'
import type { Person } from '@shared/types'
import { parseParticipantsList, parsedName } from '@shared/participantsList'
import { suggestParticipants } from '@main/services/participantsImport'

/**
 * Список участников приходит из письма в каком угодно виде. Разбор обязан
 * понимать привычные записи и честно признаваться там, где не понял:
 * молча пропущенная строка хуже строки с пояснением.
 */

function person(overrides: Partial<Person>): Person {
  return {
    id: 'p-1',
    lastName: 'Иванов',
    firstName: 'Иван',
    middleName: 'Иванович',
    positionId: null,
    position: 'начальник отдела',
    email: '',
    phone: '',
    active: true,
    ...overrides
  }
}

describe('разбор строки списка', () => {
  const cases: [string, { lastName: string; initials?: string[]; position?: string }][] = [
    [
      'Иванов И.И., начальник отдела',
      { lastName: 'Иванов', initials: ['И', 'И'], position: 'начальник отдела' }
    ],
    [
      'Иванов Иван Иванович - начальник отдела',
      { lastName: 'Иванов', position: 'начальник отдела' }
    ],
    ['И.И. Иванов', { lastName: 'Иванов', initials: ['И', 'И'] }],
    ['Иванов И. И.', { lastName: 'Иванов', initials: ['И', 'И'] }],
    [
      '1. Малыгина М.В., заместитель министра',
      { lastName: 'Малыгина', initials: ['М', 'В'], position: 'заместитель министра' }
    ],
    ['2) Павлюченко И.Ю.', { lastName: 'Павлюченко', initials: ['И', 'Ю'] }],
    ['- Победин И.', { lastName: 'Победин', initials: ['И'] }],
    ['   Мамин-Сибиряк  Д.Н.  ', { lastName: 'Мамин-Сибиряк', initials: ['Д', 'Н'] }],
    ['ИВАНОВ И.И.', { lastName: 'Иванов', initials: ['И', 'И'] }],
    ['Кваша', { lastName: 'Кваша' }],
    [
      'Малыгина М.В. – заместитель министра',
      { lastName: 'Малыгина', initials: ['М', 'В'], position: 'заместитель министра' }
    ],
    [
      'Иванов И.И.,начальник отдела',
      { lastName: 'Иванов', initials: ['И', 'И'], position: 'начальник отдела' }
    ]
  ]

  for (const [source, expected] of cases) {
    it(`понимает «${source.trim()}»`, () => {
      const [line] = parseParticipantsList(source)
      expect(line?.problem).toBe('')
      expect(line?.lastName).toBe(expected.lastName)
      if (expected.initials) expect(line?.initials).toEqual(expected.initials)
      expect(line?.position).toBe(expected.position ?? '')
    })
  }

  it('полное имя разбирает на имя и отчество', () => {
    const [line] = parseParticipantsList('Иванов Иван Иванович')
    expect(line?.firstName).toBe('Иван')
    expect(line?.middleName).toBe('Иванович')
    expect(line?.initials).toEqual([])
  })

  it('должность с запятыми остаётся целой', () => {
    const [line] = parseParticipantsList('Иванов И.И., начальник отдела, к.т.н.')
    expect(line?.position).toBe('начальник отдела, к.т.н.')
  })

  it('пустые строки не попадают в список вовсе', () => {
    expect(parseParticipantsList('\n\n   \n')).toHaveLength(0)
    expect(parseParticipantsList('Иванов И.И.\n\nПетров П.П.')).toHaveLength(2)
  })
})

describe('строки, которые разобрать не удалось', () => {
  const bad: [string, string][] = [
    ['Присутствовали:', 'заголовок'],
    ['John Smith', 'кириллиц'],
    ['———', 'кириллиц'],
    ['по вопросам развития инфраструктуры', 'фамилию'],
    ['Иванов Иван Иванович Иванович Иванович', 'не удалось']
  ]

  for (const [source, hint] of bad) {
    it(`объясняет, почему не понята строка «${source}»`, () => {
      const [line] = parseParticipantsList(source)
      expect(line?.problem).not.toBe('')
      expect(line?.problem).toContain(hint)
    })
  }

  it('строка из одного номера просто пропускается', () => {
    expect(parseParticipantsList('1.\n2)')).toHaveLength(0)
  })
})

describe('показ разобранного', () => {
  it('собирает «Фамилия И.О.» и из инициалов, и из полного имени', () => {
    const [byInitials] = parseParticipantsList('Иванов И.И.')
    const [byFullName] = parseParticipantsList('Малыгина Мария Владимировна')
    expect(byInitials && parsedName(byInitials)).toBe('Иванов И.И.')
    expect(byFullName && parsedName(byFullName)).toBe('Малыгина М.В.')
  })
})

describe('сопоставление со справочником', () => {
  const people = [
    person({ id: 'p-1', lastName: 'Иванов', firstName: 'Иван', middleName: 'Иванович' }),
    person({ id: 'p-2', lastName: 'Иванов', firstName: 'Пётр', middleName: 'Сергеевич' }),
    person({ id: 'p-3', lastName: 'Малыгина', firstName: 'Мария', middleName: 'Владимировна' })
  ]

  it('находит человека по фамилии и инициалам', () => {
    const [row] = suggestParticipants('Малыгина М.В.', people)
    expect(row?.personId).toBe('p-3')
    expect(row?.candidates).toHaveLength(1)
  })

  it('под однофамильцев не подставляет никого, а предлагает выбрать', () => {
    const [row] = suggestParticipants('Иванов', people)
    expect(row?.personId).toBeNull()
    expect(row?.candidates.map((item) => item.id)).toEqual(['p-1', 'p-2'])
  })

  it('инициалы отделяют однофамильцев друг от друга', () => {
    const [row] = suggestParticipants('Иванов П.С.', people)
    expect(row?.personId).toBe('p-2')
  })

  it('незнакомую фамилию оставляет без кандидатов', () => {
    const [row] = suggestParticipants('Сидоров С.С., инженер', people)
    expect(row?.personId).toBeNull()
    expect(row?.candidates).toHaveLength(0)
    expect(row?.line.position).toBe('инженер')
  })

  it('склонённую фамилию узнаёт: «Малыгиной» это Малыгина', () => {
    const [row] = suggestParticipants('Малыгиной М.В.', people)
    expect(row?.personId).toBe('p-3')
  })

  it('непонятую строку не сопоставляет ни с кем', () => {
    const [row] = suggestParticipants('Присутствовали:', people)
    expect(row?.candidates).toHaveLength(0)
    expect(row?.line.problem).not.toBe('')
  })
})
