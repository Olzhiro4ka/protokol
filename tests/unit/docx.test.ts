import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Packer } from 'docx'
import yauzl from 'yauzl'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  AgendaItem,
  DocumentFormat,
  Participant,
  ProtocolFull,
  Task,
  TaskRow
} from '@shared/types'
import { safeFileName, writeDocument } from '@main/services/docx/common'
import { protocolDocument, protocolFileName } from '@main/services/docx/protocol'
import { extractDocument, extractFileName } from '@main/services/docx/extract'
import { taskSummaryDocument } from '@main/services/docx/taskSummary'

/**
 * Проверяем не «файл создался», а его содержимое: распаковываем document.xml
 * и смотрим, что в нём стоит то, что должно стоять по ГОСТ.
 */

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'protokol-docx-'))
  dirs.push(dir)
  return dir
}

const FORMAT: DocumentFormat = {
  font: 'Times New Roman',
  size: 14,
  margins: { left: 20, right: 10, top: 20, bottom: 20 }
}

function participant(
  id: string,
  role: Participant['role'],
  name: string,
  position: string
): Participant {
  return { id, personId: id, role, name, position, note: '', sortOrder: 0 }
}

function agendaItem(id: string, title: string): AgendaItem {
  return {
    id,
    position: 1,
    title,
    speakers: [
      { personId: 'pavl', name: 'И.Ю. Павлюченко' },
      { personId: 'malyg', name: 'М.В. Малыгина' }
    ],
    listened:
      'И.Ю. Павлюченко. 16.01.2017 вступил в силу приказ Министерства имущественных отношений.',
    spoke: 'Уточнение по пункту 3.1.',
    spokePeople: [
      { personId: 'malyg', name: 'М.В. Малыгина', text: '' },
      { personId: 'pavl', name: 'И.Ю. Павлюченко', text: 'Предложено уточнить срок исполнения.' }
    ],
    decided: '1. Принять к сведению информацию.\n2. Малыгиной М.В. сделать запрос до 01.02.2017.'
  }
}

function task(id: string, agendaItemId: string): Task {
  return {
    id,
    protocolId: 'p1',
    agendaItemId,
    itemNumber: '2',
    assigneeId: 'malyg',
    assigneeName: 'М.В. Малыгина',
    text: 'Сделать запрос в Министерство имущественных отношений',
    dueDate: '2017-02-01',
    status: 'new',
    result: '',
    doneAt: null,
    sourceTaskId: null
  }
}

function protocol(): ProtocolFull {
  return {
    id: 'p1',
    number: '1/ГД',
    date: '2017-01-30',
    meetingTypeId: 'gd',
    meetingTypeName: 'Совещание у генерального директора',
    meetingTypeGenitive: 'совещания у генерального директора',
    orgFullName: 'Акционерное общество «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    status: 'signed',
    signedAt: '2017-01-30T15:00:00+03:00',
    templateId: null,
    createdAt: '2017-01-30T10:00:00+03:00',
    updatedAt: '2017-01-30T15:00:00+03:00',
    participants: [
      participant('pobed', 'chair', 'И.М. Победин', 'генеральный директор'),
      participant('sekr', 'secretary', 'О.Н. Ильина', 'секретарь'),
      participant('pavl', 'present', 'И.Ю. Павлюченко', 'начальник юридического отдела'),
      participant('malyg', 'present', 'М.В. Малыгина', 'юрисконсульт')
    ],
    agenda: [agendaItem('a1', 'О приказе Министерства имущественных отношений')],
    tasks: [task('t1', 'a1')],
    tags: []
  }
}

/** Достаёт один файл из готового docx. */
function zipEntry(path: string, name: string): Promise<string> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) {
        reject(error ?? new Error('архив не открылся'))
        return
      }
      zip.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName !== name) {
          zip.readEntry()
          return
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error('поток не открылся'))
            return
          }
          const chunks: Buffer[] = []
          stream.on('data', (chunk: Buffer) => chunks.push(chunk))
          stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
          stream.on('error', reject)
        })
      })
      zip.on('end', () => reject(new Error(`в архиве нет ${name}`)))
      zip.on('error', reject)
      zip.readEntry()
    })
  })
}

function documentXml(path: string): Promise<string> {
  return zipEntry(path, 'word/document.xml')
}

/** Текст документа без разметки – так удобнее проверять порядок частей. */
function plainText(xml: string): string {
  return xml
    .replace(/<w:p[ >]/g, '\n<w:p ')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+/g, ' ')
}

describe('выгрузка протокола в Word', () => {
  it('кладёт файл на место и даёт ему имя по номеру и дате', async () => {
    const dir = freshDir()
    const file = await writeDocument(
      protocolDocument(protocol(), FORMAT),
      dir,
      protocolFileName(protocol())
    )
    expect(file.name).toBe('Протокол № 1-ГД от 30.01.2017.docx')
    expect(file.size).toBeGreaterThan(1000)
    expect(readFileSync(file.path).slice(0, 2).toString('latin1')).toBe('PK')
  })

  it('печатает шапку в порядке ГОСТ', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const text = plainText(await documentXml(file.path))

    const org = text.indexOf('АКЦИОНЕРНОЕ ОБЩЕСТВО')
    const word = text.indexOf('ПРОТОКОЛ')
    const date = text.indexOf('30.01.2017')
    const city = text.indexOf('Москва')
    const kind = text.indexOf('совещания у генерального директора')

    expect(org).toBeGreaterThanOrEqual(0)
    expect(org).toBeLessThan(word)
    expect(word).toBeLessThan(date)
    expect(date).toBeLessThan(city)
    expect(city).toBeLessThan(kind)
  })

  it('содержит номер, состав, повестку и три части каждого вопроса', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const text = plainText(await documentXml(file.path))

    expect(text).toContain('№ 1/ГД')
    expect(text).toContain('Председательствующий - И.М. Победин')
    expect(text).toContain('Секретарь - О.Н. Ильина')
    expect(text).toContain('Присутствовали:')
    expect(text).toContain('начальник юридического отдела')
    expect(text).toContain('ПОВЕСТКА ДНЯ:')
    expect(text).toContain('СЛУШАЛИ:')
    expect(text).toContain('ВЫСТУПИЛИ:')
    expect(text).toContain('РЕШИЛИ:')
  })

  it('перечисляет всех докладчиков вопроса', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const text = plainText(await documentXml(file.path))

    expect(text).toContain('Докладчики - И.Ю. Павлюченко, М.В. Малыгина.')
  })

  it('печатает реплику каждого выступившего отдельным абзацем', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const text = plainText(await documentXml(file.path))

    // Общий абзац: те, за кем своей реплики не записано, плюс текст блока.
    expect(text).toContain('М.В. Малыгина. Уточнение по пункту 3.1.')
    expect(text).toContain('И.Ю. Павлюченко. Предложено уточнить срок исполнения.')
  })

  it('состав участников выводится таблицей без границ', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const xml = await documentXml(file.path)

    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('w:val="none"')
  })

  it('поля страницы и шрифт берутся из настроек', async () => {
    const dir = freshDir()
    const file = await writeDocument(
      protocolDocument(protocol(), { ...FORMAT, font: 'Arial', size: 12 }),
      dir,
      'p.docx'
    )
    const xml = await documentXml(file.path)
    const styles = await zipEntry(file.path, 'word/styles.xml')

    // 20 мм левого поля – 1133 твипа, 10 мм правого – 566.
    expect(xml).toContain('w:left="1133"')
    expect(xml).toContain('w:right="566"')
    // Кегль 12 пт – 24 половины пункта, шрифт лежит в стилях документа.
    expect(styles).toContain('Arial')
    expect(styles).toContain('w:val="24"')
  })

  it('нумерует страницы со второй, номер стоит в колонтитуле', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const xml = await documentXml(file.path)

    // Своя титульная страница – значит, на первой странице номера нет.
    expect(xml).toContain('<w:titlePg')
    expect(xml).toContain('w:type="first"')
    expect(xml).toContain('w:type="default"')

    // Колонтитула два: обычный с полем PAGE и пустой для первой страницы.
    const first = await zipEntry(file.path, 'word/header1.xml')
    const second = await zipEntry(file.path, 'word/header2.xml')
    const withNumber = [first, second].filter((part) => part.includes('PAGE'))
    expect(withNumber).toHaveLength(1)
    // Номер страницы – поле PAGE, а не набранная руками цифра.
    expect(withNumber[0]).toContain('w:fldChar')
  })

  it('подписи стоят в конце', async () => {
    const dir = freshDir()
    const file = await writeDocument(protocolDocument(protocol(), FORMAT), dir, 'p.docx')
    const text = plainText(await documentXml(file.path))

    expect(text.lastIndexOf('Председательствующий')).toBeGreaterThan(text.indexOf('РЕШИЛИ:'))
    expect(text.lastIndexOf('О.Н. Ильина')).toBeGreaterThan(text.indexOf('РЕШИЛИ:'))
  })
})

describe('выписка из протокола', () => {
  it('называется ВЫПИСКА и содержит только поручения этого человека', async () => {
    const dir = freshDir()
    const full = protocol()
    const malygina = full.participants[3]
    if (!malygina) throw new Error('участник не найден')

    const file = await writeDocument(
      extractDocument(full, malygina, FORMAT),
      dir,
      extractFileName(full, malygina)
    )
    const text = plainText(await documentXml(file.path))

    expect(file.name).toContain('Выписка из протокола')
    expect(text).toContain('ВЫПИСКА ИЗ ПРОТОКОЛА')
    expect(text).toContain('Выписка выдана: М.В. Малыгина')
    expect(text).toContain('Сделать запрос в Министерство имущественных отношений')
    expect(text).toContain('Срок 01.02.2017')
  })

  it('честно сообщает, когда за человеком ничего не числится', async () => {
    const dir = freshDir()
    const full = protocol()
    const chair = full.participants[0]
    if (!chair) throw new Error('участник не найден')

    const file = await writeDocument(extractDocument(full, chair, FORMAT), dir, 'v.docx')
    const text = plainText(await documentXml(file.path))

    expect(text).toContain('не значится')
  })
})

describe('сводка поручений', () => {
  const row: TaskRow = {
    ...task('t1', 'a1'),
    protocolNumber: '1/ГД',
    protocolDate: '2017-01-30',
    tags: [],
    overdue: true
  }

  it('печатает таблицу с итогами и отмечает просрочку', async () => {
    const dir = freshDir()
    const file = await writeDocument(
      taskSummaryDocument([row], {
        organization: { fullName: 'АО «Ресурс»', shortName: 'АО «Ресурс»', city: 'Москва' },
        person: null,
        periodFrom: '2017-01-01',
        periodTo: '2017-12-31',
        format: FORMAT
      }),
      dir,
      'svodka.docx'
    )
    const text = plainText(await documentXml(file.path))

    expect(text).toContain('СВОДКА ПОРУЧЕНИЙ')
    expect(text).toContain('Период: с 01.01.2017 по 31.12.2017')
    expect(text).toContain('новое, просрочено')
    expect(text).toContain('Всего поручений: 1')
  })

  it('на пустом наборе не делает пустую таблицу', async () => {
    const dir = freshDir()
    const file = await writeDocument(
      taskSummaryDocument([], {
        organization: { fullName: '', shortName: '', city: '' },
        person: null,
        periodFrom: null,
        periodTo: null,
        format: FORMAT
      }),
      dir,
      'svodka.docx'
    )
    const xml = await documentXml(file.path)

    expect(xml).not.toContain('<w:tbl>')
    expect(plainText(xml)).toContain('не попало ни одного поручения')
  })
})

describe('имена файлов', () => {
  it('косая черта из номера протокола не уходит в имя файла', () => {
    expect(safeFileName('Протокол № 1/ГД.docx')).toBe('Протокол № 1-ГД.docx')
  })

  it('документ пакуется в zip, а не в что-то иное', async () => {
    const buffer = await Packer.toBuffer(protocolDocument(protocol(), FORMAT))
    expect(buffer.slice(0, 2).toString('latin1')).toBe('PK')
  })
})
