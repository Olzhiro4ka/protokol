import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type {
  ProtocolStatus,
  SearchFacet,
  SearchHit,
  SearchHitKind,
  SearchSelection
} from '@shared/types'
import { PROTOCOL_STATUS_LABEL, SEARCH_HIT_LABEL } from '@shared/types'
import { formatDate } from '@shared/dates'
import { withCount } from '@shared/plural'
import { TopBar } from '../../components/TopBar'
import { Button, ErrorNote, Hotkey, Loading } from '../../components/ui'
import { Icon } from '../../components/icons'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../api'

/**
 * Поиск. Строка запроса стоит отдельной полосой под шапкой, на месте полосы
 * фильтров остальных экранов: поиск здесь – главное действие, и втискивать
 * его в шапку рядом с заголовком незачем.
 *
 * Слева отборы со счётчиками, справа найденные фрагменты с подсветкой.
 * Стрелки ведут по результатам, Enter открывает протокол, Esc возвращает назад.
 */

type FacetName = 'kind' | 'year' | 'person' | 'tag' | 'status'

const FACET_TITLE: Record<FacetName, string> = {
  kind: 'Где нашлось',
  year: 'Год',
  person: 'Участник',
  tag: 'Метка',
  status: 'Статус'
}

const FACET_ORDER: FacetName[] = ['kind', 'year', 'person', 'tag', 'status']

/** Сколько значений показывать в отборе до нажатия «ещё». */
const FACET_LIMIT = 5

const EMPTY_PICK: Record<FacetName, string[]> = {
  kind: [],
  year: [],
  person: [],
  tag: [],
  status: []
}

export function SearchPage(): JSX.Element {
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Запрос может прийти из адреса: так его передаёт командная палитра.
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [debounced, setDebounced] = useState('')
  const [picked, setPicked] = useState<Record<FacetName, string[]>>(EMPTY_PICK)
  const [expanded, setExpanded] = useState<Set<FacetName>>(new Set())
  const [cursor, setCursor] = useState(0)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 150)
    return () => window.clearTimeout(timer)
  }, [query])

  const selection = useMemo<SearchSelection>(
    () => ({
      kind: picked.kind.length ? (picked.kind as SearchHitKind[]) : null,
      year: picked.year.length ? picked.year : null,
      personId: picked.person.length ? picked.person : null,
      tagId: picked.tag.length ? picked.tag : null,
      status: picked.status.length ? (picked.status as ProtocolStatus[]) : null
    }),
    [picked]
  )

  const found = useAsync(
    () =>
      debounced.trim()
        ? api.search(debounced, selection)
        : Promise.resolve({
            hits: [],
            facets: { kind: [], year: [], person: [], tag: [], status: [] },
            totalHits: 0,
            totalProtocols: 0
          }),
    [debounced, selection]
  )

  const hits = useMemo(() => found.data?.hits ?? [], [found.data])

  useEffect(() => {
    setCursor(0)
  }, [debounced, selection])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        navigate(-1)
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((value) => Math.min(value + 1, Math.max(hits.length - 1, 0)))
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((value) => Math.max(value - 1, 0))
      }
      if (event.key === 'Enter') {
        const hit = hits[cursor]
        if (hit) navigate(`/protocols/${hit.protocolId}`)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hits, cursor, navigate])

  useEffect(() => {
    const node = listRef.current?.querySelector(`[data-index="${cursor}"]`)
    if (node instanceof HTMLElement) node.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const toggle = (facet: FacetName, key: string): void => {
    setPicked((current) => {
      const list = current[facet]
      return {
        ...current,
        [facet]: list.includes(key) ? list.filter((item) => item !== key) : [...list, key]
      }
    })
  }

  const pickedCount = FACET_ORDER.reduce((sum, name) => sum + picked[name].length, 0)
  const facets = found.data?.facets
  const hasFacets = Boolean(facets && FACET_ORDER.some((name) => facets[name].length > 0))
  const searching = debounced.trim() !== ''

  return (
    <>
      <TopBar
        title="Поиск"
        subtitle={
          searching && found.data
            ? `Найдено ${withCount(found.data.totalHits, 'совпадение', 'совпадения', 'совпадений')} в ${withCount(found.data.totalProtocols, 'протоколе', 'протоколах', 'протоколах')}`
            : 'по всем протоколам и поручениям'
        }
      />

      {/* Полоса запроса: во всю ширину рабочей области, на месте полосы фильтров. */}
      <div className="flex min-h-filterbar flex-none items-center gap-3 border-b border-line bg-surface px-page-pad py-[6px]">
        <label className="flex h-control min-w-0 flex-1 items-center gap-[10px] border border-line-strong bg-paper px-3 focus-within:border-accent">
          <span className="flex-none text-ink-3">
            <Icon name="search" />
          </span>
          <input
            ref={inputRef}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
            placeholder="Слово, фамилия, номер протокола"
            aria-label="Строка поиска"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="flex-none px-1 text-[13px] text-ink-3 hover:text-ink"
              aria-label="Очистить строку поиска"
              onClick={() => {
                setQuery('')
                setPicked(EMPTY_PICK)
                inputRef.current?.focus()
              }}
            >
              ✕
            </button>
          )}
        </label>
        <span className="flex flex-none items-center gap-[6px] text-[12px] text-ink-3">
          <Hotkey>↑↓</Hotkey>
          <span>по списку</span>
          <Hotkey>Enter</Hotkey>
          <span>открыть</span>
          <Hotkey>Esc</Hotkey>
          <span>назад</span>
        </span>
      </div>

      <div className="flex min-h-0 flex-1">
        {searching && hasFacets && (
          <aside className="scroll-y flex w-[228px] flex-none flex-col gap-4 border-r border-line bg-surface px-3 py-3">
            {pickedCount > 0 && (
              <button
                type="button"
                className="self-start text-[12px] text-accent hover:underline"
                onClick={() => setPicked(EMPTY_PICK)}
              >
                Снять отборы ({pickedCount})
              </button>
            )}

            {FACET_ORDER.map((name) => {
              const items = facets?.[name] ?? []
              if (items.length === 0) return null
              const open = expanded.has(name)
              const shown = open ? items : items.slice(0, FACET_LIMIT)

              return (
                <div key={name} className="flex flex-col gap-[2px]">
                  <h2 className="px-1 pb-1 text-[10px] uppercase leading-[14px] tracking-[0.1em] text-ink-3">
                    {FACET_TITLE[name]}
                  </h2>
                  {shown.map((facet: SearchFacet) => {
                    const on = picked[name].includes(facet.key)
                    return (
                      <button
                        key={facet.key}
                        type="button"
                        aria-pressed={on}
                        className={`flex h-[24px] items-center gap-2 px-1 text-left ${
                          on ? 'bg-accent-soft text-ink' : 'text-ink-2 hover:bg-surface-2'
                        }`}
                        onClick={() => toggle(name, facet.key)}
                      >
                        <span
                          className="h-[10px] w-[10px] flex-none border"
                          style={{
                            borderColor: on ? 'var(--accent)' : 'var(--line-strong)',
                            background: on ? 'var(--accent)' : 'transparent'
                          }}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate text-[12px]">
                          {name === 'status'
                            ? PROTOCOL_STATUS_LABEL[facet.key as ProtocolStatus]
                            : facet.label}
                        </span>
                        <span className="flex-none font-mono text-[11px] text-ink-3">
                          {facet.count}
                        </span>
                      </button>
                    )
                  })}
                  {items.length > FACET_LIMIT && (
                    <button
                      type="button"
                      className="self-start px-1 pt-[2px] text-[11px] text-accent hover:underline"
                      onClick={() =>
                        setExpanded((current) => {
                          const next = new Set(current)
                          if (next.has(name)) next.delete(name)
                          else next.add(name)
                          return next
                        })
                      }
                    >
                      {open ? 'свернуть' : `ещё ${items.length - FACET_LIMIT}`}
                    </button>
                  )}
                </div>
              )
            })}
          </aside>
        )}

        <section className="flex min-h-0 flex-1 flex-col bg-paper">
          {found.loading && searching ? (
            <Loading what="Ищем" />
          ) : found.error ? (
            <div className="p-page-pad">
              <ErrorNote error={found.error.message} hint={found.error.hint} />
            </div>
          ) : !searching ? (
            <div className="flex flex-1 items-start justify-center p-8">
              <div className="flex w-[560px] flex-col gap-4">
                <h2 className="text-[18px] font-semibold leading-6">Что можно найти</h2>
                <dl className="flex flex-col border border-line bg-surface">
                  {[
                    ['Слово', 'из текста протокола, поручения или заголовка вопроса'],
                    ['Фамилию участника', '«Малыгина» найдёт и «Малыгиной»'],
                    ['Номер протокола', 'целиком или частью: «1/ГД», «ГД»'],
                    ['Название метки', 'например «бюджет»']
                  ].map(([term, description]) => (
                    <div
                      key={term}
                      className="flex gap-3 border-b border-line px-[14px] py-[10px] last:border-b-0"
                    >
                      <dt className="w-[160px] flex-none text-[13px] font-semibold">{term}</dt>
                      <dd className="min-w-0 flex-1 text-[13px] leading-5 text-ink-2">
                        {description}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-[12px] leading-[18px] text-ink-3">
                  Форма слова значения не имеет. Несколько слов ищутся вместе: в выдачу попадёт
                  только то, где есть все.
                </p>
              </div>
            </div>
          ) : hits.length === 0 ? (
            <div className="flex flex-1 items-start justify-center p-8">
              <div className="flex w-[560px] flex-col items-start gap-3">
                <h2 className="text-[18px] font-semibold leading-6">
                  По запросу «{debounced}» ничего нет
                </h2>
                {pickedCount > 0 ? (
                  <>
                    <p className="text-[13px] leading-5 text-ink-2">
                      Выдачу сужают отборы слева – сейчас их {pickedCount}.
                    </p>
                    <Button onClick={() => setPicked(EMPTY_PICK)}>Снять отборы</Button>
                  </>
                ) : (
                  <p className="text-[13px] leading-5 text-ink-2">
                    Проверьте написание или наберите одно слово вместо нескольких.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div ref={listRef} className="scroll-y min-h-0 flex-1">
              {hits.map((hit, index) => (
                <HitRow
                  key={`${hit.protocolId}-${hit.kind}-${index}`}
                  hit={hit}
                  index={index}
                  active={index === cursor}
                  onOpen={() => navigate(`/protocols/${hit.protocolId}`)}
                  onFocus={() => setCursor(index)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}

/** Разбирает фрагмент вида «текст [[совпадение]] текст» в подсвеченную строку. */
function renderSnippet(snippet: string): JSX.Element[] {
  const parts: JSX.Element[] = []
  const pattern = /\[\[(.*?)\]\]/g
  let last = 0
  let match = pattern.exec(snippet)
  let key = 0

  while (match) {
    if (match.index > last) {
      parts.push(<span key={key++}>{snippet.slice(last, match.index)}</span>)
    }
    parts.push(
      <span key={key++} className="bg-hl px-[2px] text-ink">
        {match[1]}
      </span>
    )
    last = match.index + match[0].length
    match = pattern.exec(snippet)
  }
  if (last < snippet.length) parts.push(<span key={key++}>{snippet.slice(last)}</span>)
  return parts
}

function HitRow({
  hit,
  index,
  active,
  onOpen,
  onFocus
}: {
  hit: SearchHit
  index: number
  active: boolean
  onOpen: () => void
  onFocus: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      data-index={index}
      onClick={onOpen}
      onFocus={onFocus}
      onMouseEnter={onFocus}
      className={`flex w-full flex-col gap-1 border-b border-line px-page-pad py-[10px] text-left ${
        active ? 'bg-accent-soft' : 'hover:bg-surface'
      }`}
    >
      <span className="flex min-w-0 items-baseline gap-[10px]">
        <span className="flex-none font-mono text-[13px] font-semibold">
          № {hit.protocolNumber}
        </span>
        <span className="flex-none font-mono text-[12px] text-ink-3">
          {formatDate(hit.protocolDate)}
        </span>
        <span className="min-w-0 truncate text-[12px] text-ink-2">{hit.meetingTypeName}</span>
        <span className="ml-auto flex-none text-[11px] lowercase text-ink-3">
          {SEARCH_HIT_LABEL[hit.kind]}
        </span>
      </span>
      <span className="text-[13px] leading-[20px] text-ink-2">{renderSnippet(hit.snippet)}</span>
    </button>
  )
}
