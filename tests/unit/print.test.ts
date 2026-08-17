import { describe, expect, it } from 'vitest'
import { pdfName, printHash } from '@shared/print'

/**
 * Адрес окна печати собирает main, а разбирает окно. Проверяем ровно это:
 * что в адрес попадает всё, что нужно листу, и ничего лишнего.
 */

describe('адрес листа для печати', () => {
  it('несёт вид документа, протокол и метку окна', () => {
    const hash = printHash({ kind: 'protocol', protocolId: 'p-1' }, 'tok-1')
    expect(hash.startsWith('/print/p-1?')).toBe(true)

    const query = new URLSearchParams(hash.slice(hash.indexOf('?')))
    expect(query.get('kind')).toBe('protocol')
    expect(query.get('token')).toBe('tok-1')
    expect(query.get('personId')).toBeNull()
  })

  it('для выписки добавляет человека', () => {
    const hash = printHash({ kind: 'extract', protocolId: 'p-1', personId: 'chel-7' }, 'tok')
    const query = new URLSearchParams(hash.slice(hash.indexOf('?')))
    expect(query.get('kind')).toBe('extract')
    expect(query.get('personId')).toBe('chel-7')
  })

  it('для сводки поручений обходится без протокола, но несёт период', () => {
    const hash = printHash(
      { kind: 'tasks', periodFrom: '2026-01-01', periodTo: '2026-03-31' },
      'tok'
    )
    expect(hash.startsWith('/print/none?')).toBe(true)

    const query = new URLSearchParams(hash.slice(hash.indexOf('?')))
    expect(query.get('from')).toBe('2026-01-01')
    expect(query.get('to')).toBe('2026-03-31')
  })

  it('не ломается на идентификаторе со служебными символами', () => {
    const hash = printHash({ kind: 'protocol', protocolId: 'a b/c?d' }, 'tok')
    expect(hash).toContain('/print/a%20b%2Fc%3Fd?')
  })

  it('пустые поля в адрес не попадают', () => {
    const hash = printHash(
      { kind: 'protocol', protocolId: 'p-1', personId: null, periodFrom: '', periodTo: null },
      'tok'
    )
    const query = new URLSearchParams(hash.slice(hash.indexOf('?')))
    expect(query.get('personId')).toBeNull()
    expect(query.get('from')).toBeNull()
    expect(query.get('to')).toBeNull()
  })
})

describe('имя файла PDF', () => {
  it('повторяет имя Word-версии того же документа', () => {
    expect(pdfName('Протокол № 1-ГД от 30.01.2017.docx')).toBe('Протокол № 1-ГД от 30.01.2017.pdf')
    expect(pdfName('Выписка из протокола № 1-ГД - М.В. Малыгина.docx')).toBe(
      'Выписка из протокола № 1-ГД - М.В. Малыгина.pdf'
    )
  })

  it('не трогает имя без расширения docx', () => {
    expect(pdfName('Сводка поручений')).toBe('Сводка поручений')
  })
})
