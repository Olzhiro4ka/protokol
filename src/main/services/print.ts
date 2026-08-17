import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, app } from 'electron'
import type {
  ExportedFile,
  PrintDialogResult,
  PrintRequest,
  ProtocolFull
} from '../../shared/types'
import { pdfName, printHash } from '../../shared/print'
import { getPerson } from '../db/repositories/people'
import { getProtocol } from '../db/repositories/protocols'
import { defaultExportDir } from './docx'
import { safeFileName } from './docx/common'
import { extractFileName } from './docx/extract'
import { protocolFileName } from './docx/protocol'
import { taskSummaryFileName } from './docx/taskSummary'
import { logInfo } from './log'

/**
 * Печать и PDF. Документ рисуется в отдельном скрытом окне по маршруту
 * #/print/:id теми же компонентами, что и предпросмотр на экране: печать из
 * основного окна через @media print разошлась бы и с экраном, и с .docx.
 *
 * Окно живёт ровно столько, сколько нужно на один документ, и уничтожается
 * в любом случае – и после успеха, и после ошибки.
 */

/** Сколько ждём, пока окно сообщит, что документ разложен по страницам. */
const READY_TIMEOUT_MS = 15_000

/** Окно шире листа A4 при 96 dpi: разметка не должна поджиматься по ширине. */
const WINDOW_SIZE = { width: 900, height: 1300 }

/** Токены окон, которые ещё не сообщили о готовности. */
const pending = new Map<string, () => void>()

/**
 * Окно докладывает о готовности само, каналом. Опрашивать его извне через
 * executeJavaScript нельзя: это обход политики безопасности содержимого.
 */
export function printReady(token: string): boolean {
  const done = pending.get(token)
  if (!done) return false
  pending.delete(token)
  done()
  return true
}

/** Имя файла PDF: то же, что у Word-версии того же документа. */
export function printFileName(request: PrintRequest): string {
  if (request.kind === 'protocol') {
    return asPdf(protocolFileName(requireProtocol(request.protocolId)))
  }
  if (request.kind === 'extract') {
    const protocol = requireProtocol(request.protocolId)
    const participant = protocol.participants.find(
      (person) => person.personId === request.personId || person.id === request.personId
    )
    if (!participant) {
      throw new Error('Этот человек не значится участником протокола, выписку делать не из чего')
    }
    return asPdf(extractFileName(protocol, participant))
  }
  const person = request.personId ? getPerson(request.personId) : null
  if (request.personId && !person) throw new Error('Человек не найден в справочнике')
  return asPdf(taskSummaryFileName(person))
}

function asPdf(name: string): string {
  return safeFileName(pdfName(name))
}

function requireProtocol(id: string | null | undefined): ProtocolFull {
  if (!id) throw new Error('Не выбран протокол для печати')
  const protocol = getProtocol(id)
  if (!protocol) throw new Error('Протокол не найден, возможно он удалён')
  return protocol
}

/**
 * Поля листа заданы отступами внутри страницы, поэтому у самого PDF полей
 * нет: иначе поля сложились бы дважды и документ разошёлся бы с .docx.
 */
export function pdfOptions(): Electron.PrintToPDFOptions {
  return {
    pageSize: 'A4',
    printBackground: false,
    landscape: false,
    displayHeaderFooter: false,
    margins: { top: 0, bottom: 0, left: 0, right: 0 }
  }
}

/** То же и для системной печати: поля уже нарисованы на листе. */
export function dialogOptions(): Electron.WebContentsPrintOptions {
  return {
    silent: false,
    printBackground: false,
    pageSize: 'A4',
    margins: { marginType: 'none' }
  }
}

/** Скрытое окно с листом документа. Вызывающий обязан его уничтожить. */
async function openSheetWindow(request: PrintRequest): Promise<BrowserWindow> {
  const token = randomUUID()
  const hash = printHash(request, token)

  const window = new BrowserWindow({
    ...WINDOW_SIZE,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const ready = new Promise<void>((resolve) => {
    pending.set(token, resolve)
    setTimeout(() => {
      if (!pending.has(token)) return
      pending.delete(token)
      // Лучше напечатать то, что успело разложиться, чем не напечатать ничего.
      logInfo(`Печать: окно не сообщило о готовности за ${READY_TIMEOUT_MS} мс, печатаем как есть`)
      resolve()
    }, READY_TIMEOUT_MS)
  })

  try {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (!app.isPackaged && devUrl) {
      await window.loadURL(`${devUrl}#${hash}`)
    } else {
      await window.loadFile(join(__dirname, '../renderer/index.html'), { hash })
    }
    await ready
  } catch (error) {
    pending.delete(token)
    window.destroy()
    throw error
  }

  return window
}

/** Сохранить документ в PDF. Возвращает файл, который лёг на диск. */
export async function printToPdf(request: PrintRequest): Promise<ExportedFile> {
  const name = printFileName(request)
  const dir = request.dir?.trim() || defaultExportDir()
  const path = join(dir, name)

  const window = await openSheetWindow(request)
  try {
    const data = await window.webContents.printToPDF(pdfOptions())
    mkdirSync(dir, { recursive: true })
    writeFileSync(path, data)
    return { path, name, size: data.length }
  } finally {
    window.destroy()
  }
}

/** Открыть системный диалог печати. Отказ от печати ошибкой не считается. */
export async function printDialog(request: PrintRequest): Promise<PrintDialogResult> {
  // Имя считается до открытия окна: так ошибка «протокол не найден» приходит
  // раньше, чем человек увидит пустой лист.
  printFileName(request)

  const window = await openSheetWindow(request)
  try {
    return await new Promise<PrintDialogResult>((resolve, reject) => {
      window.webContents.print(dialogOptions(), (printed, reason) => {
        // «cancelled» приходит, когда диалог закрыли – это обычный отказ.
        if (!printed && reason && reason !== 'cancelled' && reason !== 'Print job canceled') {
          reject(new Error(`Принтер вернул отказ: ${reason}`))
          return
        }
        resolve({ printed, reason: printed ? '' : (reason ?? '') })
      })
    })
  } finally {
    window.destroy()
  }
}
