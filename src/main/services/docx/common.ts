import {
  AlignmentType,
  Document,
  Header,
  PageNumber,
  Packer,
  Paragraph,
  TabStopType,
  TextRun,
  convertMillimetersToTwip
} from 'docx'
import type { FileChild } from 'docx'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DocumentFormat, ExportedFile } from '../../../shared/types'

/**
 * Общая часть трёх генераторов Word: поля страницы, шрифт и кегль из настроек,
 * абзацы и двухколоночные строки на позициях табуляции.
 *
 * Ширина полосы набора считается из формата A4 и полей: правая позиция
 * табуляции должна попадать ровно на правое поле, иначе номер протокола и
 * подписи не встанут по краю.
 */

const A4_WIDTH_MM = 210

export interface DocContext {
  format: DocumentFormat
  /** Правая позиция табуляции в твипах. */
  rightTab: number
}

export function docContext(format: DocumentFormat): DocContext {
  const width = A4_WIDTH_MM - format.margins.left - format.margins.right
  return { format, rightTab: convertMillimetersToTwip(width) }
}

/** Кегль в половинах пункта – так его задаёт формат Word. */
export function halfPoints(format: DocumentFormat): number {
  return Math.round(format.size * 2)
}

interface LineOptions {
  bold?: boolean
  center?: boolean
  /** Отступ первой строки абзаца, 1,25 см. */
  indent?: boolean
  /** Разрядка в двадцатых долях пункта – для слова ПРОТОКОЛ. */
  spacing?: number
  /** Пустое место перед абзацем в пунктах. */
  before?: number
  after?: number
  allCaps?: boolean
}

export function line(text: string, options: LineOptions = {}): Paragraph {
  return new Paragraph({
    alignment: options.center ? AlignmentType.CENTER : AlignmentType.BOTH,
    indent: options.indent ? { firstLine: convertMillimetersToTwip(12.5) } : undefined,
    spacing: {
      before: options.before ? options.before * 20 : undefined,
      after: options.after ? options.after * 20 : 0
    },
    children: [
      new TextRun({
        text,
        bold: options.bold,
        allCaps: options.allCaps,
        characterSpacing: options.spacing
      })
    ]
  })
}

/** Пустая строка – межстрочные интервалы в ГОСТ задаются именно так. */
export function blank(): Paragraph {
  return new Paragraph({ children: [new TextRun('')] })
}

/**
 * Строка из двух частей: левая у левого поля, правая у правого.
 * Так печатаются «дата – номер» и подписи.
 */
export function twoColumns(ctx: DocContext, left: string, right: string): Paragraph {
  return new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: ctx.rightTab }],
    children: [new TextRun(left), new TextRun({ text: `\t${right}` })]
  })
}

/** Текст в несколько абзацев: пустые строки исходника не порождают пустых абзацев. */
export function multiline(text: string, options: LineOptions = {}): Paragraph[] {
  const parts = text
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length === 0) return []
  return parts.map((part) => line(part, options))
}

/**
 * Номер страницы посередине верхнего поля – ГОСТ Р 7.0.97-2016, п. 4.9.
 * На первой странице номер не ставится, поэтому у раздела свой пустой
 * колонтитул для титульной страницы.
 */
function pageNumberHeader(): Header {
  return new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT] })]
      })
    ]
  })
}

function firstPageHeader(): Header {
  return new Header({ children: [new Paragraph({ children: [new TextRun('')] })] })
}

/** Собирает документ с полями и шрифтом из настроек. */
export function buildDocument(format: DocumentFormat, children: FileChild[]): Document {
  return new Document({
    styles: {
      default: {
        document: {
          run: { font: format.font, size: halfPoints(format) },
          paragraph: { spacing: { line: 240, after: 0 } }
        }
      }
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            margin: {
              top: convertMillimetersToTwip(format.margins.top),
              bottom: convertMillimetersToTwip(format.margins.bottom),
              left: convertMillimetersToTwip(format.margins.left),
              right: convertMillimetersToTwip(format.margins.right)
            }
          }
        },
        headers: { default: pageNumberHeader(), first: firstPageHeader() },
        children
      }
    ]
  })
}

/** Имя файла без символов, запрещённых в файловых системах. */
export function safeFileName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function writeDocument(
  document: Document,
  dir: string,
  fileName: string
): Promise<ExportedFile> {
  const path = join(dir, safeFileName(fileName))
  mkdirSync(dirname(path), { recursive: true })
  const buffer = await Packer.toBuffer(document)
  writeFileSync(path, buffer)
  return { path, name: safeFileName(fileName), size: buffer.length }
}
