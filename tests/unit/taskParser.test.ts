import { describe, expect, it } from 'vitest'
import type { Person } from '@shared/types'
import {
  findDue,
  findNames,
  parseDecided,
  splitDecided,
  surnameBase
} from '@main/services/taskParser'

/** Справочник для разбора: восемь человек, как в демонстрационных данных. */
function person(
  id: string,
  lastName: string,
  firstName: string,
  middleName: string,
  position = ''
): Person {
  return {
    id,
    lastName,
    firstName,
    middleName,
    positionId: null,
    position,
    email: '',
    phone: '',
    active: true
  }
}

const PEOPLE: Person[] = [
  person('p1', 'Малыгина', 'Марина', 'Викторовна', 'директор по правовым вопросам'),
  person('p2', 'Иванов', 'Сергей', 'Владимирович', 'директор по реализации'),
  person('p3', 'Победин', 'Иван', 'Михайлович', 'директор по производству'),
  person('p4', 'Землянина', 'Анна', 'Владимировна'),
  person('p5', 'Павлюченко', 'Игорь', 'Юрьевич'),
  person('p6', 'Павлова', 'Елена', 'Анатольевна'),
  person('p7', 'Иванов', 'Игорь', 'Петрович'),
  person('p8', 'Астахова', 'Вера', 'Сергеевна')
]

const DATE = '2017-01-30'

describe('основа фамилии', () => {
  it('отрезает окончание дательного падежа', () => {
    expect(surnameBase('Малыгиной')).toBe(surnameBase('Малыгина'))
    expect(surnameBase('Иванову')).toBe(surnameBase('Иванов'))
    expect(surnameBase('Победину')).toBe(surnameBase('Победин'))
    expect(surnameBase('Земляниной')).toBe(surnameBase('Землянина'))
  })

  it('не трогает несклоняемую фамилию', () => {
    expect(surnameBase('Павлюченко')).toBe('павлюченко')
  })

  it('не отрезает окончание у короткой фамилии', () => {
    expect(surnameBase('Ли')).toBe('ли')
  })
})

describe('поиск фамилий с инициалами', () => {
  it('находит фамилию с двумя инициалами', () => {
    const found = findNames('Малыгиной М.В. сделать запрос')
    expect(found).toHaveLength(1)
    expect(found[0]?.surname).toBe('Малыгиной')
    expect(found[0]?.initials).toEqual(['М', 'В'])
  })

  it('находит несколько фамилий в одном пункте', () => {
    const found = findNames('Иванову С.В. и Победину И.М. подготовить справку')
    expect(found.map((item) => item.surname)).toEqual(['Иванову', 'Победину'])
  })

  it('находит фамилию с одним инициалом', () => {
    const found = findNames('Астаховой В. подготовить выписку')
    expect(found[0]?.initials).toEqual(['В'])
  })
})

describe('разбор срока', () => {
  it('понимает «до 01.02.2017»', () => {
    expect(findDue('сделать запрос до 01.02.2017', DATE)?.date).toBe('2017-02-01')
  })

  it('понимает «в срок до 15.03» и берёт год протокола', () => {
    expect(findDue('в срок до 15.03 представить отчёт', DATE)?.date).toBe('2017-03-15')
  })

  it('переносит срок без года на следующий год, если он уже прошёл', () => {
    expect(findDue('до 15.01 представить отчёт', DATE)?.date).toBe('2018-01-15')
  })

  it('понимает «до 1 февраля 2017 г.»', () => {
    expect(findDue('до 1 февраля 2017 г. подготовить справку', DATE)?.date).toBe('2017-02-01')
  })

  it('понимает срок словами без года', () => {
    expect(findDue('до 3 марта представить план', DATE)?.date).toBe('2017-03-03')
  })

  it('понимает «в течение 10 дней» и считает от даты протокола', () => {
    expect(findDue('в течение 10 дней подготовить отчёт', DATE)?.date).toBe('2017-02-09')
  })

  it('понимает «до конца месяца»', () => {
    expect(findDue('до конца месяца представить план', DATE)?.date).toBe('2017-01-31')
  })

  it('возвращает null, если срока нет', () => {
    expect(findDue('подготовить справку', DATE)).toBeNull()
  })

  it('помечает несуществующую дату как неразобранную', () => {
    const due = findDue('до 31.02.2017 подготовить справку', DATE)
    expect(due?.unclear).toBe(true)
    expect(due?.date).toBeNull()
  })
})

describe('разбиение блока РЕШИЛИ', () => {
  it('делит нумерованный текст по номерам', () => {
    const items = splitDecided('1. Первое решение.\n2. Второе решение.')
    expect(items).toHaveLength(2)
    expect(items[0]?.number).toBe('1')
    expect(items[1]?.text).toBe('Второе решение.')
  })

  it('делит ненумерованный текст по абзацам', () => {
    const items = splitDecided('Первый абзац.\n\nВторой абзац.')
    expect(items.map((item) => item.text)).toEqual(['Первый абзац.', 'Второй абзац.'])
  })

  it('на пустом тексте возвращает пустой список', () => {
    expect(splitDecided('   ')).toEqual([])
  })
})

describe('разбор РЕШИЛИ на поручения', () => {
  const DEMO =
    '1. Принять к сведению приказ Министерства имущественных отношений от 09.01.2017 № 2/01-23н «О предоставлении в пользование земельных участков».\n' +
    '2. Малыгиной М.В. сделать запрос в Министерство имущественных отношений для уточнения п. 3.1 приказа до 01.02.2017.'

  it('на демонстрационном протоколе даёт ровно одно поручение', () => {
    const parsed = parseDecided(DEMO, DATE, PEOPLE)
    expect(parsed).toHaveLength(1)
  })

  it('узнаёт исполнителя и срок демонстрационного пункта', () => {
    const [task] = parseDecided(DEMO, DATE, PEOPLE)
    expect(task?.assigneeId).toBe('p1')
    expect(task?.dueDate).toBe('2017-02-01')
    expect(task?.itemNumber).toBe('2')
    expect(task?.needsReview).toBe(false)
  })

  it('вычищает из текста исполнителя и срок', () => {
    const [task] = parseDecided(DEMO, DATE, PEOPLE)
    expect(task?.text).toBe(
      'Сделать запрос в Министерство имущественных отношений для уточнения п. 3.1 приказа'
    )
  })

  it('пункт-констатацию поручением не считает', () => {
    const parsed = parseDecided('1. Принять к сведению приказ № 2/01-23н.', DATE, PEOPLE)
    expect(parsed).toEqual([])
  })

  it('создаёт по поручению на каждого исполнителя в пункте', () => {
    const parsed = parseDecided(
      '1. Победину И.М. и Земляниной А.В. подготовить справку до 10.02.2017.',
      DATE,
      PEOPLE
    )
    expect(parsed).toHaveLength(2)
    expect(parsed.map((task) => task.assigneeId).sort()).toEqual(['p3', 'p4'])
  })

  it('предлагает поручение без срока и говорит об этом', () => {
    const [task] = parseDecided('1. Малыгиной М.В. подготовить справку.', DATE, PEOPLE)
    expect(task?.dueDate).toBeNull()
    expect(task?.assigneeId).toBe('p1')
    expect(task?.reviewReason).toContain('срок не указан')
  })

  it('при неоднозначной фамилии оставляет исполнителя пустым', () => {
    const parsed = parseDecided('1. Иванову подготовить справку до 10.02.2017.', DATE, PEOPLE)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.assigneeId).toBeNull()
    expect(parsed[0]?.needsReview).toBe(true)
  })

  it('по инициалам различает однофамильцев', () => {
    const [task] = parseDecided('1. Иванову С.В. подготовить справку до 10.02.2017.', DATE, PEOPLE)
    expect(task?.assigneeId).toBe('p2')
  })

  it('неизвестную фамилию помечает как требующую уточнения', () => {
    const [task] = parseDecided('1. Сидорову П.П. подготовить справку до 10.02.2017.', DATE, PEOPLE)
    expect(task?.assigneeId).toBeNull()
    expect(task?.needsReview).toBe(true)
    expect(task?.reviewReason).toContain('справочнике')
  })

  it('предлагает поручение со сроком, но без фамилии', () => {
    const [task] = parseDecided('1. Подготовить справку до 10.02.2017.', DATE, PEOPLE)
    expect(task?.assigneeId).toBeNull()
    expect(task?.dueDate).toBe('2017-02-10')
    expect(task?.reviewReason).toContain('исполнитель не указан')
  })

  it('понимает относительный срок в пункте', () => {
    const [task] = parseDecided('1. Победину И.М. представить акт в течение 20 дней.', DATE, PEOPLE)
    expect(task?.dueDate).toBe('2017-02-19')
  })

  it('понимает срок словами в пункте', () => {
    const [task] = parseDecided(
      '1. Земляниной А.В. провести инструктаж до 15 февраля 2017 г.',
      DATE,
      PEOPLE
    )
    expect(task?.dueDate).toBe('2017-02-15')
  })

  it('разбирает несколько пунктов подряд', () => {
    const parsed = parseDecided(
      '1. Принять к сведению отчёт.\n' +
        '2. Иванову С.В. согласовать план до 10.02.2017.\n' +
        '3. Павловой Е.А. представить график до конца месяца.',
      DATE,
      PEOPLE
    )
    expect(parsed).toHaveLength(2)
    expect(parsed[0]?.itemNumber).toBe('2')
    expect(parsed[1]?.dueDate).toBe('2017-01-31')
  })

  it('разбирает ненумерованный текст по абзацам', () => {
    const parsed = parseDecided(
      'Малыгиной М.В. проверить договор до 10.02.2017.\n\nПринять к сведению справку.',
      DATE,
      PEOPLE
    )
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.assigneeId).toBe('p1')
  })

  it('на пустом тексте не предлагает ничего', () => {
    expect(parseDecided('', DATE, PEOPLE)).toEqual([])
  })

  it('начинает текст поручения с прописной буквы', () => {
    const [task] = parseDecided(
      '1. Малыгиной М.В. проверить договор поставки до 10.02.2017.',
      DATE,
      PEOPLE
    )
    expect(task?.text).toBe('Проверить договор поставки')
  })

  it('не путает номер приказа с номером пункта', () => {
    const parsed = parseDecided(
      '1. Малыгиной М.В. уточнить п. 3.1 приказа № 2/01-23н до 01.02.2017.',
      DATE,
      PEOPLE
    )
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.itemNumber).toBe('1')
  })
})
