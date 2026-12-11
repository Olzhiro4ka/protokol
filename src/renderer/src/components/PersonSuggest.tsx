import { useEffect, useRef, useState } from 'react'
import type { Person, Phrase, PhraseKind } from '@shared/types'
import { dativeWithInitials, nameWithInitials, surnameWithInitials } from '@shared/names'
import { api } from '../api'

/**
 * Поле текста с подстановкой имён из справочника и типовых формулировок.
 *
 * Как только человек набирает две буквы фамилии, снизу появляется список
 * совпадений, а выбор подставляет имя целиком и в нужном падеже: в СЛУШАЛИ
 * и ВЫСТУПИЛИ – «М.В. Малыгина», в РЕШИЛИ – «Малыгиной М.В.». Ровно та
 * запись, которую потом опознаёт разбор РЕШИЛИ на поручения.
 *
 * С начала абзаца тот же список показывает типовые формулировки: это выборка
 * по префиксу из таблицы, а не языковая модель. Оба списка живут в одном
 * окне и по одним клавишам – двух подсказок на одно поле быть не должно.
 *
 * Подстановка попадает в обычный текст: её видно и её можно поправить.
 * Ничего не подставляется само.
 */

/** В каком виде подставлять имя. */
export type NameForm = 'nominative' | 'dative' | 'surnameFirst'

const FORMAT: Record<NameForm, (person: Person) => string> = {
  nominative: nameWithInitials,
  dative: dativeWithInitials,
  surnameFirst: surnameWithInitials
}

/** С какого числа набранных символов показываются формулировки. */
const PHRASE_PREFIX = 3

interface PersonSuggestProps {
  value: string
  onChange: (value: string) => void
  form: NameForm
  'aria-label': string
  /** Больше нуля – многострочное поле. */
  rows?: number
  placeholder?: string
  className?: string
  /** Подсказывать типовые формулировки этого вида. Пусто – только имена. */
  phrases?: PhraseKind
}

/**
 * Слово под кареткой: не меньше двух букв, с заглавной, каретка в его конце.
 * Заглавная обязательна, иначе список лез бы на каждое второе слово текста,
 * а Enter вместо новой строки подставлял бы фамилию.
 */
function wordBeforeCaret(value: string, caret: number): { word: string; start: number } | null {
  if (/[А-ЯЁа-яё]/.test(value.charAt(caret))) return null
  const match = /([А-ЯЁ][а-яё]+)$/.exec(value.slice(0, caret))
  if (!match?.[1]) return null
  return { word: match[1], start: caret - match[1].length }
}

/**
 * Начало абзаца под кареткой. Формулировка подсказывается только с начала
 * абзаца: в середине предложения она была бы не к месту и мешала бы
 * подстановке имён. Номер пункта в счёт не идёт.
 */
function paragraphBeforeCaret(
  value: string,
  caret: number
): { text: string; start: number } | null {
  if (value.charAt(caret).trim() !== '') return null
  const from = value.lastIndexOf('\n', caret - 1) + 1
  const typed = value.slice(from, caret)
  const offset = /^\s*(?:\d+[.)]\s*)?/.exec(typed)?.[0]?.length ?? 0
  const text = typed.slice(offset)
  if (text.length < PHRASE_PREFIX) return null
  return { text, start: from + offset }
}

export function PersonSuggest({
  value,
  onChange,
  form,
  'aria-label': ariaLabel,
  rows = 0,
  placeholder,
  className = '',
  phrases
}: PersonSuggestProps): JSX.Element {
  const [peopleResult, setPeopleResult] = useState<{ word: string; items: Person[] } | null>(null)
  const [phraseResult, setPhraseResult] = useState<{
    kind: PhraseKind
    prefix: string
    items: Phrase[]
  } | null>(null)
  const [active, setActive] = useState(0)
  const [query, setQuery] = useState<{ word: string; start: number } | null>(null)
  const [phraseQuery, setPhraseQuery] = useState<{ text: string; start: number } | null>(null)
  // Esc прячет список до следующего слова: подсказка не должна навязываться.
  const [dismissed, setDismissed] = useState(false)
  const field = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const caretAfterInsert = useRef<number | null>(null)
  const word = query?.word
  const phrasePrefix = phraseQuery?.text

  useEffect(() => {
    if (!word || dismissed) return
    let cancelled = false
    void api.people.suggest(word).then((items) => {
      if (cancelled) return
      setPeopleResult({ word, items })
      setActive(0)
    })
    return () => {
      cancelled = true
    }
  }, [word, dismissed])

  useEffect(() => {
    if (!phrases || !phrasePrefix || dismissed) return
    let cancelled = false
    void api.phrases.suggest(phrases, phrasePrefix).then((items) => {
      if (cancelled) return
      setPhraseResult({ kind: phrases, prefix: phrasePrefix, items })
      setActive(0)
    })
    return () => {
      cancelled = true
    }
  }, [phrases, phrasePrefix, dismissed])

  // Каретка после подстановки ставится за вставленным именем, иначе она
  // прыгает в конец текста и человек дописывает не туда.
  useEffect(() => {
    const position = caretAfterInsert.current
    if (position === null || !field.current) return
    caretAfterInsert.current = null
    field.current.focus()
    field.current.setSelectionRange(position, position)
  }, [value])

  const track = (element: HTMLTextAreaElement | HTMLInputElement): void => {
    const caret = element.selectionStart ?? 0
    const found = wordBeforeCaret(element.value, caret)
    setQuery(found)
    setPhraseQuery(phrases ? paragraphBeforeCaret(element.value, caret) : null)
    if (!found) setDismissed(false)
  }

  const close = (): void => {
    setQuery(null)
    setPhraseQuery(null)
    setPeopleResult(null)
    setPhraseResult(null)
  }

  const insert = (start: number, length: number, text: string, trailingSpace: boolean): void => {
    const tail = trailingSpace ? ' ' : ''
    const next = `${value.slice(0, start)}${text}${tail}${value.slice(start + length)}`
    caretAfterInsert.current = start + text.length + tail.length
    close()
    onChange(next)
  }

  const insertPerson = (person: Person): void => {
    if (!query) return
    insert(query.start, query.word.length, FORMAT[form](person), true)
  }

  const insertPhrase = (phrase: Phrase): void => {
    if (!phraseQuery) return
    // Формулировки уже кончаются пробелом там, где текст продолжается.
    insert(phraseQuery.start, phraseQuery.text.length, phrase.text, false)
  }

  // Пока идёт новый запрос, прежние варианты не должны перехватывать Enter и Tab.
  const shownPeople =
    !dismissed && peopleResult && peopleResult.word === word ? peopleResult.items : []
  const shownPhrases =
    !dismissed &&
    shownPeople.length === 0 &&
    phraseResult &&
    phraseResult.kind === phrases &&
    phraseResult.prefix === phrasePrefix
      ? phraseResult.items
      : []
  const count = shownPeople.length + shownPhrases.length

  const choose = (index: number): void => {
    const person = shownPeople[index]
    if (person) {
      insertPerson(person)
      return
    }
    const phrase = shownPhrases[index - shownPeople.length]
    if (phrase) insertPhrase(phrase)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (count === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((current) => (current + 1) % count)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((current) => (current - 1 + count) % count)
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      choose(active)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setDismissed(true)
      setPeopleResult(null)
      setPhraseResult(null)
    }
  }

  const shared = {
    ref: (node: HTMLTextAreaElement | HTMLInputElement | null) => {
      field.current = node
    },
    value,
    placeholder,
    'aria-label': ariaLabel,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
      onChange(event.target.value)
      track(event.target)
    },
    onKeyUp: (event: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) =>
      track(event.currentTarget),
    onClick: (event: React.MouseEvent<HTMLTextAreaElement | HTMLInputElement>) =>
      track(event.currentTarget),
    onKeyDown,
    onBlur: close
  }

  return (
    <div className="relative w-full">
      {rows > 0 ? (
        <textarea
          {...shared}
          rows={rows}
          className={`w-full resize-y border border-line-strong bg-paper px-[10px] py-2 text-[13px] leading-6 text-ink placeholder:text-ink-3 ${className}`}
        />
      ) : (
        <input
          {...shared}
          className={`h-control w-full border border-line-strong bg-paper px-[10px] text-[13px] text-ink placeholder:text-ink-3 ${className}`}
        />
      )}

      {count > 0 && (
        <div className="absolute left-0 top-full z-20 w-full border border-accent bg-paper shadow-pop">
          {shownPeople.map((person, index) => (
            <button
              key={person.id}
              type="button"
              // Список закрывается по blur, поэтому нажатие ловится до него.
              onMouseDown={(event) => {
                event.preventDefault()
                insertPerson(person)
              }}
              onMouseEnter={() => setActive(index)}
              className={`flex h-row-suggest w-full items-center gap-[10px] px-[10px] text-left ${
                index === active ? 'bg-accent-soft' : 'border-t border-line'
              }`}
            >
              <span className="flex-none text-[13px] font-semibold">{FORMAT[form](person)}</span>
              <span className="truncate text-[12px] text-ink-2">{person.position}</span>
            </button>
          ))}

          {shownPhrases.map((phrase, index) => (
            <button
              key={phrase.id}
              type="button"
              onMouseDown={(event) => {
                event.preventDefault()
                insertPhrase(phrase)
              }}
              onMouseEnter={() => setActive(shownPeople.length + index)}
              className={`flex h-row-suggest w-full items-center px-[10px] text-left ${
                shownPeople.length + index === active ? 'bg-accent-soft' : 'border-t border-line'
              }`}
            >
              <span className="truncate text-[13px]">{phrase.text.trim()}</span>
            </button>
          ))}

          <p className="border-t border-line px-[10px] py-1 font-mono text-[11px] text-ink-3">
            ↑↓ – выбор · Enter или Tab – подставить · Esc – скрыть
          </p>
        </div>
      )}
    </div>
  )
}
