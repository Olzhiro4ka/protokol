import { describe, expect, it } from 'vitest'
import { DEFAULT_NUMBERING, applyTemplate, nextNumber, sequenceOf } from '@main/services/numbering'

const GD = { code: 'ГД' }

describe('генератор номеров протоколов', () => {
  it('на пустой базе даёт первый номер', () => {
    expect(
      nextNumber({
        template: DEFAULT_NUMBERING,
        year: '2017',
        meetingType: GD,
        existingNumbers: []
      })
    ).toBe('1/ГД')
  })

  it('продолжает нумерацию своего вида совещания', () => {
    expect(
      nextNumber({
        template: DEFAULT_NUMBERING,
        year: '2017',
        meetingType: GD,
        existingNumbers: ['1/ГД', '2/ГД', '1/ЗК']
      })
    ).toBe('3/ГД')
  })

  it('ведёт нумерацию видов независимо', () => {
    expect(
      nextNumber({
        template: DEFAULT_NUMBERING,
        year: '2017',
        meetingType: { code: 'ЗК' },
        existingNumbers: ['1/ГД', '2/ГД', '3/ГД']
      })
    ).toBe('1/ЗК')
  })

  it('не переиспользует дыры в нумерации', () => {
    expect(
      nextNumber({
        template: DEFAULT_NUMBERING,
        year: '2017',
        meetingType: GD,
        existingNumbers: ['1/ГД', '5/ГД']
      })
    ).toBe('6/ГД')
  })

  it('работает без вида совещания', () => {
    expect(
      nextNumber({
        template: DEFAULT_NUMBERING,
        year: '2017',
        meetingType: null,
        existingNumbers: ['1', '2']
      })
    ).toBe('3')
  })

  it('подставляет год в шаблон', () => {
    expect(
      nextNumber({
        template: '{вид}-{номер}-{год}',
        year: '2017',
        meetingType: GD,
        existingNumbers: ['ГД-7-2017']
      })
    ).toBe('ГД-8-2017')
  })

  it('на пустом шаблоне берёт значение по умолчанию', () => {
    expect(
      nextNumber({ template: '   ', year: '2017', meetingType: GD, existingNumbers: [] })
    ).toBe('1/ГД')
  })

  it('игнорирует номера без цифр', () => {
    expect(
      nextNumber({
        template: DEFAULT_NUMBERING,
        year: '2017',
        meetingType: GD,
        existingNumbers: ['б/н ГД']
      })
    ).toBe('1/ГД')
  })

  it('подставляет значения в шаблон', () => {
    expect(applyTemplate('{номер}/{вид}', { number: 4, code: 'ОТ', year: '2020' })).toBe('4/ОТ')
  })

  it('вытаскивает порядковый номер из строки', () => {
    expect(sequenceOf('12/ГД')).toBe(12)
    expect(sequenceOf('ГД-7')).toBe(7)
    expect(sequenceOf('б/н')).toBeNull()
  })
})
