import { describe, expect, it } from 'vitest'
import {
  addDays,
  daysBetween,
  endOfMonth,
  formatDate,
  formatDateLong,
  isOverdue,
  makeIso,
  overdueLabel,
  parseRussianDate,
  weekRange
} from '@shared/dates'

describe('форматирование дат', () => {
  it('выводит дату в русском формате', () => {
    expect(formatDate('2017-01-30')).toBe('30.01.2017')
  })

  it('выводит дату словами', () => {
    expect(formatDateLong('2017-02-01')).toBe('1 февраля 2017 г.')
  })

  it('разбирает дату из русского формата', () => {
    expect(parseRussianDate('30.01.2017')).toBe('2017-01-30')
    expect(parseRussianDate('1.2.2017')).toBe('2017-02-01')
  })

  it('отклоняет несуществующую дату', () => {
    expect(parseRussianDate('31.02.2017')).toBeNull()
    expect(makeIso(2017, 2, 31)).toBeNull()
    expect(makeIso(2017, 13, 1)).toBeNull()
  })

  it('пустое значение остаётся пустым', () => {
    expect(formatDate(null)).toBe('')
    expect(formatDate('')).toBe('')
  })
})

describe('арифметика дат', () => {
  it('прибавляет дни через границу месяца', () => {
    expect(addDays('2017-01-30', 10)).toBe('2017-02-09')
  })

  it('находит последний день месяца', () => {
    expect(endOfMonth('2017-01-30')).toBe('2017-01-31')
    expect(endOfMonth('2016-02-10')).toBe('2016-02-29')
  })

  it('считает разницу в днях', () => {
    expect(daysBetween('2017-07-28', '2017-08-04')).toBe(7)
  })

  it('находит границы недели', () => {
    // 04.08.2017 – пятница.
    expect(weekRange('2017-08-04')).toEqual({ from: '2017-07-31', to: '2017-08-06' })
  })

  it('воскресенье относит к своей неделе, а не к следующей', () => {
    expect(weekRange('2017-08-06')).toEqual({ from: '2017-07-31', to: '2017-08-06' })
  })
})

describe('вычисление просрочки', () => {
  const NOW = '2017-08-04'

  it('срок в прошлом и статус в работе – просрочено', () => {
    expect(isOverdue('2017-07-28', 'in_progress', NOW)).toBe(true)
    expect(isOverdue('2017-07-28', 'new', NOW)).toBe(true)
  })

  it('выполненное и отменённое не считаются просроченными', () => {
    expect(isOverdue('2017-07-28', 'done', NOW)).toBe(false)
    expect(isOverdue('2017-07-28', 'cancelled', NOW)).toBe(false)
  })

  it('сегодняшний срок ещё не просрочен', () => {
    expect(isOverdue(NOW, 'new', NOW)).toBe(false)
  })

  it('будущий срок не просрочен', () => {
    expect(isOverdue('2017-08-10', 'new', NOW)).toBe(false)
  })

  it('поручение без срока не просрочено никогда', () => {
    expect(isOverdue(null, 'new', NOW)).toBe(false)
  })

  it('подпись показывает число дней', () => {
    expect(overdueLabel('2017-07-28', NOW)).toBe('просрочено 7 дн.')
  })
})
