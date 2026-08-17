import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AppSettings, DataDirInfo } from '@shared/types'
import { Button, ErrorNote, Field, Loading, TextInput } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { useAppStore } from '../../stores/app'
import { notify, notifyFailure } from '../../stores/toasts'
import { api } from '../../api'

/**
 * Первый запуск. Четыре шага, каждый можно пропустить: приложение работает и
 * без настройки, мастер только избавляет от блуждания по экранам.
 *
 * Ничего не делается молча: реквизиты сохраняются кнопкой, демонстрационные
 * данные грузятся кнопкой, папка данных показывается с причиной, по которой
 * выбрана именно она.
 */

const STEPS = ['Приветствие', 'Реквизиты', 'Папка данных', 'Начало работы'] as const

export function SetupWizard(): JSX.Element {
  const navigate = useNavigate()
  const refreshShell = useAppStore((state) => state.refresh)
  const skipSetup = useAppStore((state) => state.skipSetup)

  const [step, setStep] = useState(0)
  const settings = useAsync<AppSettings>(() => api.settings.get(), [])
  const bootstrap = useAsync(() => api.bootstrap(), [])

  const finish = (): void => {
    skipSetup()
    void refreshShell()
    navigate('/today')
  }

  // Esc – выйти из мастера. Настройку всегда можно пройти заново.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      finish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (settings.loading || bootstrap.loading) return <Loading what="Готовим настройку" />

  return (
    <div className="scroll-y flex h-full w-full flex-col items-center bg-bg">
      <div className="flex w-[720px] max-w-full flex-col gap-5 px-page-pad py-8">
        <header className="flex flex-col gap-2">
          <h1 className="text-[22px] font-semibold tracking-[0.02em]">Протокол</h1>
          <ol className="flex flex-wrap gap-3">
            {STEPS.map((title, index) => (
              <li
                key={title}
                className={`text-[12px] ${index === step ? 'font-semibold text-ink' : 'text-ink-3'}`}
                aria-current={index === step ? 'step' : undefined}
              >
                {index + 1}. {title}
              </li>
            ))}
          </ol>
        </header>

        {step === 0 && <Welcome onNext={() => setStep(1)} onSkip={finish} />}
        {step === 1 && (
          <Requisites
            settings={settings.data}
            onSaved={() => {
              void refreshShell()
              settings.reload()
              setStep(2)
            }}
            onSkip={() => setStep(2)}
          />
        )}
        {step === 2 && (
          <DataDirStep
            info={bootstrap.data?.dataDir ?? null}
            onChanged={() => {
              bootstrap.reload()
              void refreshShell()
            }}
            onNext={() => setStep(3)}
          />
        )}
        {step === 3 && <Start onDone={finish} />}

        <footer className="flex items-center gap-3 border-t border-line pt-3">
          {step > 0 && <Button onClick={() => setStep(step - 1)}>Назад</Button>}
          <button
            type="button"
            className="ml-auto text-[13px] text-accent hover:underline"
            onClick={finish}
          >
            Пропустить настройку
          </button>
        </footer>
      </div>
    </div>
  )
}

/* ── Шаг 1: что это ──────────────────────────────────────────────────────── */

function Welcome({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }): JSX.Element {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[17px] font-semibold">Здравствуйте</h2>
      <p className="text-[14px] leading-6 text-ink-2">
        «Протокол» составляет протоколы совещаний по ГОСТ Р 7.0.97-2016, ведёт их историю и следит
        за сроками поручений. Приложение работает полностью на вашем компьютере: оно не делает ни
        одного сетевого запроса, ничего никуда не отправляет и не обновляется само. Все документы,
        справочники и настройки лежат в папке данных, которой вы распоряжаетесь сами; готовый
        протокол выгружается в Word или PDF, а отправляете его вы.
      </p>
      <div className="flex gap-2">
        {/* Фокус приходит на первую кнопку сразу: мастер открывается сам,
            и человек должен иметь возможность пройти его с клавиатуры. */}
        <Button variant="primary" autoFocus onClick={onNext}>
          Дальше
        </Button>
        <Button onClick={onSkip}>Пропустить</Button>
      </div>
    </section>
  )
}

/* ── Шаг 2: реквизиты ────────────────────────────────────────────────────── */

function Requisites({
  settings,
  onSaved,
  onSkip
}: {
  settings: AppSettings | null
  onSaved: () => void
  onSkip: () => void
}): JSX.Element {
  const [fullName, setFullName] = useState(settings?.organization.fullName ?? '')
  const [shortName, setShortName] = useState(settings?.organization.shortName ?? '')
  const [city, setCity] = useState(settings?.organization.city ?? '')
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    if (!settings) return
    setBusy(true)
    try {
      await api.settings.save({
        ...settings,
        organization: { fullName: fullName.trim(), shortName: shortName.trim(), city: city.trim() }
      })
      notify('Реквизиты сохранены.')
      onSaved()
    } catch (error) {
      notifyFailure(error, 'Реквизиты остались незаполненными.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[17px] font-semibold">Реквизиты организации</h2>
      <p className="text-[13px] leading-5 text-ink-2">
        Они попадают в шапку каждого протокола. Поменять их можно в любой момент в настройках, уже
        составленные протоколы при этом не изменятся – в них хранится снимок.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Полное наименование" className="col-span-2">
          <TextInput
            autoFocus
            value={fullName}
            placeholder="Акционерное общество «Ресурс»"
            onChange={(event) => setFullName(event.target.value)}
          />
        </Field>
        <Field label="Сокращённое наименование">
          <TextInput
            value={shortName}
            placeholder="АО «Ресурс»"
            onChange={(event) => setShortName(event.target.value)}
          />
        </Field>
        <Field label="Место составления">
          <TextInput
            value={city}
            placeholder="Москва"
            onChange={(event) => setCity(event.target.value)}
          />
        </Field>
      </div>

      {/* Образец шапки: видно сразу, как это ляжет на лист. */}
      <div className="flex flex-col items-center gap-1 border border-line-strong bg-paper px-4 py-5 font-doc leading-doc text-ink">
        <span className="text-center text-[15px] font-bold uppercase tracking-[0.04em]">
          {fullName.trim() || 'Наименование организации'}
        </span>
        {shortName.trim() && (
          <span className="text-[15px] font-bold tracking-[0.04em]">({shortName.trim()})</span>
        )}
        <span className="mt-3 text-[17px] font-bold tracking-[0.2em]">ПРОТОКОЛ</span>
        <span className="mt-2 w-full text-center text-[15px]">{city.trim() || 'Город'}</span>
      </div>

      <div className="flex gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          Сохранить и дальше
        </Button>
        <Button onClick={onSkip}>Пропустить</Button>
      </div>
    </section>
  )
}

/* ── Шаг 3: папка данных ─────────────────────────────────────────────────── */

const SOURCE_REASON: Record<DataDirInfo['source'], string> = {
  env: 'папка задана переменной окружения PROTOKOL_DATA_DIR',
  settings: 'папку выбрали вы',
  exe: 'папка рядом с программой – её можно перенести вместе с приложением',
  userData: 'рядом с программой писать нельзя, поэтому данные в папке пользователя'
}

function DataDirStep({
  info,
  onChanged,
  onNext
}: {
  info: DataDirInfo | null
  onChanged: () => void
  onNext: () => void
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; hint: string } | null>(null)

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[17px] font-semibold">Папка данных</h2>
      <p className="text-[13px] leading-5 text-ink-2">
        Здесь лежит всё: база протоколов, вложения, выгруженные документы и резервные копии.
        Скопируйте эту папку – и перенесёте работу на другой компьютер.
      </p>

      <div className="flex flex-col gap-1 border border-line-strong bg-paper px-3 py-2">
        <span className="font-mono text-[12px] leading-[18px]">
          {info?.dir ?? 'путь пока не определён'}
        </span>
        <span className="text-[12px] text-ink-3">
          {info ? SOURCE_REASON[info.source] : 'причина будет видна после запуска'}
        </span>
        {(info?.skipped ?? []).map((item) => (
          <span key={item.dir} className="text-[11px] text-ink-3">
            не подошла {item.dir}: {item.reason}
          </span>
        ))}
      </div>

      {failure && <ErrorNote error={failure.message} hint={failure.hint} />}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void api.settings.openDataDir()}>Открыть папку</Button>
        <Button
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setFailure(null)
            void api.settings
              .moveDataDir()
              .then((moved) => {
                if (moved) {
                  notify(`Данные перенесены в ${moved.dir}.`)
                  onChanged()
                }
              })
              .catch((error: unknown) => {
                setFailure({
                  message: error instanceof Error ? error.message : String(error),
                  hint: 'Данные остались на прежнем месте.'
                })
              })
              .finally(() => setBusy(false))
          }}
        >
          Выбрать другую
        </Button>
        <Button variant="primary" onClick={onNext}>
          Дальше
        </Button>
      </div>
    </section>
  )
}

/* ── Шаг 4: с чего начать ────────────────────────────────────────────────── */

function Start({ onDone }: { onDone: () => void }): JSX.Element {
  const navigate = useNavigate()
  const skipSetup = useAppStore((state) => state.skipSetup)
  const refreshShell = useAppStore((state) => state.refresh)
  const bumpData = useAppStore((state) => state.bumpData)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; hint: string } | null>(null)

  const loadDemo = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      const result = await api.demo.load()
      bumpData()
      await refreshShell()
      notify(
        `Демонстрационные данные загружены: ${result.protocols} протоколов, ${result.tasks} поручений.`,
        'Удалить их можно в настройках, разделом «Удаление данных».'
      )
      onDone()
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : String(error),
        hint: 'Демонстрацию можно загрузить только в пустую базу.'
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[17px] font-semibold">С чего начать</h2>
      <p className="text-[13px] leading-5 text-ink-2">
        Демонстрационные данные – одиннадцать протоколов, поручения, люди и метки. На них удобно
        посмотреть, как всё устроено. Загрузить их можно только в пустую базу.
      </p>

      {failure && <ErrorNote error={failure.message} hint={failure.hint} />}

      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={() => {
            skipSetup()
            navigate('/protocols/new')
          }}
        >
          Создать первый протокол
        </Button>
        <Button disabled={busy} onClick={() => void loadDemo()}>
          Загрузить демонстрационные данные
        </Button>
        <Button onClick={onDone}>Начать с пустого</Button>
      </div>
    </section>
  )
}
