import { describe, expect, it } from 'vitest'
import {
  dativeSurname,
  dativeWithInitials,
  guessGender,
  initialsOf,
  nameWithInitials,
  surnameWithInitials
} from '../../src/shared/names'

/**
 * Подстановка имён. Дательный падеж нужен блоку РЕШИЛИ: то, что подставится
 * в текст, потом должен опознать разбор поручений.
 */

function person(
  lastName: string,
  firstName: string,
  middleName: string
): {
  lastName: string
  firstName: string
  middleName: string
} {
  return { lastName, firstName, middleName }
}

describe('инициалы и снимок имени', () => {
  it('собирает инициалы и обе формы записи', () => {
    const malygina = person('Малыгина', 'Марина', 'Викторовна')
    expect(initialsOf(malygina)).toBe('М.В.')
    expect(nameWithInitials(malygina)).toBe('М.В. Малыгина')
    expect(surnameWithInitials(malygina)).toBe('Малыгина М.В.')
  })

  it('обходится без отчества и без имени', () => {
    expect(initialsOf(person('Павлюченко', 'Игорь', ''))).toBe('И.')
    expect(nameWithInitials(person('Павлюченко', '', ''))).toBe('Павлюченко')
  })
})

describe('пол по отчеству', () => {
  it('различает отчества', () => {
    expect(guessGender(person('Малыгина', 'Марина', 'Викторовна'))).toBe('female')
    expect(guessGender(person('Победин', 'Иван', 'Михайлович'))).toBe('male')
  })

  it('без отчества смотрит на окончание фамилии', () => {
    expect(guessGender(person('Павлова', 'Е', ''))).toBe('female')
    expect(guessGender(person('Иванов', 'С', ''))).toBe('male')
  })
})

describe('дательный падеж фамилии', () => {
  it('склоняет обычные русские фамилии', () => {
    expect(dativeSurname('Иванов', 'male')).toBe('Иванову')
    expect(dativeSurname('Победин', 'male')).toBe('Победину')
    expect(dativeSurname('Рябовский', 'male')).toBe('Рябовскому')
    expect(dativeSurname('Толстой', 'male')).toBe('Толстому')
    expect(dativeSurname('Гоголь', 'male')).toBe('Гоголю')
    expect(dativeSurname('Малыгина', 'female')).toBe('Малыгиной')
    expect(dativeSurname('Павлова', 'female')).toBe('Павловой')
    expect(dativeSurname('Рябовская', 'female')).toBe('Рябовской')
  })

  it('не трогает несклоняемые', () => {
    expect(dativeSurname('Павлюченко', 'male')).toBe('Павлюченко')
    expect(dativeSurname('Черных', 'female')).toBe('Черных')
    expect(dativeSurname('Дюма', 'male')).not.toBe('Дюма') // мужская на -а склоняется
    expect(dativeSurname('Иванов', 'female')).toBe('Иванов')
  })

  it('склоняет двойную фамилию по частям', () => {
    expect(dativeSurname('Мамин-Сибиряк', 'male')).toBe('Мамину-Сибиряку')
  })

  it('пустая фамилия остаётся пустой', () => {
    expect(dativeSurname('', 'male')).toBe('')
  })

  it('подставляет имя целиком так, как пишут в РЕШИЛИ', () => {
    expect(dativeWithInitials(person('Малыгина', 'Марина', 'Викторовна'))).toBe('Малыгиной М.В.')
    expect(dativeWithInitials(person('Победин', 'Иван', 'Михайлович'))).toBe('Победину И.М.')
  })
})
