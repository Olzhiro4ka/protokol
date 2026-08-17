import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  AgendaItem,
  DocumentFormat,
  Highlight,
  HighlightField,
  Participant,
  Protocol,
  Task
} from '@shared/types'
import { formatDate } from '@shared/dates'
import { speakersLine, spokeParagraphs } from '@shared/agenda'

/**
 * Лист протокола по ГОСТ Р 7.0.97-2016. Тот же порядок элементов, что и в
 * выгрузке Word: экран и файл обязаны совпадать, иначе предпросмотр бесполезен.
 *
 * Порядок: наименование организации → ПРОТОКОЛ → дата и номер → место
 * составления → заголовок к тексту → участники → повестка → вопросы → подписи.
 *
 * Лист разложен на страницы A4 с полями из настроек выгрузки: видно, где
 * документ разорвётся при печати и сколько страниц получится. Разбиение
 * приблизительное – Word считает строки своим шрифтом, – поэтому страница
 * может разойтись на строку-другую. Абзац целиком переносится на следующую
 * страницу и никогда не разрезается пополам.
 */

export interface SheetData {
  protocol: Protocol
  participants: Participant[]
  agenda: AgendaItem[]
  tasks: Task[]
}

/**
 * screen – лист на экране: тени, поле подшивки, подпись под страницей.
 * print  – тот же лист для PDF и принтера: ничего, кроме документа, лист
 * в натуральную величину, номера страниц на своих местах по ГОСТ.
 */
export type SheetVariant = 'screen' | 'print'

interface DocumentSheetProps extends SheetData {
  /** Поля и кегль из настроек: те же, с которыми документ уйдёт в Word. */
  format: DocumentFormat
  highlights?: Highlight[]
  variant?: SheetVariant
  /** Лист разложен по страницам и готов к печати. */
  onReady?: () => void
  /** Пользователь выделил текст в одном из блоков листа. */
  onSelect?: (selection: {
    field: HighlightField
    agendaItemId: string
    start: number
    end: number
    quote: string
  }) => void
}

/** Один неразрывный кусок документа. Меньше блока разрыва страницы не бывает. */
export interface Block {
  key: string
  node: ReactNode
}

const A4_WIDTH_MM = 210
const A4_HEIGHT_MM = 297
/** Миллиметр при 96 dpi – масштаб «сто процентов». */
const MM_PX = 96 / 25.4
/** Пункт в миллиметрах: кегль в настройках задан в пунктах. */
const PT_MM = 25.4 / 72

export function DocumentSheet({
  protocol,
  participants,
  agenda,
  tasks,
  format,
  highlights = [],
  variant = 'screen',
  onReady,
  onSelect
}: DocumentSheetProps): JSX.Element {
  const blocks = buildBlocks({ protocol, participants, agenda, tasks, highlights, onSelect })
  return <PagedDocument blocks={blocks} format={format} variant={variant} onReady={onReady} />
}

/* ── Разбиение на страницы ───────────────────────────────────────────────── */

export function PagedDocument({
  blocks,
  format,
  variant = 'screen',
  onReady
}: {
  blocks: Block[]
  format: DocumentFormat
  variant?: SheetVariant
  onReady?: () => void
}): JSX.Element {
  const printing = variant === 'print'
  const outer = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const reported = useRef(false)
  const [pages, setPages] = useState<number[][]>([blocks.map((_, index) => index)])
  // Масштаб: миллиметр в пикселях. Лист ужимается до ширины окна, но
  // крупнее натуральной величины не растёт. На печати масштаба нет вовсе:
  // лист идёт в натуральную величину, иначе PDF разойдётся с Word.
  const [mm, setMm] = useState(MM_PX)

  useEffect(() => {
    if (printing) return
    const element = outer.current
    if (!element) return
    const fit = (): void => {
      const available = element.clientWidth - 24
      setMm(Math.max(1, Math.min(MM_PX, available / A4_WIDTH_MM)))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [printing])

  const geometry = pageGeometry(format, printing ? MM_PX : mm)

  /*
   * Раскладка считается по невидимой копии документа той же ширины: у каждого
   * блока берётся его положение сверху, и как только нижний край уходит за
   * поле страницы, блок начинает новую. Смещение, а не сумма высот, потому
   * что вертикальные отступы блоков схлопываются между собой.
   */
  useLayoutEffect(() => {
    const container = ruler.current
    if (!container) return
    const children = Array.from(container.children) as HTMLElement[]
    if (children.length === 0) {
      setPages([[]])
      return
    }

    const limit = geometry.contentHeight
    const result: number[][] = []
    let current: number[] = []
    let pageTop = children[0]?.offsetTop ?? 0

    children.forEach((child, index) => {
      const top = child.offsetTop
      const bottom = top + child.offsetHeight
      if (current.length > 0 && bottom - pageTop > limit) {
        result.push(current)
        current = []
        pageTop = top
      }
      current.push(index)
    })
    if (current.length > 0) result.push(current)
    setPages(result)

    // Печатать можно только после раскладки: иначе в PDF попадёт первый,
    // ещё не разбитый на страницы кадр.
    if (onReady && !reported.current) {
      reported.current = true
      requestAnimationFrame(() => requestAnimationFrame(onReady))
    }
  }, [blocks, geometry.contentHeight, geometry.contentWidth, geometry.fontSize, onReady])

  const style: React.CSSProperties = {
    fontSize: `${geometry.fontSize}px`,
    // На печати лист набирается тем же шрифтом, что и Word-версия.
    fontFamily: printing ? `'${format.font}', var(--font-doc)` : undefined
  }

  if (printing) {
    return (
      <div className="w-full">
        <div
          aria-hidden
          className="pointer-events-none absolute -z-10 select-none opacity-0"
          style={{ ...style, width: geometry.contentWidth, position: 'fixed', top: 0, left: 0 }}
        >
          <div className="relative font-doc leading-doc text-ink" ref={ruler}>
            {blocks.map((block) => (
              <div key={block.key}>{block.node}</div>
            ))}
          </div>
        </div>

        {pages.map((indexes, page) => (
          <article
            key={page}
            className="print-page relative bg-paper"
            style={{
              ...style,
              width: geometry.width,
              paddingTop: geometry.padding.top,
              paddingRight: geometry.padding.right,
              paddingBottom: geometry.padding.bottom,
              paddingLeft: geometry.padding.left
            }}
          >
            {/* Номер страницы посередине верхнего поля, с первой страницы не
                ставится – ГОСТ Р 7.0.97-2016, п. 4.9. */}
            {page > 0 && (
              <span
                className="absolute left-0 right-0 text-center font-doc leading-doc text-ink"
                style={{ top: geometry.pageNumberTop }}
              >
                {page + 1}
              </span>
            )}
            <div className="font-doc leading-doc text-ink [&>div:first-child>*]:mt-0">
              {indexes.map((index) => {
                const block = blocks[index]
                return block ? <div key={block.key}>{block.node}</div> : null
              })}
            </div>
          </article>
        ))}
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col items-center gap-doc-gap" ref={outer}>
      {/* Линейка: тот же текст той же ширины, но невидимый и не кликабельный. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -z-10 select-none opacity-0"
        style={{ ...style, width: geometry.contentWidth, position: 'fixed', top: 0, left: 0 }}
      >
        <div className="relative font-doc leading-doc text-ink" ref={ruler}>
          {blocks.map((block) => (
            <div key={block.key}>{block.node}</div>
          ))}
        </div>
      </div>

      {pages.map((indexes, page) => (
        <div key={page} className="flex flex-none flex-col items-center gap-1">
          <article
            className="relative flex-none border border-line-strong bg-paper shadow-sheet"
            style={{
              ...style,
              width: geometry.width,
              // Не height: абзац выше страницы целиком не влезает никуда, и
              // честнее показать разросшийся лист, чем обрезать текст.
              minHeight: geometry.height,
              paddingTop: geometry.padding.top,
              paddingRight: geometry.padding.right,
              paddingBottom: geometry.padding.bottom,
              paddingLeft: geometry.padding.left
            }}
          >
            <PunchStrip />
            {/* Отступ сверху у первого блока страницы убирается: текст
                начинается ровно от поля, а не ниже него. */}
            <div className="selectable font-doc leading-doc text-ink [&>div:first-child>*]:mt-0">
              {indexes.map((index) => {
                const block = blocks[index]
                return block ? <div key={block.key}>{block.node}</div> : null
              })}
            </div>
          </article>
          <span className="font-mono text-[11px] text-ink-3">
            страница {page + 1} из {pages.length}
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * Номер страницы стоит в верхнем поле: не ближе 10 мм к краю листа по ГОСТ и
 * не вплотную к тексту. При узком верхнем поле он поднимается выше, чтобы не
 * налезть на первую строку.
 */
function pageNumberOffsetMm(topMargin: number): number {
  return Math.max(4, Math.min(10, topMargin - 6))
}

function pageGeometry(
  format: DocumentFormat,
  mm: number
): {
  width: number
  height: number
  contentWidth: number
  contentHeight: number
  fontSize: number
  pageNumberTop: number
  padding: { top: number; right: number; bottom: number; left: number }
} {
  const padding = {
    top: format.margins.top * mm,
    right: format.margins.right * mm,
    bottom: format.margins.bottom * mm,
    left: format.margins.left * mm
  }
  return {
    width: A4_WIDTH_MM * mm,
    height: A4_HEIGHT_MM * mm,
    contentWidth: (A4_WIDTH_MM - format.margins.left - format.margins.right) * mm,
    contentHeight: (A4_HEIGHT_MM - format.margins.top - format.margins.bottom) * mm,
    fontSize: format.size * PT_MM * mm,
    pageNumberTop: pageNumberOffsetMm(format.margins.top) * mm,
    padding
  }
}

/** Поле подшивки: пунктир и два отверстия у левого края листа. */
function PunchStrip(): JSX.Element {
  return (
    <div
      aria-hidden
      className="absolute bottom-0 left-0 top-0 flex w-10 flex-col items-center gap-[120px] border-r border-dashed border-line pt-[120px]"
    >
      <span className="h-2 w-2 rounded-full border border-line-strong" />
      <span className="h-2 w-2 rounded-full border border-line-strong" />
    </div>
  )
}

/* ── Содержимое листа ────────────────────────────────────────────────────── */

interface BuildArgs extends SheetData {
  highlights: Highlight[]
  onSelect?: DocumentSheetProps['onSelect']
}

function buildBlocks({
  protocol,
  participants,
  agenda,
  tasks,
  highlights,
  onSelect
}: BuildArgs): Block[] {
  const chair = participants.find((person) => person.role === 'chair')
  const secretary = participants.find((person) => person.role === 'secretary')
  const present = participants.filter((person) => person.role === 'present')
  const invited = participants.filter((person) => person.role === 'invited')
  const absent = participants.filter((person) => person.role === 'absent')

  const blocks: Block[] = []
  const add = (key: string, node: ReactNode): void => {
    blocks.push({ key, node })
  }

  add(
    'org',
    <p className="text-center font-bold uppercase tracking-[0.04em]">
      {protocol.orgFullName || 'Наименование организации не заполнено'}
    </p>
  )
  if (protocol.orgShortName) {
    add(
      'org-short',
      <p className="text-center font-bold tracking-[0.04em]">({protocol.orgShortName})</p>
    )
  }

  add(
    'title',
    <p className="mt-[1.6em] text-center text-[1.28em] font-bold tracking-[0.2em]">ПРОТОКОЛ</p>
  )
  add(
    'date',
    <div className="mt-[1.2em] flex justify-between">
      <span>{formatDate(protocol.date)}</span>
      <span>№ {protocol.number}</span>
    </div>
  )
  add('city', <p className="text-center">{protocol.city}</p>)

  if (protocol.meetingTypeGenitive) {
    add('kind', <p className="mt-[1em] text-center font-bold">{protocol.meetingTypeGenitive}</p>)
  }

  add('chair', <p className="mt-[1.4em]">Председательствующий - {chair?.name || '–'}</p>)
  add('secretary', <p>Секретарь - {secretary?.name || '–'}</p>)

  if (present.length > 0) {
    add('present-label', <p className="mt-[1em]">Присутствовали:</p>)
    // Каждый участник – отдельный блок: список из двадцати человек переходит
    // на следующую страницу построчно, а не целиком.
    present.forEach((person) => {
      add(
        `present-${person.id}`,
        <div className="flex gap-4">
          <span className="w-[60%] flex-none">{person.position}</span>
          <span>{person.name}</span>
        </div>
      )
    })
  }

  if (invited.length > 0) {
    add(
      'invited',
      <p className="mt-[1em]">Приглашённые: {invited.map((person) => person.name).join(', ')}.</p>
    )
  }
  if (absent.length > 0) {
    add(
      'absent',
      <p className="mt-[1em]">
        Отсутствовали:{' '}
        {absent
          .map((person) => (person.note ? `${person.name} (${person.note})` : person.name))
          .join(', ')}
        .
      </p>
    )
  }

  if (agenda.length > 0) {
    add('agenda-label', <p className="mt-[1.2em] text-center font-bold">ПОВЕСТКА ДНЯ:</p>)
    agenda.forEach((item, index) => {
      const speakers = speakersLine(item.speakers)
      add(
        `agenda-${item.id}`,
        <p>
          {index + 1}. {item.title || 'Вопрос без заголовка'}
          {speakers ? `. ${speakers}.` : '.'}
        </p>
      )
    })
  }

  agenda.forEach((item, index) => {
    add(
      `listened-label-${item.id}`,
      <p className="mt-[1.4em]">
        {index + 1}. <strong>СЛУШАЛИ:</strong>
      </p>
    )
    blocks.push(
      ...textBlocks({
        text: item.listened,
        field: 'listened',
        itemId: item.id,
        highlights,
        onSelect,
        indent: true
      })
    )

    const spoke = spokeParagraphs(item.spokePeople, item.spoke)
    if (spoke.length > 0) {
      add(`spoke-label-${item.id}`, <p className="mt-[0.8em] font-bold">ВЫСТУПИЛИ:</p>)
      blocks.push(
        ...textBlocks({
          text: spoke.join('\n'),
          field: 'spoke',
          itemId: item.id,
          highlights,
          onSelect,
          indent: true
        })
      )
    }

    add(`decided-label-${item.id}`, <p className="mt-[0.8em] font-bold">РЕШИЛИ:</p>)
    blocks.push(
      ...textBlocks({
        text: item.decided,
        field: 'decided',
        itemId: item.id,
        highlights,
        onSelect
      })
    )

    // Поручения печатаются обычным текстом с абзацным отступом – ровно так,
    // как их выводит Word-версия. Лист и файл обязаны совпадать, поэтому
    // выделять их на экране бледным нельзя.
    tasks
      .filter((task) => task.agendaItemId === item.id && (task.assigneeName || task.dueDate))
      .forEach((task) => {
        add(
          `task-${task.id}`,
          <p className="indent-[1.25em]">
            {task.itemNumber ? `п. ${task.itemNumber}. ` : ''}
            {task.assigneeName ? `${task.assigneeName} - ` : ''}
            {task.text.replace(/[.\s]+$/, '')}
            {task.dueDate ? `. Срок ${formatDate(task.dueDate)}.` : '.'}
          </p>
        )
      })
  })

  add(
    'sign-chair',
    <div className="mt-[3em] flex justify-between">
      <span>Председательствующий</span>
      <span>{chair?.name || ''}</span>
    </div>
  )
  add(
    'sign-secretary',
    <div className="mt-[1.4em] flex justify-between">
      <span>Секретарь</span>
      <span>{secretary?.name || ''}</span>
    </div>
  )

  return blocks
}

/* ── Текстовые блоки с выделениями ───────────────────────────────────────── */

interface TextBlocksArgs {
  text: string
  field: HighlightField
  itemId: string
  highlights: Highlight[]
  indent?: boolean
  onSelect?: DocumentSheetProps['onSelect']
}

/**
 * Абзац – отдельный блок: так текст рвётся по страницам между абзацами.
 * Выделения маркером хранятся смещениями от начала всего блока, поэтому
 * каждому абзацу передаётся его смещение, а диапазоны обрезаются по нему.
 */
function textBlocks({
  text,
  field,
  itemId,
  highlights,
  indent,
  onSelect
}: TextBlocksArgs): Block[] {
  const ranges = highlights
    .filter((item) => item.field === field && item.agendaItemId === itemId)
    .map((item) => resolveRange(item, text))
    .filter((item): item is ResolvedRange => item !== null)
    .sort((left, right) => left.start - right.start)

  const blocks: Block[] = []
  let base = 0
  text.split('\n').forEach((paragraph, index) => {
    const start = base
    base += paragraph.length + 1
    if (!paragraph.trim()) return
    blocks.push({
      key: `${field}-${itemId}-${index}`,
      node: (
        <Paragraph
          text={paragraph}
          base={start}
          field={field}
          itemId={itemId}
          ranges={ranges}
          indent={indent}
          onSelect={onSelect}
        />
      )
    })
  })
  return blocks
}

/**
 * Абзацы обычного текста без выделений: для выписки и сводки поручений,
 * где маркера нет. Каждый абзац – отдельный блок, чтобы страница рвалась
 * между абзацами, а не посреди одного.
 */
export function paragraphBlocks(key: string, text: string, indent = false): Block[] {
  return text
    .split('\n')
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, index) => ({
      key: `${key}-${index}`,
      node: <p className={indent ? 'indent-[1.25em]' : ''}>{paragraph}</p>
    }))
}

interface ResolvedRange {
  highlight: Highlight
  start: number
  end: number
}

function Paragraph({
  text,
  base,
  field,
  itemId,
  ranges,
  indent,
  onSelect
}: {
  text: string
  base: number
  field: HighlightField
  itemId: string
  ranges: ResolvedRange[]
  indent?: boolean
  onSelect?: DocumentSheetProps['onSelect']
}): JSX.Element {
  const handleMouseUp = (): void => {
    if (!onSelect) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) return
    const quote = selection.toString()
    if (!quote.trim()) return
    const inside = text.indexOf(quote)
    // Выделение через границу абзаца не сохраняется: смещение для него
    // посчитать нечем, а молча сохранить не тот кусок – хуже, чем ничего.
    if (inside < 0) return
    const start = base + inside
    onSelect({ field, agendaItemId: itemId, start, end: start + quote.length, quote })
  }

  const parts: ReactNode[] = []
  let cursor = 0
  for (const range of ranges) {
    const from = range.start - base
    const to = range.end - base
    if (to <= 0 || from >= text.length) continue
    const left = Math.max(0, from)
    const right = Math.min(text.length, to)
    if (left > cursor) parts.push(text.slice(cursor, left))
    parts.push(
      <mark
        key={`${range.highlight.id}-${left}`}
        className="bg-hl text-ink"
        title={range.highlight.note || undefined}
      >
        {text.slice(left, right)}
      </mark>
    )
    cursor = right
  }
  parts.push(text.slice(cursor))

  return (
    <p
      className={indent ? 'indent-[1.25em]' : ''}
      onMouseUp={handleMouseUp}
      data-field={field}
      data-item={itemId}
    >
      {parts}
    </p>
  )
}

function resolveRange(highlight: Highlight, text: string): ResolvedRange | null {
  const exact = text.slice(highlight.startOffset, highlight.endOffset)
  if (exact === highlight.quote) {
    return { highlight, start: highlight.startOffset, end: highlight.endOffset }
  }
  if (!highlight.quote) return null
  const found = text.indexOf(highlight.quote)
  if (found < 0) return null
  return { highlight, start: found, end: found + highlight.quote.length }
}
