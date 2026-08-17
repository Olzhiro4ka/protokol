import { describe, expect, it } from 'vitest'
import { stem, stemText, tokenize } from '@main/services/stemmer'

describe('русский стеммер', () => {
  it('сводит падежные формы существительного к одной основе', () => {
    const base = stem('министерство')
    expect(stem('министерства')).toBe(base)
    expect(stem('министерству')).toBe(base)
    expect(stem('министерством')).toBe(base)
    expect(stem('министерстве')).toBe(base)
  })

  it('сводит формы фамилии к одной основе', () => {
    expect(stem('малыгиной')).toBe(stem('малыгина'))
    expect(stem('земляниной')).toBe(stem('землянина'))
    expect(stem('астаховой')).toBe(stem('астахова'))
  })

  /**
   * Snowball снимает за проход только одно окончание, поэтому «иванов» даёт
   * «иван», а «иванову» – «иванов». Для поиска это не помеха: основы связаны
   * отношением «начинается с», а запрос идёт с хвостовой звёздочкой.
   */
  it('оставляет основы связанными префиксом даже там, где они не совпали', () => {
    const pairs: [string, string][] = [
      ['иванов', 'иванову'],
      ['победин', 'победину'],
      ['рябовский', 'рябовскому']
    ]
    for (const [nominative, dative] of pairs) {
      const left = stem(nominative)
      const right = stem(dative)
      expect(left.startsWith(right) || right.startsWith(left)).toBe(true)
    }
  })

  it('сводит формы прилагательного', () => {
    const base = stem('земельный')
    expect(stem('земельных')).toBe(base)
    expect(stem('земельными')).toBe(base)
    expect(stem('земельного')).toBe(base)
  })

  it('различает разные слова', () => {
    expect(stem('договор')).not.toBe(stem('директор'))
    expect(stem('закупка')).not.toBe(stem('заправка'))
  })

  it('приводит ё к е', () => {
    expect(stem('учёт')).toBe(stem('учет'))
  })

  it('не трогает короткие слова', () => {
    expect(stem('до')).toBe('до')
    expect(stem('от')).toBe('от')
  })

  it('не искажает номера и латиницу', () => {
    expect(stem('2/01-23н')).toBe('2/01-23н')
    expect(stem('word')).toBe('word')
  })

  it('разбивает текст на слова так же, как поисковый токенизатор', () => {
    expect(tokenize('Приказ № 2/01-23н от 09.01.2017')).toEqual([
      'приказ',
      '2',
      '01',
      '23н',
      'от',
      '09',
      '01',
      '2017'
    ])
  })

  it('строит строку основ для поискового индекса', () => {
    const result = stemText('Земельных участков')
    expect(result.split(' ')).toEqual([stem('земельных'), stem('участков')])
  })

  it('обрабатывает возвратные глаголы', () => {
    expect(stem('согласовались').startsWith('согласов')).toBe(true)
  })
})
