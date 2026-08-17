import { describe, expect, it } from 'vitest'
import { plural, withCount } from '@shared/plural'

describe('русские окончания при числах', () => {
  const form = (count: number): string => plural(count, 'совпадение', 'совпадения', 'совпадений')

  it('единственное число', () => {
    expect(form(1)).toBe('совпадение')
    expect(form(21)).toBe('совпадение')
    expect(form(101)).toBe('совпадение')
  })

  it('от двух до четырёх', () => {
    expect(form(2)).toBe('совпадения')
    expect(form(4)).toBe('совпадения')
    expect(form(22)).toBe('совпадения')
    expect(form(103)).toBe('совпадения')
  })

  it('множественное число', () => {
    expect(form(0)).toBe('совпадений')
    expect(form(5)).toBe('совпадений')
    expect(form(20)).toBe('совпадений')
    expect(form(100)).toBe('совпадений')
  })

  it('подросток от одиннадцати до четырнадцати – всегда множественное', () => {
    expect(form(11)).toBe('совпадений')
    expect(form(12)).toBe('совпадений')
    expect(form(14)).toBe('совпадений')
    expect(form(111)).toBe('совпадений')
  })

  it('число вместе со словом', () => {
    expect(withCount(1, 'протокол', 'протокола', 'протоколов')).toBe('1 протокол')
    expect(withCount(3, 'протокол', 'протокола', 'протоколов')).toBe('3 протокола')
    expect(withCount(11, 'протокол', 'протокола', 'протоколов')).toBe('11 протоколов')
  })
})
