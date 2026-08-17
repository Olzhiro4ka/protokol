import type { PrintRequest } from './types'

/**
 * Адрес листа для печати и имя файла PDF. Лежит в общем коде, потому что
 * адрес собирает main, а разбирает окно печати, и разойтись они не должны.
 */

/** Маршрут листа без ведущей решётки: именно в таком виде его ждёт loadFile. */
export function printHash(request: PrintRequest, token: string): string {
  const params = new URLSearchParams()
  params.set('kind', request.kind)
  if (request.personId) params.set('personId', request.personId)
  if (request.periodFrom) params.set('from', request.periodFrom)
  if (request.periodTo) params.set('to', request.periodTo)
  params.set('token', token)
  // Сводке поручений протокол не нужен, но сегмент пути в маршруте есть всегда.
  return `/print/${encodeURIComponent(request.protocolId || 'none')}?${params.toString()}`
}

/**
 * Имя PDF получается из имени файла Word для того же документа: человек не
 * должен гадать, где протокол, а где выписка.
 */
export function pdfName(docxName: string): string {
  return docxName.replace(/\.docx$/i, '.pdf')
}
