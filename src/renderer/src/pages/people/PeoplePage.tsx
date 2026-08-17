import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Person, PersonInput } from '@shared/types'
import { formatDate } from '@shared/dates'
import { TopBar } from '../../components/TopBar'
import {
  Button,
  EmptyState,
  ErrorNote,
  Field,
  Loading,
  TagStrip,
  TaskStatusDot,
  TextInput,
  labelColorVar
} from '../../components/ui'
import { useAction, useAsync } from '../../hooks/useAsync'
import { useAppStore } from '../../stores/app'
import { offerUndo } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Справочник людей: слева список с поиском, справа карточка человека –
 * реквизиты, совещания, поручения и доля выполненного в срок.
 */

const EMPTY_PERSON: PersonInput = {
  lastName: '',
  firstName: '',
  middleName: '',
  position: '',
  email: '',
  phone: '',
  active: true
}

export function PeoplePage(): JSX.Element {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState<PersonInput | null>(null)
  const [creating, setCreating] = useState(false)
  const [mergeWithId, setMergeWithId] = useState('')

  // dataVersion в зависимостях: отмена объединения возвращает запись в
  // справочник мимо этого экрана.
  const dataVersion = useAppStore((state) => state.dataVersion)
  const people = useAsync(() => api.people.list(), [dataVersion])
  const positions = useAsync(() => api.people.positions(), [dataVersion])
  const action = useAction()

  const list = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const all = people.data ?? []
    if (!normalized) return all
    return all.filter((person) =>
      [person.lastName, person.firstName, person.middleName, person.position]
        .join(' ')
        .toLowerCase()
        .includes(normalized)
    )
  }, [people.data, query])

  useEffect(() => {
    if (selectedId || creating) return
    const first = list[0]
    if (first) setSelectedId(first.id)
  }, [list, selectedId, creating])

  const startCreate = (): void => {
    setCreating(true)
    setSelectedId(null)
    setEditing({ ...EMPTY_PERSON })
    setMergeWithId('')
  }

  const startEdit = (person: Person): void => {
    setCreating(false)
    setEditing({
      lastName: person.lastName,
      firstName: person.firstName,
      middleName: person.middleName,
      position: person.position,
      email: person.email,
      phone: person.phone,
      active: person.active
    })
  }

  const save = (): void => {
    if (!editing) return
    if (creating) {
      action.run(
        () => api.people.create(editing),
        () => {
          setCreating(false)
          setEditing(null)
          people.reload()
          positions.reload()
        }
      )
      return
    }
    if (!selectedId) return
    action.run(
      () => api.people.update(selectedId, editing),
      () => {
        setEditing(null)
        people.reload()
        positions.reload()
      }
    )
  }

  return (
    <>
      <TopBar
        title="Люди"
        subtitle={people.data ? `${people.data.length} записей в справочнике` : ''}
        actions={
          <Button variant="primary" onClick={startCreate}>
            Новый человек
          </Button>
        }
      />

      {action.error && (
        <div className="p-page-pad pb-0">
          <ErrorNote error={action.error.message} hint={action.error.hint} />
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="flex w-[320px] flex-none flex-col border-r border-line bg-surface">
          <div className="flex h-filterbar flex-none items-center border-b border-line px-3">
            <TextInput
              className="h-control-sm"
              placeholder="Поиск по фамилии и должности"
              aria-label="Поиск по справочнику людей"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          {people.loading ? (
            <Loading what="Загружаем справочник" />
          ) : people.error ? (
            <div className="p-3">
              <ErrorNote error={people.error.message} hint={people.error.hint} />
            </div>
          ) : list.length === 0 ? (
            <p className="p-3 text-[13px] leading-5 text-ink-3">
              {query
                ? 'По этому запросу никого нет. Проверьте написание фамилии или очистите поиск.'
                : 'Справочник пуст. Добавьте первого человека, и он появится в подсказках редактора.'}
            </p>
          ) : (
            <div className="scroll-y min-h-0 flex-1">
              {list.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className={`flex w-full flex-col gap-[2px] border-b border-line px-3 py-2 text-left ${
                    person.id === selectedId ? 'bg-accent-soft' : 'hover:bg-surface-2'
                  }`}
                  onClick={() => {
                    setSelectedId(person.id)
                    setCreating(false)
                    setEditing(null)
                    setMergeWithId('')
                  }}
                >
                  <span className="flex items-center gap-2 text-[13px]">
                    <span className={person.active ? '' : 'text-ink-3 line-through'}>
                      {person.lastName} {person.firstName.charAt(0)}.
                      {person.middleName.charAt(0) ? `${person.middleName.charAt(0)}.` : ''}
                    </span>
                    {!person.active && (
                      <span className="ml-auto text-[11px] text-ink-3">не работает</span>
                    )}
                  </span>
                  <span className="truncate text-[11px] text-ink-3">{person.position || '–'}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="scroll-y min-h-0 flex-1 bg-bg">
          {creating && editing ? (
            <PersonForm
              title="Новый человек"
              value={editing}
              positions={positions.data ?? []}
              busy={action.busy}
              onChange={setEditing}
              onSave={save}
              onCancel={() => {
                setCreating(false)
                setEditing(null)
              }}
            />
          ) : editing && selectedId ? (
            <PersonForm
              title="Правка записи"
              value={editing}
              positions={positions.data ?? []}
              busy={action.busy}
              onChange={setEditing}
              onSave={save}
              onCancel={() => setEditing(null)}
            />
          ) : selectedId ? (
            <PersonCardView
              key={selectedId}
              personId={selectedId}
              people={people.data ?? []}
              mergeWithId={mergeWithId}
              onMergeWithChange={setMergeWithId}
              onEdit={startEdit}
              busy={action.busy}
              onDelete={(person) =>
                action.run(
                  () => api.people.remove(person.id),
                  (removed) => {
                    if (!removed) return
                    setSelectedId(null)
                    setMergeWithId('')
                    people.reload()
                    positions.reload()
                  }
                )
              }
              onMerge={(keepId, mergeId) =>
                action.run(
                  async () => {
                    const kept = await api.people.merge(keepId, mergeId)
                    // Объединение тихо переписывает связи по всей базе –
                    // именно поэтому вернуть его предлагается сразу.
                    await offerUndo(() => {
                      people.reload()
                      positions.reload()
                    })
                    return kept
                  },
                  () => {
                    setMergeWithId('')
                    people.reload()
                  }
                )
              }
            />
          ) : (
            <EmptyState
              title="Никто не выбран"
              description="Выберите человека слева, чтобы увидеть его совещания и поручения."
              actions={<Button onClick={startCreate}>Новый человек</Button>}
            />
          )}
        </div>
      </div>
    </>
  )
}

/* ── Форма ───────────────────────────────────────────────────────────────── */

function PersonForm({
  title,
  value,
  positions,
  busy,
  onChange,
  onSave,
  onCancel
}: {
  title: string
  value: PersonInput
  positions: { id: string; name: string }[]
  busy: boolean
  onChange: (value: PersonInput) => void
  onSave: () => void
  onCancel: () => void
}): JSX.Element {
  const set = <K extends keyof PersonInput>(key: K, next: PersonInput[K]): void =>
    onChange({ ...value, [key]: next })

  return (
    <form
      className="flex w-[560px] flex-col gap-3 p-page-pad"
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      <h2 className="text-[16px] font-semibold">{title}</h2>

      <Field label="Фамилия">
        <TextInput
          value={value.lastName}
          autoFocus
          onChange={(event) => set('lastName', event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Имя">
          <TextInput
            value={value.firstName}
            onChange={(event) => set('firstName', event.target.value)}
          />
        </Field>
        <Field label="Отчество">
          <TextInput
            value={value.middleName}
            onChange={(event) => set('middleName', event.target.value)}
          />
        </Field>
      </div>
      <Field
        label="Должность"
        hint="Должность сохраняется в протоколе на момент совещания и потом не меняется."
      >
        <TextInput
          list="protokol-positions"
          value={value.position}
          onChange={(event) => set('position', event.target.value)}
        />
      </Field>
      <datalist id="protokol-positions">
        {positions.map((position) => (
          <option key={position.id} value={position.name} />
        ))}
      </datalist>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Почта">
          <TextInput value={value.email} onChange={(event) => set('email', event.target.value)} />
        </Field>
        <Field label="Телефон">
          <TextInput value={value.phone} onChange={(event) => set('phone', event.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={value.active}
          onChange={(event) => set('active', event.target.checked)}
        />
        Работает сейчас – показывать в подсказках редактора
      </label>

      <div className="mt-2 flex gap-2">
        <Button variant="primary" type="submit" disabled={busy || !value.lastName.trim()}>
          Сохранить
        </Button>
        <Button onClick={onCancel}>Отмена</Button>
        {!value.lastName.trim() && (
          <span className="self-center text-[12px] text-ink-3">Фамилия обязательна.</span>
        )}
      </div>
    </form>
  )
}

/* ── Карточка ────────────────────────────────────────────────────────────── */

function PersonCardView({
  personId,
  people,
  mergeWithId,
  busy,
  onMergeWithChange,
  onEdit,
  onDelete,
  onMerge
}: {
  personId: string
  people: Person[]
  mergeWithId: string
  busy: boolean
  onMergeWithChange: (value: string) => void
  onEdit: (person: Person) => void
  onDelete: (person: Person) => void
  onMerge: (keepId: string, mergeId: string) => void
}): JSX.Element {
  const navigate = useNavigate()
  const card = useAsync(() => api.people.card(personId), [personId])

  if (card.loading) return <Loading what="Загружаем карточку" />
  if (card.error || !card.data) {
    return (
      <div className="p-page-pad">
        <ErrorNote
          error={card.error?.message ?? 'Карточку загрузить не удалось'}
          hint={card.error?.hint ?? 'Выберите человека в списке ещё раз.'}
        />
      </div>
    )
  }

  const { person, protocols, tasks, doneInTime, doneTotal } = card.data
  const open = tasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled')
  const overdue = tasks.filter((task) => task.overdue)
  const share = doneTotal === 0 ? null : Math.round((doneInTime / doneTotal) * 100)

  return (
    <div className="flex flex-col gap-5 p-page-pad">
      <header className="flex items-start gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-[22px] font-semibold leading-7">
            {person.lastName} {person.firstName} {person.middleName}
          </h2>
          <p className="text-[13px] text-ink-2">{person.position || 'должность не указана'}</p>
          <p className="flex gap-4 text-[12px] text-ink-3">
            <span className="selectable">{person.email || 'почта не указана'}</span>
            <span className="selectable">{person.phone || 'телефон не указан'}</span>
            {!person.active && <span>в справочнике помечен как не работающий</span>}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <Button onClick={() => onEdit(person)}>Править</Button>
          <Button
            variant="primary"
            onClick={() => navigate(`/export?kind=task-summary&personId=${person.id}`)}
          >
            Выписка по человеку
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-4 gap-3">
        <Stat title="Совещаний" value={String(protocols.length)} />
        <Stat title="Поручений всего" value={String(tasks.length)} />
        <Stat title="Открытых" value={String(open.length)} />
        <Stat title="Просрочено" value={String(overdue.length)} alarming={overdue.length > 0} />
      </div>

      <p className="text-[13px] text-ink-2">
        {doneTotal === 0
          ? 'Завершённых поручений пока нет, доля выполненного в срок не считается.'
          : `Выполнено в срок ${doneInTime} из ${doneTotal} завершённых поручений – ${share} %.`}
      </p>

      <section className="flex flex-col gap-2">
        <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
          Поручения – {tasks.length}
        </h3>
        {tasks.length === 0 ? (
          <p className="text-[13px] text-ink-3">Поручений на этого человека нет.</p>
        ) : (
          <div className="border border-line bg-surface">
            {tasks.map((task) => (
              <button
                key={task.id}
                type="button"
                className="flex w-full items-center gap-[14px] border-b border-line px-[14px] py-2 text-left last:border-b-0 hover:bg-surface-2"
                onClick={() => navigate(`/protocols/${task.protocolId}`)}
              >
                <span
                  className="w-[92px] flex-none font-mono text-[12px]"
                  style={task.overdue ? { color: 'var(--st-overdue)' } : undefined}
                >
                  {formatDate(task.dueDate) || 'без срока'}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px]">{task.text}</span>
                <span className="w-[120px] flex-none">
                  <TaskStatusDot status={task.status} overdue={task.overdue} />
                </span>
                <span className="w-[180px] flex-none">
                  <TagStrip tags={task.tags} />
                </span>
                <span className="w-[80px] flex-none text-right font-mono text-[12px] text-accent">
                  № {task.protocolNumber}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
          Участвовал в совещаниях – {protocols.length}
        </h3>
        {protocols.length === 0 ? (
          <p className="text-[13px] text-ink-3">
            Этот человек ещё не значится участником ни одного протокола.
          </p>
        ) : (
          <div className="border border-line bg-surface">
            {protocols.map((protocol) => (
              <button
                key={protocol.id}
                type="button"
                className="flex w-full items-center gap-[14px] border-b border-line px-[14px] py-2 text-left last:border-b-0 hover:bg-surface-2"
                onClick={() => navigate(`/protocols/${protocol.id}`)}
              >
                <span className="w-[92px] flex-none font-mono text-[12px] font-semibold">
                  № {protocol.number}
                </span>
                <span className="w-[104px] flex-none font-mono text-[12px] text-ink-2">
                  {formatDate(protocol.date)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  {protocol.meetingTypeName}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2 border-t border-line pt-4">
        <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Объединить дубли</h3>
        <p className="text-[13px] leading-5 text-ink-2">
          Если один и тот же человек заведён дважды, выберите вторую запись. Её протоколы,
          выступления и поручения перейдут на {person.lastName} {person.firstName.charAt(0)}., а
          сама запись будет удалена. Должности в старых протоколах останутся прежними – они снимок
          на день совещания.
        </p>
        <div className="flex items-center gap-2">
          <select
            className="h-control border border-line-strong bg-paper px-[10px] text-[13px]"
            value={mergeWithId}
            aria-label="Запись, которую присоединить"
            onChange={(event) => onMergeWithChange(event.target.value)}
          >
            <option value="">выберите запись</option>
            {people
              .filter((other) => other.id !== person.id)
              .map((other) => (
                <option key={other.id} value={other.id}>
                  {other.lastName} {other.firstName.charAt(0)}. –{' '}
                  {other.position || 'без должности'}
                </option>
              ))}
          </select>
          <Button
            variant="danger"
            disabled={!mergeWithId}
            onClick={() => onMerge(person.id, mergeWithId)}
          >
            Объединить
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-2 border-t border-line pt-4">
        <h3 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">
          Удалить из справочника
        </h3>
        <p className="text-[13px] leading-5 text-ink-2">
          Запись пропадёт из справочника и из подсказок редактора. Протоколы и поручения останутся
          целыми: фамилия и должность хранятся в них снимком на день совещания. Если человек просто
          уволился, лучше снять галочку «Работает сейчас» в правке – история останется связной.
        </p>
        <div>
          <Button variant="danger" disabled={busy} onClick={() => onDelete(person)}>
            Удалить человека
          </Button>
        </div>
      </section>
    </div>
  )
}

function Stat({
  title,
  value,
  alarming
}: {
  title: string
  value: string
  alarming?: boolean
}): JSX.Element {
  return (
    <div
      className="flex h-[72px] flex-col justify-between border border-line bg-surface px-[14px] py-3"
      style={{
        borderLeft: `3px solid ${alarming ? 'var(--st-overdue)' : labelColorVar(4)}`
      }}
    >
      <span className="text-[11px] uppercase leading-[14px] tracking-[0.08em] text-ink-3">
        {title}
      </span>
      <span
        className="font-mono text-[24px] font-semibold leading-none"
        style={alarming ? { color: 'var(--st-overdue)' } : undefined}
      >
        {value}
      </span>
    </div>
  )
}
