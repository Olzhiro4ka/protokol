import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type {
  AppSettings,
  BackupFile,
  MeetingTemplate,
  MeetingType,
  ParticipantRole,
  Person,
  Phrase,
  PhraseKind,
  ReminderDays,
  ReminderSettings,
  ReminderStatus,
  Theme,
  UiDensity,
  UiScale
} from '@shared/types'
import { PHRASE_KIND_LABEL } from '@shared/types'
import { formatDate, formatStamp } from '@shared/dates'
import { DEFAULT_NUMBERING, applyTemplate } from '@shared/numbering'
import { TopBar } from '../../components/TopBar'
import { Button, ErrorNote, Field, Loading, Select, TextInput } from '../../components/ui'
import { useAction, useAsync } from '../../hooks/useAsync'
import { useAppStore } from '../../stores/app'
import { useThemeStore } from '../../app/theme'
import { api } from '../../api'

/**
 * Настройки: реквизиты организации, папка данных, нумерация, вид документа,
 * справочники видов совещаний и шаблонов, резервные копии и перенос данных.
 * Каждое действие здесь заканчивается видимым результатом, а не молчанием.
 */

const UI_SCALES: UiScale[] = [90, 100, 110, 125]

const DENSITIES: { value: UiDensity; label: string }[] = [
  { value: 'normal', label: 'обычная' },
  { value: 'compact', label: 'компактная' }
]

const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'как в системе' },
  { value: 'light', label: 'светлая' },
  { value: 'dark', label: 'тёмная' }
]

export function SettingsPage(): JSX.Element {
  const navigate = useNavigate()
  const refreshShell = useAppStore((state) => state.refresh)
  const setPreference = useThemeStore((state) => state.setPreference)
  // Вид интерфейса меняется сразу под рукой, а не после «Сохранить настройки».
  const setUi = useThemeStore((state) => state.setUi)

  const info = useAsync(() => api.info(), [])
  const bootstrap = useAsync(() => api.bootstrap(), [])
  const backups = useAsync<BackupFile[]>(() => api.backup.list(), [])
  const meetingTypes = useAsync<MeetingType[]>(() => api.dict.meetingTypes(), [])
  const templates = useAsync<MeetingTemplate[]>(() => api.dict.templates(), [])
  const people = useAsync<Person[]>(() => api.people.list(), [])
  const reminderStatus = useAsync<ReminderStatus>(() => api.reminders.status(), [])
  const phrases = useAsync<Phrase[]>(() => api.phrases.list(), [])
  const action = useAction()

  const [draft, setDraft] = useState<AppSettings | null>(null)
  const [saved, setSaved] = useState('')

  useEffect(() => {
    if (bootstrap.data && !draft) setDraft(bootstrap.data.settings)
  }, [bootstrap.data, draft])

  if (bootstrap.loading || !draft) return <Loading what="Загружаем настройки" />
  if (bootstrap.error) {
    return (
      <>
        <TopBar title="Настройки" />
        <div className="p-page-pad">
          <ErrorNote error={bootstrap.error.message} hint={bootstrap.error.hint} />
        </div>
      </>
    )
  }

  const dataDir = bootstrap.data?.dataDir

  const save = (): void => {
    action.run(
      () => api.settings.save(draft),
      () => {
        setSaved('Настройки сохранены.')
        setPreference(draft.theme)
        void refreshShell()
        bootstrap.reload()
      }
    )
  }

  const patch = (part: Partial<AppSettings>): void => {
    setDraft({ ...draft, ...part })
    setSaved('')
  }

  return (
    <>
      <TopBar
        title="Настройки"
        subtitle={info.data ? `версия ${info.data.version}` : ''}
        actions={
          <Button variant="primary" onClick={save} disabled={action.busy}>
            Сохранить настройки
          </Button>
        }
      />

      <div className="scroll-y min-h-0 flex-1">
        <div className="flex w-[760px] flex-col gap-6 p-page-pad">
          {action.error && <ErrorNote error={action.error.message} hint={action.error.hint} />}
          {saved && <p className="text-[13px] text-ink-2">{saved}</p>}

          <Block title="Реквизиты организации">
            <Field
              label="Полное наименование"
              hint="Печатается в шапке протокола прописными буквами."
            >
              <TextInput
                value={draft.organization.fullName}
                onChange={(event) =>
                  patch({
                    organization: { ...draft.organization, fullName: event.target.value }
                  })
                }
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Сокращённое наименование">
                <TextInput
                  value={draft.organization.shortName}
                  onChange={(event) =>
                    patch({
                      organization: { ...draft.organization, shortName: event.target.value }
                    })
                  }
                />
              </Field>
              <Field label="Место составления">
                <TextInput
                  value={draft.organization.city}
                  onChange={(event) =>
                    patch({ organization: { ...draft.organization, city: event.target.value } })
                  }
                />
              </Field>
            </div>
            <p className="text-[12px] leading-[17px] text-ink-3">
              Те же четыре шага, что при первом запуске:{' '}
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => navigate('/setup')}
              >
                пройти настройку заново
              </button>
              .
            </p>
          </Block>

          <Block title="Папка данных">
            <p className="selectable break-all font-mono text-[12px] text-ink-2">
              {dataDir?.dir ?? ''}
            </p>
            <p className="text-[12px] text-ink-3">
              {dataDir?.source === 'exe' &&
                'Папка рядом с программой – приложение переносится копированием.'}
              {dataDir?.source === 'userData' &&
                'Рядом с программой писать нельзя, поэтому данные лежат в папке пользователя.'}
              {dataDir?.source === 'settings' && 'Папка выбрана вручную в этих настройках.'}
              {dataDir?.source === 'env' && 'Папка задана переменной окружения PROTOKOL_DATA_DIR.'}
            </p>
            {(dataDir?.skipped.length ?? 0) > 0 && (
              <details className="text-[12px] text-ink-3">
                <summary>Почему не другая папка</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {dataDir?.skipped.map((item) => (
                    <li key={item.dir} className="break-all">
                      {item.dir} – {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div className="flex gap-2">
              <Button onClick={() => action.run(() => api.settings.openDataDir())}>
                Открыть папку
              </Button>
              <Button
                onClick={() =>
                  action.run(
                    async () => {
                      const moved = await api.settings.moveDataDir()
                      if (moved) setSaved(`Данные перенесены в ${moved.dir}.`)
                    },
                    () => {
                      bootstrap.reload()
                      void refreshShell()
                    }
                  )
                }
              >
                Перенести данные в другую папку
              </Button>
            </div>
          </Block>

          <Block title="Нумерация протоколов">
            <Field
              label="Шаблон номера"
              hint={`Доступны {номер}, {вид} и {год}. Сейчас получится: ${applyTemplate(
                draft.numbering || DEFAULT_NUMBERING,
                { number: 7, code: 'ГД', year: String(new Date().getFullYear()) }
              )}`}
            >
              <TextInput
                value={draft.numbering}
                placeholder={DEFAULT_NUMBERING}
                onChange={(event) => patch({ numbering: event.target.value })}
              />
            </Field>
          </Block>

          <Block title="Вид документа">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Шрифт">
                <TextInput
                  value={draft.document.font}
                  onChange={(event) =>
                    patch({ document: { ...draft.document, font: event.target.value } })
                  }
                />
              </Field>
              <Field label="Кегль, пунктов">
                <TextInput
                  type="number"
                  min={8}
                  max={24}
                  value={draft.document.size}
                  onChange={(event) =>
                    patch({
                      document: { ...draft.document, size: Number(event.target.value) || 14 }
                    })
                  }
                />
              </Field>
            </div>
            <div className="grid grid-cols-4 gap-3">
              {(['left', 'right', 'top', 'bottom'] as const).map((side) => (
                <Field
                  key={side}
                  label={
                    {
                      left: 'Поле слева, мм',
                      right: 'Справа, мм',
                      top: 'Сверху, мм',
                      bottom: 'Снизу, мм'
                    }[side]
                  }
                >
                  <TextInput
                    type="number"
                    min={0}
                    max={100}
                    value={draft.document.margins[side]}
                    onChange={(event) =>
                      patch({
                        document: {
                          ...draft.document,
                          margins: {
                            ...draft.document.margins,
                            [side]: Number(event.target.value) || 0
                          }
                        }
                      })
                    }
                  />
                </Field>
              ))}
            </div>
            <Field label="Папка выгрузки" hint="Пусто – папка exports внутри папки данных.">
              <TextInput
                value={draft.exportDir}
                onChange={(event) => patch({ exportDir: event.target.value })}
              />
            </Field>
          </Block>

          <Reminders
            value={draft.reminders}
            status={reminderStatus.data ?? null}
            action={action}
            onChange={(reminders) => patch({ reminders })}
          />

          <Block title="Вид интерфейса">
            <div className="flex flex-col gap-2">
              <span className="text-[12px] text-ink-3">Масштаб</span>
              <div className="flex gap-2">
                {UI_SCALES.map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    aria-pressed={draft.ui.scale === scale}
                    className={`h-control border px-4 text-[13px] ${
                      draft.ui.scale === scale
                        ? 'border-accent bg-accent-soft font-semibold'
                        : 'border-line-strong bg-paper'
                    }`}
                    onClick={() => {
                      const ui = { ...draft.ui, scale }
                      patch({ ui })
                      setUi(ui)
                    }}
                  >
                    {scale} %
                  </button>
                ))}
              </div>
              <p className="text-[12px] text-ink-3">
                То же самое делают Ctrl + = и Ctrl + −, Ctrl + 0 возвращает 100 %. Лист документа
                печатается в своём размере при любом масштабе интерфейса.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[12px] text-ink-3">Плотность</span>
              <div className="flex gap-2">
                {DENSITIES.map((density) => (
                  <button
                    key={density.value}
                    type="button"
                    aria-pressed={draft.ui.density === density.value}
                    className={`h-control border px-4 text-[13px] ${
                      draft.ui.density === density.value
                        ? 'border-accent bg-accent-soft font-semibold'
                        : 'border-line-strong bg-paper'
                    }`}
                    onClick={() => {
                      const ui = { ...draft.ui, density: density.value }
                      patch({ ui })
                      setUi(ui)
                    }}
                  >
                    {density.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex h-control items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={draft.ui.highContrast}
                onChange={(event) => {
                  const ui = { ...draft.ui, highContrast: event.target.checked }
                  patch({ ui })
                  setUi(ui)
                }}
              />
              Повышенная контрастность
            </label>
            <p className="text-[12px] leading-[17px] text-ink-3">
              Контрастность меняет цвета обеих тем: текст становится темнее, границы заметнее. Цвета
              меток и статусов при этом остаются различимыми.
            </p>
          </Block>

          <Block title="Тема оформления">
            <div className="flex gap-2">
              {THEMES.map((theme) => (
                <button
                  key={theme.value}
                  type="button"
                  aria-pressed={draft.theme === theme.value}
                  className={`h-control border px-4 text-[13px] ${
                    draft.theme === theme.value
                      ? 'border-accent bg-accent-soft font-semibold'
                      : 'border-line-strong bg-paper'
                  }`}
                  onClick={() => {
                    patch({ theme: theme.value })
                    setPreference(theme.value)
                  }}
                >
                  {theme.label}
                </button>
              ))}
            </div>
          </Block>

          <MeetingTypes
            types={meetingTypes}
            action={action}
            onDone={() => {
              meetingTypes.reload()
              void refreshShell()
            }}
          />

          <Phrases
            phrases={phrases}
            action={action}
            onDone={(message) => {
              setSaved(message)
              phrases.reload()
            }}
          />

          <Templates
            templates={templates}
            types={meetingTypes.data ?? []}
            people={people.data ?? []}
            action={action}
            onDone={() => templates.reload()}
          />

          <Block title="Резервные копии">
            <p className="text-[13px] leading-5 text-ink-2">
              Копия – обычный zip со всем содержимым папки данных. Его можно распаковать вручную,
              приложение для этого не нужно. Перед восстановлением делается копия текущего
              состояния, так что откатиться будет куда.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  action.run(
                    async () => {
                      const made = await api.backup.create()
                      setSaved(`Копия создана: ${made.name}.`)
                    },
                    () => backups.reload()
                  )
                }
              >
                Создать копию
              </Button>
              <Button
                onClick={() =>
                  action.run(
                    async () => {
                      const safety = await api.backup.restore()
                      setSaved(
                        safety
                          ? `Данные восстановлены. Прежнее состояние сохранено в ${safety}.`
                          : 'Восстановление отменено.'
                      )
                    },
                    () => {
                      backups.reload()
                      bootstrap.reload()
                      void refreshShell()
                    }
                  )
                }
              >
                Восстановить из копии
              </Button>
              <Button
                onClick={() =>
                  action.run(async () => {
                    const path = await api.backup.exportJson()
                    setSaved(path ? `Данные выгружены в ${path}.` : 'Выгрузка отменена.')
                  })
                }
              >
                Выгрузить данные в JSON
              </Button>
              <Button
                onClick={() =>
                  action.run(
                    async () => {
                      const result = await api.backup.importJson()
                      setSaved(
                        result
                          ? `Загружено таблиц ${result.tables}, записей ${result.rows}.`
                          : 'Загрузка отменена.'
                      )
                    },
                    () => {
                      bootstrap.reload()
                      void refreshShell()
                    }
                  )
                }
              >
                Загрузить данные из JSON
              </Button>
            </div>
            {backups.data && backups.data.length > 0 && (
              <div className="border border-line bg-surface">
                {backups.data.map((file) => (
                  <div
                    key={file.path}
                    className="flex items-center gap-3 border-b border-line px-3 py-2 text-[12px] last:border-b-0"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono">{file.name}</span>
                    <span className="font-mono text-ink-3">
                      {formatStamp(file.createdAt)} · {Math.round(file.size / 1024)} КБ
                    </span>
                    <button
                      type="button"
                      className="text-accent hover:underline"
                      onClick={() => void api.exportDocs.reveal(file.path)}
                    >
                      показать в папке
                    </button>
                  </div>
                ))}
              </div>
            )}
            {backups.data && backups.data.length === 0 && (
              <p className="text-[12px] text-ink-3">Копий пока нет.</p>
            )}
          </Block>

          <Block title="Удаление данных">
            <p className="text-[13px] leading-5 text-ink-2">
              Пригодится, чтобы начать работу с чистого листа после знакомства с демонстрационными
              данными. Перед удалением приложение само делает резервную копию и показывает путь к
              ней. Реквизиты организации и настройки остаются в любом случае.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                onClick={() =>
                  action.run(
                    async () => {
                      const result = await api.backup.wipe('protocols')
                      setSaved(
                        result
                          ? `Удалено протоколов ${result.removed.protocols} и поручений ${result.removed.tasks}. Копия перед удалением: ${result.backupPath}`
                          : 'Удаление отменено.'
                      )
                    },
                    () => {
                      backups.reload()
                      bootstrap.reload()
                      void refreshShell()
                    }
                  )
                }
              >
                Удалить протоколы и поручения
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  action.run(
                    async () => {
                      const result = await api.backup.wipe('all')
                      setSaved(
                        result
                          ? `Удалено: протоколов ${result.removed.protocols}, поручений ${result.removed.tasks}, людей ${result.removed.people}, меток ${result.removed.tags}. Копия перед удалением: ${result.backupPath}`
                          : 'Удаление отменено.'
                      )
                    },
                    () => {
                      backups.reload()
                      bootstrap.reload()
                      meetingTypes.reload()
                      templates.reload()
                      people.reload()
                      void refreshShell()
                    }
                  )
                }
              >
                Удалить все данные
              </Button>
            </div>
            <p className="text-[12px] text-ink-3">
              «Удалить протоколы и поручения» оставляет справочник людей, метки, виды совещаний и
              шаблоны. «Удалить все данные» убирает и их.
            </p>
          </Block>

          <Block title="О программе">
            <p className="text-[13px] leading-5 text-ink-2">
              «Протокол», версия {info.data?.version ?? '–'}. Electron {info.data?.electron ?? '–'}.
              Работает без интернета: сетевых запросов нет ни одного, данные никуда не отправляются.
            </p>
          </Block>
        </div>
      </div>
    </>
  )
}

/* ── Виды совещаний ──────────────────────────────────────────────────────── */

function MeetingTypes({
  types,
  action,
  onDone
}: {
  types: ReturnType<typeof useAsync<MeetingType[]>>
  action: ReturnType<typeof useAction>
  onDone: () => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<MeetingType | null>(null)
  const [name, setName] = useState('')
  const [genitive, setGenitive] = useState('')
  const [code, setCode] = useState('')

  const start = (type: MeetingType | null): void => {
    setOpen(true)
    setEditing(type)
    setName(type?.name ?? '')
    setGenitive(type?.genitive ?? '')
    setCode(type?.code ?? '')
  }

  const list = types.data ?? []

  return (
    <Block title="Виды совещаний">
      <p className="text-[12px] text-ink-3">
        Родительный падеж печатается в листе протокола, буквенный код входит в номер.
      </p>
      <div className="border border-line bg-surface">
        {list.length === 0 && (
          <p className="px-3 py-2 text-[13px] text-ink-3">Виды совещаний ещё не заведены.</p>
        )}
        {list.map((type) => (
          <div
            key={type.id}
            className="flex items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0"
          >
            <span className="w-[260px] flex-none truncate">{type.name}</span>
            <span className="min-w-0 flex-1 truncate text-[12px] text-ink-3">{type.genitive}</span>
            <span className="w-[60px] flex-none font-mono text-[12px]">{type.code}</span>
            <Button variant="quiet" onClick={() => start(type)}>
              Править
            </Button>
            <Button
              variant="quiet"
              onClick={() => action.run(() => api.dict.removeMeetingType(type.id), onDone)}
            >
              Удалить
            </Button>
          </div>
        ))}
      </div>

      {open ? (
        <div className="flex flex-col gap-3 border border-line-strong bg-surface p-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Название">
              <TextInput value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Родительный падеж">
              <TextInput value={genitive} onChange={(event) => setGenitive(event.target.value)} />
            </Field>
            <Field label="Код">
              <TextInput value={code} onChange={(event) => setCode(event.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button
              variant="primary"
              disabled={!name.trim() || !genitive.trim()}
              onClick={() =>
                action.run(
                  () =>
                    api.dict.saveMeetingType({
                      id: editing?.id ?? null,
                      name,
                      genitive,
                      code,
                      sortOrder: editing?.sortOrder ?? list.length
                    }),
                  () => {
                    setOpen(false)
                    onDone()
                  }
                )
              }
            >
              Сохранить вид
            </Button>
            <Button onClick={() => setOpen(false)}>Отмена</Button>
          </div>
        </div>
      ) : (
        <Button className="self-start" onClick={() => start(null)}>
          Новый вид совещания
        </Button>
      )}
    </Block>
  )
}

/* ── Типовые формулировки ────────────────────────────────────────────────── */

/**
 * Формулировки для подсказок в СЛУШАЛИ, РЕШИЛИ и в тексте поручения.
 * Список видно целиком: подсказка, которую нельзя посмотреть и поправить,
 * ведёт себя как чужое решение за пользователя.
 */
function Phrases({
  phrases,
  action,
  onDone
}: {
  phrases: ReturnType<typeof useAsync<Phrase[]>>
  action: ReturnType<typeof useAction>
  onDone: (message: string) => void
}): JSX.Element {
  const [kind, setKind] = useState<PhraseKind>('decided')
  const [editing, setEditing] = useState<Phrase | null>(null)
  const [text, setText] = useState('')

  const list = (phrases.data ?? []).filter((phrase) => phrase.kind === kind)

  const start = (phrase: Phrase | null): void => {
    setEditing(phrase)
    setText(phrase?.text ?? '')
  }

  return (
    <Block title="Типовые формулировки">
      <p className="text-[12px] leading-[17px] text-ink-3">
        Подсказка появляется с начала абзаца после трёх набранных символов. Это выборка по началу
        строки из этого списка, а не подстановка сама по себе: пока формулировку не выбрали, в
        тексте её нет. Формулировки, которые встречаются в базе чаще трёх раз, добавляются сюда сами
        при сохранении протокола.
      </p>

      <div className="flex gap-2">
        {(Object.keys(PHRASE_KIND_LABEL) as PhraseKind[]).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            className={`h-control border px-4 text-[13px] ${
              kind === value
                ? 'border-accent bg-accent-soft font-semibold'
                : 'border-line-strong bg-paper'
            }`}
            onClick={() => {
              setKind(value)
              start(null)
            }}
          >
            {PHRASE_KIND_LABEL[value]}
          </button>
        ))}
      </div>

      <div className="border border-line bg-surface">
        {list.length === 0 && (
          <p className="px-3 py-2 text-[13px] text-ink-3">
            Для этого поля формулировок нет. Наберите свою или верните исходный набор.
          </p>
        )}
        {list.map((phrase) => (
          <div
            key={phrase.id}
            className="flex items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0"
          >
            <span className="min-w-0 flex-1 truncate">{phrase.text}</span>
            {phrase.uses > 0 && (
              <span className="flex-none font-mono text-[12px] text-ink-3">
                встречается {phrase.uses}
              </span>
            )}
            <Button variant="quiet" onClick={() => start(phrase)}>
              Править
            </Button>
            <Button
              variant="quiet"
              onClick={() =>
                action.run(
                  () => api.phrases.remove(phrase.id),
                  () => onDone('Формулировка удалена.')
                )
              }
            >
              Удалить
            </Button>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <Field label={`Формулировка для «${PHRASE_KIND_LABEL[kind]}»`}>
          <TextInput
            value={text}
            placeholder="Принять к сведению информацию "
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!text.trim()}
            onClick={() =>
              action.run(
                () => api.phrases.save({ id: editing?.id ?? null, text, kind }),
                () => {
                  start(null)
                  onDone(editing ? 'Формулировка изменена.' : 'Формулировка добавлена.')
                }
              )
            }
          >
            {editing ? 'Сохранить формулировку' : 'Добавить формулировку'}
          </Button>
          {editing && <Button onClick={() => start(null)}>Отмена</Button>}
          <Button
            className="ml-auto"
            onClick={() =>
              action.run(
                () => api.phrases.reset(),
                (count) => {
                  start(null)
                  onDone(`Набор формулировок возвращён к исходному: ${count}.`)
                }
              )
            }
          >
            Сбросить к исходному набору
          </Button>
        </div>
      </div>
    </Block>
  )
}

/* ── Шаблоны совещаний ───────────────────────────────────────────────────── */

function Templates({
  templates,
  types,
  people,
  action,
  onDone
}: {
  templates: ReturnType<typeof useAsync<MeetingTemplate[]>>
  types: MeetingType[]
  people: Person[]
  action: ReturnType<typeof useAction>
  onDone: () => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [id, setId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [meetingTypeId, setMeetingTypeId] = useState('')
  const [agenda, setAgenda] = useState('')
  const [members, setMembers] = useState<{ personId: string; role: ParticipantRole }[]>([])

  const list = templates.data ?? []

  const start = (template: MeetingTemplate | null): void => {
    setOpen(true)
    setId(template?.id ?? null)
    setName(template?.name ?? '')
    setMeetingTypeId(template?.meetingTypeId ?? '')
    setAgenda((template?.agenda ?? []).join('\n'))
    setMembers(
      (template?.participants ?? []).map((person) => ({
        personId: person.personId,
        role: person.role
      }))
    )
  }

  return (
    <Block title="Шаблоны совещаний">
      <p className="text-[12px] text-ink-3">
        Шаблон подставляет в новый протокол постоянный состав участников и типовую повестку.
      </p>
      <div className="border border-line bg-surface">
        {list.length === 0 && (
          <p className="px-3 py-2 text-[13px] text-ink-3">Шаблонов пока нет.</p>
        )}
        {list.map((template) => (
          <div
            key={template.id}
            className="flex items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0"
          >
            <span className="w-[260px] flex-none truncate">{template.name}</span>
            <span className="min-w-0 flex-1 text-[12px] text-ink-3">
              вопросов {template.agenda.length}, участников {template.participants.length}
            </span>
            <Button variant="quiet" onClick={() => start(template)}>
              Править
            </Button>
            <Button
              variant="quiet"
              onClick={() => action.run(() => api.dict.removeTemplate(template.id), onDone)}
            >
              Удалить
            </Button>
          </div>
        ))}
      </div>

      {open ? (
        <div className="flex flex-col gap-3 border border-line-strong bg-surface p-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Название шаблона">
              <TextInput value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Вид совещания">
              <select
                className="h-control w-full border border-line-strong bg-paper px-[10px] text-[13px]"
                value={meetingTypeId}
                onChange={(event) => setMeetingTypeId(event.target.value)}
              >
                <option value="">не задан</option>
                {types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Повестка" hint="По одному вопросу в строке.">
            <textarea
              className="w-full resize-y border border-line-strong bg-paper px-[10px] py-2 text-[13px] leading-6"
              rows={4}
              value={agenda}
              onChange={(event) => setAgenda(event.target.value)}
            />
          </Field>
          <Field label="Постоянный состав">
            <div className="flex flex-col gap-2">
              {members.map((member, index) => (
                <div key={`${member.personId}-${index}`} className="flex items-center gap-2">
                  <select
                    className="h-control flex-1 border border-line-strong bg-paper px-[10px] text-[13px]"
                    value={member.personId}
                    aria-label="Участник шаблона"
                    onChange={(event) =>
                      setMembers(
                        members.map((item, position) =>
                          position === index ? { ...item, personId: event.target.value } : item
                        )
                      )
                    }
                  >
                    {people.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.lastName} {person.firstName.charAt(0)}.
                      </option>
                    ))}
                  </select>
                  <select
                    className="h-control w-[180px] border border-line-strong bg-paper px-[10px] text-[13px]"
                    value={member.role}
                    aria-label="Роль участника шаблона"
                    onChange={(event) =>
                      setMembers(
                        members.map((item, position) =>
                          position === index
                            ? { ...item, role: event.target.value as ParticipantRole }
                            : item
                        )
                      )
                    }
                  >
                    <option value="chair">председательствующий</option>
                    <option value="secretary">секретарь</option>
                    <option value="present">присутствовал</option>
                    <option value="invited">приглашён</option>
                  </select>
                  <Button
                    variant="quiet"
                    onClick={() => setMembers(members.filter((_, position) => position !== index))}
                  >
                    Убрать
                  </Button>
                </div>
              ))}
              <Button
                className="self-start"
                disabled={people.length === 0}
                onClick={() =>
                  setMembers([
                    ...members,
                    { personId: people[0]?.id ?? '', role: 'present' as ParticipantRole }
                  ])
                }
              >
                Добавить участника
              </Button>
              {people.length === 0 && (
                <span className="text-[12px] text-ink-3">
                  Справочник людей пуст – сначала заведите участников.
                </span>
              )}
            </div>
          </Field>
          <div className="flex gap-2">
            <Button
              variant="primary"
              disabled={!name.trim()}
              onClick={() =>
                action.run(
                  () =>
                    api.dict.saveTemplate({
                      id,
                      name,
                      meetingTypeId: meetingTypeId || null,
                      agenda: agenda
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean),
                      participants: members.filter((member) => member.personId)
                    }),
                  () => {
                    setOpen(false)
                    onDone()
                  }
                )
              }
            >
              Сохранить шаблон
            </Button>
            <Button onClick={() => setOpen(false)}>Отмена</Button>
          </div>
        </div>
      ) : (
        <Button className="self-start" onClick={() => start(null)}>
          Новый шаблон
        </Button>
      )}
    </Block>
  )
}

const REMINDER_DAYS: ReminderDays[] = [1, 3, 7]

/**
 * Напоминания о сроках. Всё местное: системное уведомление и полоса на экране
 * «Сегодня». Разрешение на уведомления даёт система, поэтому здесь про это
 * сказано прямо, а не оставлено в тишине.
 */
function Reminders({
  value,
  status,
  action,
  onChange
}: {
  value: ReminderSettings
  status: ReminderStatus | null
  action: ReturnType<typeof useAction>
  onChange: (value: ReminderSettings) => void
}): JSX.Element {
  return (
    <Block title="Напоминания">
      <label className="flex h-control items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(event) => onChange({ ...value, enabled: event.target.checked })}
        />
        Напоминать о сроках поручений
      </label>

      <div className="grid grid-cols-3 gap-3">
        <Field label="Предупреждать заранее">
          <Select<string>
            value={String(value.daysAhead)}
            disabled={!value.enabled}
            onChange={(days) => onChange({ ...value, daysAhead: Number(days) as ReminderDays })}
            options={REMINDER_DAYS.map((days) => ({
              value: String(days),
              label: days === 1 ? 'за день' : `за ${days} дня`
            }))}
          />
        </Field>
        <Field label="Время показа" hint="Раньше этого времени напоминание не появится.">
          <TextInput
            type="time"
            value={value.time}
            disabled={!value.enabled}
            onChange={(event) => onChange({ ...value, time: event.target.value || '09:30' })}
          />
        </Field>
        <Field label="Повторы">
          <label className="flex h-control items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={value.onceADay}
              disabled={!value.enabled}
              onChange={(event) => onChange({ ...value, onceADay: event.target.checked })}
            />
            не повторять в тот же день
          </label>
        </Field>
      </div>

      <p className="text-[12px] leading-[17px] text-ink-3">
        Просроченные поручения и те, у которых подходит срок, всё равно видны полосой на экране
        «Сегодня» – она не зависит от системных уведомлений.
        {status?.lastShownDate && ` Последнее напоминание: ${formatDate(status.lastShownDate)}.`}
      </p>

      {status && !status.supported && (
        <p className="text-[12px] leading-[17px] text-ink-2">
          Эта система не показывает уведомления от программ. Напоминания останутся только полосой на
          экране «Сегодня».
        </p>
      )}

      {status?.supported && status.systemSettingsAvailable && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[12px] leading-[17px] text-ink-3">
            Разрешение на уведомления выдаёт система. Если их не видно, проверьте разрешение для
            приложения «Протокол».
          </p>
          <Button onClick={() => action.run(() => api.reminders.openSystemSettings())}>
            Открыть настройки системы
          </Button>
        </div>
      )}
    </Block>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[11px] uppercase tracking-[0.1em] text-ink-3">{title}</h2>
      {children}
    </section>
  )
}
