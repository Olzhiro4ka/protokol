import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type {
  AgendaItemInput,
  EditorDraft,
  MeetingTemplate,
  Participant,
  ParticipantInput,
  ParticipantRole,
  Person,
  ProtocolFull,
  ProtocolInput,
  Task
} from '@shared/types'
import { formatStamp, today } from '@shared/dates'
import { nameWithInitials } from '@shared/names'
import { TopBar } from '../../components/TopBar'
import { Button, ErrorNote, Field, Hotkey, Loading, TextInput } from '../../components/ui'
import { PersonPicker } from '../../components/PersonPicker'
import { DateField } from '../../components/DateField'
import { DocumentSheet } from '../../components/DocumentSheet'
import { AgendaCard } from './AgendaCard'
import { SignDialog } from '../../components/SignDialog'
import { ParticipantsPaste } from '../../components/ParticipantsPaste'
import { useSignFlow } from '../../hooks/useSignFlow'
import { focusAnchorWhenReady } from '../../anchors'
import { SHORTCUTS, formatKeys, useShortcuts } from '../../shortcuts'
import { useAppStore } from '../../stores/app'
import { notify, offerUndo } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Редактор протокола. Черновик сохраняется сам после каждой правки,
 * состояние сохранения видно в шапке.
 *
 * Горячие клавиши (на macOS вместо Ctrl используется Cmd):
 *   Ctrl+S              сохранить сейчас
 *   Ctrl+Enter          новый вопрос повестки
 *   Ctrl+Shift+Enter    новое поручение под последним вопросом
 *   Ctrl+D              переключить Форма / Документ
 *   Ctrl+P              печать протокола
 *   Esc                 выйти из поля ввода
 */

/** Пауза, после которой черновик пишется. */
const DRAFT_DEBOUNCE_MS = 500
/** И предельный промежуток между записями при непрерывном наборе. */
const DRAFT_MAX_GAP_MS = 2000

type SaveState =
  | { kind: 'clean' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  | { kind: 'failed'; message: string; hint: string }

const ROLE_TITLE: Record<ParticipantRole, string> = {
  chair: 'Председательствующий',
  secretary: 'Секретарь',
  present: 'Присутствовали',
  invited: 'Приглашённые',
  absent: 'Отсутствовали'
}

export function EditorPage(): JSX.Element {
  const params = useParams<{ id?: string }>()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const settingsOrgShort = useAppStore((state) => state.orgShort)
  const meetingTypes = useAppStore((state) => state.meetingTypes)
  const documentFormat = useAppStore((state) => state.document)
  const refreshShell = useAppStore((state) => state.refresh)

  const [protocolId, setProtocolId] = useState<string | null>(params.id ?? null)
  const [draft, setDraft] = useState<ProtocolInput | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [status, setStatus] = useState<ProtocolFull['status']>('draft')
  const [people, setPeople] = useState<Person[]>([])
  const [templates, setTemplates] = useState<MeetingTemplate[]>([])
  const [save, setSave] = useState<SaveState>({ kind: 'clean' })
  const [view, setView] = useState<'form' | 'document'>('form')
  const [printError, setPrintError] = useState('')
  // Несохранённые правки из прошлого запуска и подтверждение отказа от них.
  const [pasting, setPasting] = useState(false)
  const [recovery, setRecovery] = useState<EditorDraft | null>(null)
  const [discarding, setDiscarding] = useState(false)
  const [fatal, setFatal] = useState<{ message: string; hint: string } | null>(null)

  const timer = useRef<number | null>(null)
  const draftTimer = useRef<number | null>(null)
  const lastDraftAt = useRef(0)
  const pending = useRef<ProtocolInput | null>(null)
  // Из формы что-то убрали: после ближайшего сохранения предложим вернуть.
  const removedSomething = useRef(false)
  // Перечитывание черновика объявлено ниже сохранения, поэтому ссылка.
  const reloadDraftRef = useRef<() => Promise<void>>(async () => undefined)
  // Якорь из адреса, к которому уже переходили.
  const jumped = useRef<string | null>(null)
  // Создание черновика запускается ровно один раз на один адрес: в режиме
  // разработки React намеренно прогоняет эффекты дважды, а два создания
  // подряд дали бы два протокола вместо одного.
  const started = useRef<string | null>(null)

  /* ── Загрузка или создание черновика ───────────────────────────────────── */

  useEffect(() => {
    void api.people.list().then(setPeople)
    void api.dict.templates().then(setTemplates)
  }, [])

  useEffect(() => {
    const key = params.id ?? 'new'
    if (started.current === key) return
    started.current = key

    async function start(): Promise<void> {
      try {
        if (params.id) {
          const loaded = await api.protocols.get(params.id)
          if (!loaded) throw new Error('Протокол не найден')
          setProtocolId(loaded.id)
          setStatus(loaded.status)
          setTasks(loaded.tasks)
          setDraft(toInput(loaded))

          // Правки, не дожившие до сохранения в прошлый раз. Ничего не
          // подставляем молча: решает человек.
          const saved = await api.drafts.get(loaded.id)
          if (saved.draft && saved.newer) setRecovery(saved.draft)
          return
        }

        // Новый протокол: создаём черновик сразу, чтобы автосохранение,
        // разбор РЕШИЛИ и поручения работали без особых случаев.
        const settings = await api.settings.get()
        const date = today()
        const type = (await api.dict.meetingTypes())[0] ?? null
        const number = await api.protocols.nextNumber(type?.id ?? null, date)
        const created = await api.protocols.create({
          number,
          date,
          meetingTypeId: type?.id ?? null,
          orgFullName: settings.organization.fullName,
          orgShortName: settings.organization.shortName,
          city: settings.organization.city,
          templateId: null,
          participants: [],
          agenda: []
        })
        void refreshShell()
        navigate(`/protocols/${created}/edit`, { replace: true })
      } catch (error) {
        setFatal({
          message: error instanceof Error ? error.message : String(error),
          hint: 'Вернитесь к списку протоколов и попробуйте ещё раз.'
        })
      }
    }

    void start()
  }, [params.id, navigate, refreshShell])

  /* ── Автосохранение ────────────────────────────────────────────────────── */

  /** Записать черновик прямо сейчас. Ошибку запись глотает намеренно. */
  const writeDraft = useCallback(
    (value: ProtocolInput) => {
      if (!protocolId) return
      lastDraftAt.current = Date.now()
      void api.drafts.put(protocolId, value).catch(() => {
        // Черновик – подстраховка. Если она не записалась, основное
        // сохранение всё равно идёт своим чередом, и мешать ему нечем.
      })
    },
    [protocolId]
  )

  const persist = useCallback(
    async (input: ProtocolInput): Promise<string[] | null> => {
      if (!protocolId) return null
      setSave({ kind: 'saving' })
      try {
        const ids = await api.protocols.save(protocolId, input)
        // Новые вопросы получили идентификаторы – подставляем их в форму,
        // иначе следующее сохранение создаст дубликаты.
        setDraft((current) =>
          current
            ? {
                ...current,
                agenda: current.agenda.map((item, index) => ({
                  ...item,
                  id: ids[index] ?? item.id
                }))
              }
            : current
        )
        setSave({
          kind: 'saved',
          at: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
        })
        // Убранный вопрос или участник уходят из базы только при сохранении,
        // поэтому вернуть их предлагается здесь, а не в момент нажатия.
        if (removedSomething.current) {
          removedSomething.current = false
          void offerUndo(() => reloadDraftRef.current())
        }
        return ids
      } catch (error) {
        setSave({
          kind: 'failed',
          message: error instanceof Error ? error.message : String(error),
          hint: 'Правки остались на экране. Нажмите Ctrl+S, чтобы повторить сохранение.'
        })
        return null
      }
    },
    [protocolId]
  )

  const change = useCallback(
    (next: ProtocolInput) => {
      setDraft(next)
      pending.current = next
      setSave({ kind: 'dirty' })
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        const value = pending.current
        if (value) void persist(value)
      }, 800)

      /*
       * Отдельная запись правок, независимая от основного сохранения.
       *
       * Обе задержки сбрасываются на каждой букве, поэтому при непрерывном
       * наборе не срабатывает ни одна: текст живёт только в памяти окна.
       * Отсюда второе условие – раз в две секунды черновик пишется всё
       * равно, не дожидаясь паузы. Это и есть страховка от падения.
       */
      if (draftTimer.current) window.clearTimeout(draftTimer.current)
      if (Date.now() - lastDraftAt.current >= DRAFT_MAX_GAP_MS) {
        writeDraft(next)
      } else {
        draftTimer.current = window.setTimeout(
          () => writeDraft(pending.current ?? next),
          DRAFT_DEBOUNCE_MS
        )
      }
    },
    [persist, writeDraft]
  )

  const saveNow = useCallback(async (): Promise<string[] | null> => {
    if (timer.current) window.clearTimeout(timer.current)
    const value = pending.current ?? draft
    if (!value) return null
    return persist(value)
  }, [draft, persist])

  /** Сохраняет и возвращает идентификатор вопроса по его порядковому номеру. */
  const ensureSavedItem = useCallback(
    async (index: number): Promise<string | null> => {
      const ids = await saveNow()
      return ids?.[index] ?? draft?.agenda[index]?.id ?? null
    },
    [saveNow, draft]
  )

  const reloadTasks = useCallback(() => {
    if (!protocolId) return
    void api.protocols.get(protocolId).then((loaded) => {
      if (loaded) setTasks(loaded.tasks)
    })
  }, [protocolId])

  /**
   * Перечитывает протокол из базы целиком. Нужен после возврата удалённого:
   * вопрос вернулся в базу, а на экране его нет – форма о нём не знает.
   */
  const reloadDraft = useCallback(async (): Promise<void> => {
    if (!protocolId) return
    const loaded = await api.protocols.get(protocolId)
    if (!loaded) return
    pending.current = null
    setStatus(loaded.status)
    setTasks(loaded.tasks)
    setDraft(toInput(loaded))
    setSave({ kind: 'clean' })
  }, [protocolId])

  useEffect(() => {
    reloadDraftRef.current = reloadDraft
  }, [reloadDraft])

  /*
   * Замечание проверки, нажатое на экране просмотра, приводит сюда с якорем
   * в адресе. Один якорь – один переход: иначе фокус прыгал бы обратно при
   * каждой правке.
   */
  useEffect(() => {
    const anchor = search.get('anchor')
    if (!anchor || !draft || jumped.current === anchor) return
    jumped.current = anchor
    setView('form')
    focusAnchorWhenReady(anchor)
  }, [search, draft])

  /* ── Действия ──────────────────────────────────────────────────────────── */

  const addQuestion = useCallback(() => {
    setDraft((current) => {
      if (!current) return current
      const next: ProtocolInput = {
        ...current,
        agenda: [
          ...current.agenda,
          {
            id: null,
            title: '',
            speakers: [],
            listened: '',
            spoke: '',
            spokePeople: [],
            decided: ''
          }
        ]
      }
      pending.current = next
      setSave({ kind: 'dirty' })
      return next
    })
  }, [])

  const afterSigned = useCallback(async () => {
    void refreshShell()
    navigate(`/protocols/${protocolId}`)
  }, [navigate, protocolId, refreshShell])

  const signing = useSignFlow({ protocolId, beforeCheck: saveNow, onSigned: afterSigned })

  /* ── Печать ────────────────────────────────────────────────────────────── */

  /**
   * Печатается то, что лежит в базе, поэтому сначала сохранение, потом
   * печать: иначе на бумагу уйдёт предыдущая редакция.
   */
  const printProtocol = useCallback(async (): Promise<void> => {
    if (!protocolId) return
    setPrintError('')
    try {
      await saveNow()
      await api.print.dialog({ kind: 'protocol', protocolId })
    } catch (error) {
      setPrintError(
        `Напечатать не удалось. ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }, [protocolId, saveNow])

  /* ── Горячие клавиши ───────────────────────────────────────────────────── */

  // Сочетания берутся из общего реестра: здесь только действия.
  useShortcuts({
    save: () => void saveNow(),
    newQuestion: () => addQuestion(),
    newTask: () => {
      const last = document.querySelector<HTMLInputElement>(
        '[data-agenda-card]:last-of-type input[aria-label="Текст нового поручения"]'
      )
      last?.focus()
    },
    toggleView: () => setView((current) => (current === 'form' ? 'document' : 'form')),
    print: () => void printProtocol(),
    blur: () => {
      const active = document.activeElement
      if (active instanceof HTMLElement) active.blur()
    }
  })

  /* ── Отрисовка ─────────────────────────────────────────────────────────── */

  if (fatal) {
    return (
      <>
        <TopBar title="Протокол" />
        <div className="p-page-pad">
          <ErrorNote error={fatal.message} hint={fatal.hint} />
          <Button className="mt-3" onClick={() => navigate('/protocols')}>
            К списку протоколов
          </Button>
        </div>
      </>
    )
  }

  if (!draft || !protocolId) {
    return (
      <>
        <TopBar title="Протокол" />
        <Loading what="Готовим черновик" />
      </>
    )
  }

  const participantsByRole = (role: ParticipantRole): ParticipantInput[] =>
    draft.participants.filter((person) => person.role === role)

  const setParticipants = (next: ParticipantInput[]): void => {
    // Состав стал короче – значит, кого-то убрали, и это можно вернуть.
    if (next.length < draft.participants.length) removedSomething.current = true
    change({ ...draft, participants: next })
  }

  const addParticipant = (person: Person, role: ParticipantRole): void => {
    const name = nameWithInitials(person)
    const without =
      role === 'chair' || role === 'secretary'
        ? draft.participants.filter((item) => item.role !== role)
        : draft.participants
    setParticipants([
      ...without,
      { personId: person.id, role, name, position: person.position, note: '' }
    ])
  }

  const applyTemplate = (template: MeetingTemplate): void => {
    change({
      ...draft,
      templateId: template.id,
      meetingTypeId: template.meetingTypeId ?? draft.meetingTypeId,
      participants: template.participants.map((person) => ({
        personId: person.personId,
        role: person.role,
        name: person.name,
        position: person.position,
        note: ''
      })),
      agenda:
        draft.agenda.length > 0
          ? draft.agenda
          : template.agenda.map((title) => ({
              id: null,
              title,
              speakers: [],
              listened: '',
              spoke: '',
              spokePeople: [],
              decided: ''
            }))
    })
  }

  return (
    <>
      <TopBar
        title={`Протокол № ${draft.number}`}
        subtitle={<SaveIndicator state={save} />}
        back={
          <Button variant="quiet" onClick={() => navigate('/protocols')}>
            ← Протоколы
          </Button>
        }
        actions={
          <>
            <div className="flex h-seg border border-line-strong">
              <button
                type="button"
                className={`px-[14px] text-[12px] ${view === 'form' ? 'bg-accent font-semibold text-on-accent' : 'bg-paper text-ink-2'}`}
                onClick={() => setView('form')}
              >
                Форма
              </button>
              <button
                type="button"
                className={`px-[14px] text-[12px] ${view === 'document' ? 'bg-accent font-semibold text-on-accent' : 'bg-paper text-ink-2'}`}
                onClick={() => setView('document')}
              >
                Документ
              </button>
            </div>
            <Button variant="primary" disabled={signing.busy} onClick={() => void signing.start()}>
              Подписать и закрыть
            </Button>
          </>
        }
      />

      {recovery && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-soft px-page-pad py-2">
          <span className="text-[13px]">
            Найдены несохранённые правки от {formatStamp(recovery.updatedAt)}.
          </span>
          {discarding ? (
            <>
              <span className="text-[12px] text-ink-2">
                Отклонить их? Вернуть после этого будет нельзя.
              </span>
              <Button
                variant="danger"
                onClick={() => {
                  const payload = recovery
                  setRecovery(null)
                  setDiscarding(false)
                  void api.drafts.drop(payload.protocolId)
                }}
              >
                Отклонить
              </Button>
              <Button onClick={() => setDiscarding(false)}>Не отклонять</Button>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                onClick={() => {
                  change(recovery.payload)
                  setRecovery(null)
                }}
              >
                Восстановить
              </Button>
              <Button onClick={() => setDiscarding(true)}>Отклонить</Button>
            </>
          )}
        </div>
      )}

      {save.kind === 'failed' && (
        <div className="p-page-pad pb-0">
          <ErrorNote error={save.message} hint={save.hint} />
        </div>
      )}

      {signing.issues && (
        <SignDialog
          issues={signing.issues}
          busy={signing.busy}
          onFix={(anchor) => {
            signing.close()
            // Замечания есть и по документу, и по форме, поэтому сначала
            // возвращаемся в форму, а потом ищем поле.
            setView('form')
            focusAnchorWhenReady(anchor)
          }}
          onSignAnyway={() => void signing.signAnyway()}
          onClose={signing.close}
        />
      )}

      {pasting && (
        <ParticipantsPaste
          existing={draft.participants}
          onAdd={(added, role) => {
            setPasting(false)
            if (added.length === 0) return
            /*
             * Председатель и секретарь – по одному: список, вставленный в эти
             * разделы, оставляет последнего, иначе в протоколе окажется два
             * председателя.
             */
            const single = role === 'chair' || role === 'secretary'
            const kept = single
              ? draft.participants.filter((item) => item.role !== role)
              : draft.participants
            const next = single ? added.slice(-1) : added
            setParticipants([...kept, ...next])
            // Новые люди могли появиться в справочнике – подсказки должны их знать.
            void api.people.list().then(setPeople)
            notify(
              `Добавлено участников: ${next.length}.`,
              'Роль и должность можно поправить в составе.'
            )
          }}
          onClose={() => setPasting(false)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        {view === 'document' ? (
          <div className="scroll-y flex min-h-0 flex-1 flex-col items-center bg-bg px-4 py-6">
            <DocumentSheet
              format={documentFormat}
              protocol={{
                id: protocolId,
                number: draft.number,
                date: draft.date,
                meetingTypeId: draft.meetingTypeId,
                meetingTypeName:
                  meetingTypes.find((type) => type.id === draft.meetingTypeId)?.name ?? '',
                meetingTypeGenitive:
                  meetingTypes.find((type) => type.id === draft.meetingTypeId)?.genitive ?? '',
                orgFullName: draft.orgFullName,
                orgShortName: draft.orgShortName,
                city: draft.city,
                status,
                signedAt: null,
                templateId: draft.templateId,
                createdAt: '',
                updatedAt: ''
              }}
              participants={draft.participants.map((person, index) => ({
                ...person,
                id: `draft-${index}`,
                sortOrder: index
              }))}
              agenda={draft.agenda.map((item, index) => ({
                id: item.id ?? `draft-${index}`,
                position: index + 1,
                title: item.title,
                speakers: item.speakers,
                listened: item.listened,
                spoke: item.spoke,
                spokePeople: item.spokePeople,
                decided: item.decided
              }))}
              tasks={tasks}
            />
          </div>
        ) : (
          <div className="scroll-y flex min-h-0 flex-1 flex-col gap-3 bg-bg px-page-pad py-[14px]">
            {/* Шапка */}
            <section className="border border-line bg-surface">
              <header className="flex h-head-panel items-center border-b border-line px-[14px] text-[11px] uppercase tracking-[0.1em] text-ink-3">
                Шапка
              </header>
              <div className="grid grid-cols-[2fr_1fr_1fr] gap-x-3 gap-y-[10px] p-3">
                <Field label="Организация" data-anchor="organization">
                  <TextInput
                    value={draft.orgFullName}
                    onChange={(event) => change({ ...draft, orgFullName: event.target.value })}
                  />
                </Field>
                <Field label="Дата" data-anchor="date">
                  <DateField
                    aria-label="Дата протокола"
                    value={draft.date}
                    onChange={(date) => change({ ...draft, date })}
                  />
                </Field>
                <Field
                  label="Номер"
                  data-anchor="number"
                  hint={
                    <button
                      type="button"
                      className="text-accent hover:underline"
                      onClick={() => {
                        void api.protocols
                          .nextNumber(draft.meetingTypeId, draft.date)
                          .then((number) => change({ ...draft, number }))
                      }}
                    >
                      Подставить следующий
                    </button>
                  }
                >
                  <TextInput
                    className="font-mono"
                    value={draft.number}
                    onChange={(event) => change({ ...draft, number: event.target.value })}
                  />
                </Field>
                <Field label="Вид совещания">
                  <select
                    className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                    value={draft.meetingTypeId ?? ''}
                    onChange={(event) =>
                      change({ ...draft, meetingTypeId: event.target.value || null })
                    }
                  >
                    <option value="">не выбран</option>
                    {meetingTypes.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Город">
                  <TextInput
                    value={draft.city}
                    onChange={(event) => change({ ...draft, city: event.target.value })}
                  />
                </Field>
                <Field label="Сокращённое наименование" hint={settingsOrgShort ?? undefined}>
                  <TextInput
                    value={draft.orgShortName}
                    onChange={(event) => change({ ...draft, orgShortName: event.target.value })}
                  />
                </Field>
              </div>
            </section>

            {/* Участники */}
            <section className="border border-line bg-surface">
              <header className="flex h-head-panel items-center gap-3 border-b border-line px-[14px]">
                <span className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Участники</span>
                <button
                  type="button"
                  className="ml-auto flex-none whitespace-nowrap text-[12px] text-accent hover:underline"
                  onClick={() => setPasting(true)}
                >
                  Вставить списком
                </button>
                {templates.length > 0 && (
                  <select
                    className="h-control-sm min-w-0 flex-none border border-line-strong bg-paper px-2 text-[12px]"
                    value=""
                    aria-label="Взять состав из шаблона"
                    onChange={(event) => {
                      const template = templates.find((item) => item.id === event.target.value)
                      if (template) applyTemplate(template)
                    }}
                  >
                    <option value="">Взять состав из шаблона</option>
                    {templates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                )}
              </header>
              <div className="flex flex-col gap-[10px] p-3" data-anchor="participants">
                <div className="grid grid-cols-2 gap-[14px]">
                  <SingleRole
                    role="chair"
                    current={participantsByRole('chair')[0]}
                    onPick={(person) => addParticipant(person, 'chair')}
                    onClear={() =>
                      setParticipants(draft.participants.filter((item) => item.role !== 'chair'))
                    }
                  />
                  <SingleRole
                    role="secretary"
                    current={participantsByRole('secretary')[0]}
                    onPick={(person) => addParticipant(person, 'secretary')}
                    onClear={() =>
                      setParticipants(
                        draft.participants.filter((item) => item.role !== 'secretary')
                      )
                    }
                  />
                </div>

                {(['present', 'invited', 'absent'] as ParticipantRole[]).map((role) => (
                  <MultiRole
                    key={role}
                    role={role}
                    items={participantsByRole(role)}
                    all={draft.participants}
                    onPick={(person) => addParticipant(person, role)}
                    onChange={setParticipants}
                  />
                ))}
              </div>
            </section>

            {/* Вопросы повестки */}
            {draft.agenda.map((item, index) => (
              <AgendaCard
                key={item.id ?? `new-${index}`}
                item={item}
                index={index}
                total={draft.agenda.length}
                protocolId={protocolId}
                protocolDate={draft.date}
                people={people}
                tasks={tasks.filter((task) => task.agendaItemId === item.id)}
                onChange={(next) =>
                  change({
                    ...draft,
                    agenda: draft.agenda.map((current, position) =>
                      position === index ? next : current
                    )
                  })
                }
                onRemove={() => {
                  removedSomething.current = true
                  change({
                    ...draft,
                    agenda: draft.agenda.filter((_, position) => position !== index)
                  })
                }}
                onMove={(direction) => {
                  const target = index + direction
                  if (target < 0 || target >= draft.agenda.length) return
                  const agenda = [...draft.agenda]
                  const moved = agenda[index]
                  const other = agenda[target]
                  if (!moved || !other) return
                  agenda[index] = other
                  agenda[target] = moved
                  change({ ...draft, agenda })
                }}
                onTasksChanged={reloadTasks}
                ensureSaved={() => ensureSavedItem(index)}
              />
            ))}

            <button
              type="button"
              onClick={addQuestion}
              data-anchor="agenda"
              className="flex h-head-panel items-center justify-center gap-[10px] border border-dashed border-line-strong text-[13px] text-ink-2 hover:bg-surface"
            >
              Добавить вопрос <Hotkey>Ctrl+Enter</Hotkey>
            </button>
          </div>
        )}

        <aside className="flex w-panel-editor flex-none flex-col border-l border-line bg-surface">
          <div className="flex flex-col gap-2 border-b border-line p-[14px]">
            <span className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Повестка</span>
            {draft.agenda.length === 0 ? (
              <p className="text-[12px] text-ink-3">Вопросов пока нет.</p>
            ) : (
              draft.agenda.map((item, index) => (
                <div key={item.id ?? index} className="flex items-baseline gap-2 px-2 py-[6px]">
                  <span className="font-mono text-[12px] text-ink-3">{index + 1}</span>
                  <span className="text-[12px] leading-[16px] text-ink-2">
                    {item.title || 'Вопрос без заголовка'}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="flex flex-col gap-2 border-b border-line p-[14px]">
            <span className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Состояние</span>
            <SaveIndicator state={save} />
            <p className="text-[12px] leading-[17px] text-ink-3">
              Черновик хранится в папке данных, сохранение идёт после каждой правки.
            </p>
            {printError && <p className="text-[12px] leading-[17px] text-overdue">{printError}</p>}
          </div>

          <div className="flex flex-col gap-[7px] p-[14px]">
            <span className="text-[11px] uppercase tracking-[0.1em] text-ink-3">Клавиатура</span>
            {SHORTCUTS.filter((item) => item.scope === 'editor').map((item) => (
              <div key={item.id} className="flex items-baseline gap-[10px]">
                <span className="w-[120px] flex-none font-mono text-[11px] text-ink-2">
                  {formatKeys(item.keys)}
                </span>
                <span className="text-[12px] leading-[16px] text-ink-2">{item.title}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </>
  )
}

function SaveIndicator({ state }: { state: SaveState }): JSX.Element {
  const map: Record<SaveState['kind'], { color: string; text: string }> = {
    clean: { color: 'var(--line-strong)', text: 'изменений нет' },
    dirty: { color: 'var(--st-progress)', text: 'есть несохранённые правки' },
    saving: { color: 'var(--st-progress)', text: 'сохраняем…' },
    saved: { color: 'var(--st-done)', text: '' },
    failed: { color: 'var(--st-overdue)', text: 'сохранить не удалось' }
  }
  const view = map[state.kind]
  const text = state.kind === 'saved' ? `сохранено ${state.at}` : view.text
  return (
    <span className="flex items-center gap-[6px] font-mono text-[12px] text-ink-2">
      <span
        className="h-[6px] w-[6px] rounded-full"
        style={{ background: view.color }}
        aria-hidden
      />
      {text}
    </span>
  )
}

function SingleRole({
  role,
  current,
  onPick,
  onClear
}: {
  role: 'chair' | 'secretary'
  current: ParticipantInput | undefined
  onPick: (person: Person) => void
  onClear: () => void
}): JSX.Element {
  return (
    <div className="flex flex-col gap-1" data-anchor={role}>
      <span className="text-[11px] text-ink-3">{ROLE_TITLE[role]}</span>
      {current ? (
        <div className="flex h-control items-center gap-2 border border-line-strong bg-paper px-[10px] text-[13px]">
          <span className="truncate">
            {current.name}
            {current.position ? `, ${current.position}` : ''}
          </span>
          <button
            type="button"
            className="ml-auto text-ink-3 hover:text-ink"
            aria-label={`Убрать: ${ROLE_TITLE[role]}`}
            onClick={onClear}
          >
            ✕
          </button>
        </div>
      ) : (
        <PersonPicker placeholder="Фамилия" onPick={onPick} />
      )}
    </div>
  )
}

function MultiRole({
  role,
  items,
  all,
  onPick,
  onChange
}: {
  role: ParticipantRole
  items: ParticipantInput[]
  all: ParticipantInput[]
  onPick: (person: Person) => void
  onChange: (next: ParticipantInput[]) => void
}): JSX.Element {
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= items.length) return
    const reordered = [...items]
    const moved = reordered[from]
    const other = reordered[to]
    if (!moved || !other) return
    reordered[from] = other
    reordered[to] = moved
    onChange([...all.filter((item) => item.role !== role), ...reordered])
  }

  return (
    <div className="flex flex-col gap-[6px]">
      <span className="text-[11px] text-ink-3">{ROLE_TITLE[role]}</span>
      <div className="flex flex-wrap gap-[6px]">
        {items.length === 0 && <span className="text-[13px] text-ink-3">не указаны</span>}
        {items.map((person, index) => (
          <span
            key={`${person.personId ?? person.name}-${index}`}
            className="flex h-chip items-center gap-2 border border-line-strong bg-paper px-2"
          >
            <span className="text-[12px] font-semibold">{person.name}</span>
            {person.position && <span className="text-[11px] text-ink-3">{person.position}</span>}
            {role === 'absent' && (
              <input
                className="w-[120px] border-b border-line bg-transparent text-[11px] outline-none"
                placeholder="причина"
                aria-label={`Причина отсутствия: ${person.name}`}
                value={person.note}
                onChange={(event) =>
                  onChange(
                    all.map((item) =>
                      item === person ? { ...item, note: event.target.value } : item
                    )
                  )
                }
              />
            )}
            <button
              type="button"
              className="text-[11px] text-ink-3 hover:text-ink"
              aria-label={`Переместить выше: ${person.name}`}
              onClick={() => move(index, index - 1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="text-[11px] text-ink-3 hover:text-ink"
              aria-label={`Переместить ниже: ${person.name}`}
              onClick={() => move(index, index + 1)}
            >
              ↓
            </button>
            <button
              type="button"
              className="text-[11px] text-ink-3 hover:text-ink"
              aria-label={`Убрать из состава: ${person.name}`}
              onClick={() => onChange(all.filter((item) => item !== person))}
            >
              ✕
            </button>
          </span>
        ))}
      </div>
      <PersonPicker
        placeholder={`Добавить в «${ROLE_TITLE[role].toLowerCase()}»`}
        exclude={all.map((item) => item.personId).filter((id): id is string => !!id)}
        onPick={onPick}
      />
    </div>
  )
}

function toInput(protocol: ProtocolFull): ProtocolInput {
  return {
    number: protocol.number,
    date: protocol.date,
    meetingTypeId: protocol.meetingTypeId,
    orgFullName: protocol.orgFullName,
    orgShortName: protocol.orgShortName,
    city: protocol.city,
    templateId: protocol.templateId,
    participants: protocol.participants.map((person: Participant) => ({
      personId: person.personId,
      role: person.role,
      name: person.name,
      position: person.position,
      note: person.note
    })),
    agenda: protocol.agenda.map((item): AgendaItemInput => ({
      id: item.id,
      title: item.title,
      speakers: item.speakers,
      listened: item.listened,
      spoke: item.spoke,
      spokePeople: item.spokePeople,
      decided: item.decided
    }))
  }
}
