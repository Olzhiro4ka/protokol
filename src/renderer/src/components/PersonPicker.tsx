import { useEffect, useRef, useState } from 'react'
import type { Person } from '@shared/types'
import { initialsOf, surnameWithInitials } from '@shared/names'
import { api } from '../api'
import { Button, ErrorNote, Field, TextInput } from './ui'

/**
 * Поиск человека по фамилии с автоподстановкой должности.
 * Если человека в справочнике нет, его можно завести прямо здесь,
 * не уходя с экрана протокола.
 */

interface PersonPickerProps {
  placeholder?: string
  /** Кого не предлагать: уже добавленных в протокол. */
  exclude?: string[]
  onPick: (person: Person) => void
  /** Подпись над полем. Если её нет, поле подписывается только для чтения с экрана. */
  label?: string
  ariaLabel?: string
  /** Ширина поля. По умолчанию – широкое поле формы участников. */
  className?: string
}

export function PersonPicker({
  placeholder = 'Фамилия',
  exclude = [],
  onPick,
  label,
  ariaLabel,
  className = 'w-[420px]'
}: PersonPickerProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<Person[]>([])
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!query.trim()) {
      setOptions([])
      return
    }
    let cancelled = false
    void api.people.suggest(query).then((found) => {
      if (cancelled) return
      setOptions(found.filter((person) => !exclude.includes(person.id)))
      setActive(0)
    })
    return () => {
      cancelled = true
    }
    // exclude – массив, сравнивается по содержимому.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, exclude.join(',')])

  useEffect(() => {
    const onClickOutside = (event: MouseEvent): void => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  const choose = (person: Person): void => {
    onPick(person)
    setQuery('')
    setOptions([])
    setOpen(false)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((value) => Math.min(value + 1, options.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((value) => Math.max(value - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const person = options[active]
      if (person) choose(person)
      else if (query.trim()) setCreating(true)
    } else if (event.key === 'Escape') {
      setOpen(false)
      setQuery('')
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
      event.preventDefault()
      setCreating(true)
    }
  }

  return (
    <div className={`relative ${className}`} ref={box}>
      {label && <span className="mb-1 block text-[11px] text-ink-3">{label}</span>}
      <TextInput
        value={query}
        placeholder={placeholder}
        aria-label={ariaLabel ?? label ?? 'Поиск человека по фамилии'}
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />

      {open && query.trim() && !creating && (
        <div className="absolute left-0 top-[34px] z-10 w-full border border-accent bg-paper shadow-pop">
          {options.map((person, index) => (
            <button
              key={person.id}
              type="button"
              className={`flex h-row-pick w-full items-center gap-[10px] px-[10px] text-left ${
                index === active
                  ? 'border-l-2 border-accent bg-accent-soft'
                  : 'border-t border-line'
              }`}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(person)}
            >
              <span className="text-[13px] font-semibold">
                {person.lastName} {initialsOf(person)}
              </span>
              <span className="truncate text-[12px] text-ink-2">{person.position}</span>
            </button>
          ))}
          {options.length === 0 && (
            <p className="px-3 py-2 text-[12px] text-ink-2">
              В справочнике никого не нашлось. Добавьте человека – фамилия подставится из поля.
            </p>
          )}
          <div className="flex items-center gap-2 border-t border-line px-3 py-1">
            <span className="font-mono text-[11px] text-ink-3">
              ↑↓ – выбор · Enter – добавить · Ctrl+N – новый человек
            </span>
            <Button variant="quiet" className="ml-auto" onClick={() => setCreating(true)}>
              Новый человек
            </Button>
          </div>
        </div>
      )}

      {creating && (
        <NewPersonForm
          initialLastName={query.trim()}
          onCancel={() => setCreating(false)}
          onCreated={(person) => {
            setCreating(false)
            choose(person)
          }}
        />
      )}
    </div>
  )
}

/**
 * Выбранный человек с возможностью сменить: пока никого нет – поиск по
 * фамилии, как только выбран – его имя с кнопкой «убрать». Тем же полем
 * назначается исполнитель поручения, поэтому длинный список в выпадашке
 * листать не приходится.
 */
export function PersonChoice({
  person,
  fallbackName,
  placeholder = 'Фамилия',
  className = 'w-full',
  label,
  onPick,
  onClear
}: {
  person: Person | null
  /** Имя из снимка, когда человека в справочнике уже нет. */
  fallbackName?: string
  placeholder?: string
  className?: string
  label: string
  onPick: (person: Person) => void
  onClear: () => void
}): JSX.Element {
  const name = person ? surnameWithInitials(person) : (fallbackName ?? '')
  if (!name) {
    return (
      <PersonPicker
        placeholder={placeholder}
        className={className}
        ariaLabel={label}
        onPick={onPick}
      />
    )
  }
  return (
    <div
      className={`flex h-control items-center gap-2 border border-line-strong bg-paper px-[10px] text-[13px] ${className}`}
    >
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <button
        type="button"
        className="flex-none text-ink-3 hover:text-ink"
        aria-label={`${label}: убрать ${name}`}
        onClick={onClear}
      >
        ✕
      </button>
    </div>
  )
}

function NewPersonForm({
  initialLastName,
  onCancel,
  onCreated
}: {
  initialLastName: string
  onCancel: () => void
  onCreated: (person: Person) => void
}): JSX.Element {
  const [lastName, setLastName] = useState(initialLastName)
  const [firstName, setFirstName] = useState('')
  const [middleName, setMiddleName] = useState('')
  const [position, setPosition] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = (): void => {
    if (!lastName.trim()) {
      setError('Без фамилии человека не завести')
      return
    }
    setBusy(true)
    api.people
      .create({
        lastName: lastName.trim(),
        firstName: firstName.trim(),
        middleName: middleName.trim(),
        position: position.trim(),
        email: '',
        phone: '',
        active: true
      })
      .then(onCreated)
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
        setBusy(false)
      })
  }

  return (
    <div className="absolute left-0 top-[34px] z-20 flex w-[460px] flex-col gap-3 border border-accent bg-paper p-3 shadow-pop">
      <p className="text-[11px] uppercase tracking-[0.08em] text-ink-3">Новый человек</p>
      {error && <ErrorNote error={error} hint="Проверьте поля и попробуйте ещё раз." />}
      <div className="grid grid-cols-3 gap-2">
        <Field label="Фамилия">
          <TextInput value={lastName} autoFocus onChange={(e) => setLastName(e.target.value)} />
        </Field>
        <Field label="Имя">
          <TextInput value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </Field>
        <Field label="Отчество">
          <TextInput value={middleName} onChange={(e) => setMiddleName(e.target.value)} />
        </Field>
      </div>
      <Field label="Должность">
        <TextInput value={position} onChange={(e) => setPosition(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button variant="primary" onClick={submit} disabled={busy}>
          Добавить человека
        </Button>
        <Button onClick={onCancel}>Отмена</Button>
      </div>
    </div>
  )
}
