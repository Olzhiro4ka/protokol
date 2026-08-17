import { useEffect, useState } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import type { UiScale } from '@shared/types'
import { Rail } from '../components/Rail'
import { Sidebar } from './Sidebar'
import { useAppStore } from '../stores/app'
import { useThemeStore } from './theme'
import { ErrorNote } from '../components/ui'
import { Toasts } from '../components/Toasts'
import { CommandPalette } from '../components/CommandPalette'
import { ShortcutsHelp } from '../components/ShortcutsHelp'
import { useShortcuts } from '../shortcuts'
import { notify, undoEntry } from '../stores/toasts'
import { api, onNavigate } from '../api'

/** Общая рамка приложения: поле подшивки, боковая колонка, рабочая область. */
export function Shell(): JSX.Element {
  const navigate = useNavigate()
  const failure = useAppStore((state) => state.failure)
  const needsSetup = useAppStore((state) => state.needsSetup)
  const setupSkipped = useAppStore((state) => state.setupSkipped)
  const setPreference = useThemeStore((state) => state.setPreference)
  const setUi = useThemeStore((state) => state.setUi)
  const [palette, setPalette] = useState(false)
  const [help, setHelp] = useState(false)

  // Сведения об организации, папке данных и счётчиках нужны на каждом экране.
  useEffect(() => {
    void useAppStore.getState().refresh()
  }, [])

  /*
   * Первый запуск: реквизиты не заполнены, показывать пустой экран «Сегодня»
   * незачем. Мастер открывается сам ровно один раз за сеанс – закрыв его,
   * человек больше об этом не спрашивается.
   */
  useEffect(() => {
    if (needsSetup && !setupSkipped) navigate('/setup', { replace: true })
  }, [needsSetup, setupSkipped, navigate])

  useEffect(() => {
    const unsubscribe = useAppStore.subscribe((state) => {
      if (state.theme) setPreference(state.theme)
      if (state.ui) setUi(state.ui)
    })
    return unsubscribe
  }, [setPreference, setUi])

  // Нажатие на системное уведомление о сроках: main просит открыть экран.
  useEffect(() => onNavigate((route) => navigate(route)), [navigate])

  // Клавиши берутся из общего реестра: экран объявляет только действия.
  useShortcuts({
    palette: () => setPalette(true),
    help: () => setHelp(true),
    search: () => navigate('/search'),
    newProtocol: () => navigate('/protocols/new'),
    undo: () => void undoLast(),
    zoomIn: () => void changeScale(1),
    zoomOut: () => void changeScale(-1),
    zoomReset: () => void changeScale(0)
  })

  return (
    <div className="flex h-full w-full overflow-hidden bg-bg text-ink">
      <Rail />
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        {failure && (
          <div className="p-page-pad">
            <ErrorNote error={failure.message} hint={failure.hint} />
          </div>
        )}
        <Outlet />
      </main>
      <Toasts />

      {palette && (
        <CommandPalette
          onClose={() => setPalette(false)}
          onHelp={() => {
            setPalette(false)
            setHelp(true)
          }}
        />
      )}
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </div>
  )
}

/** Шаги масштаба интерфейса, те же, что в настройках. */
const SCALES: UiScale[] = [90, 100, 110, 125]

/**
 * Крупнее, мельче и обычный масштаб. Значение сохраняется в настройках:
 * человек настраивает читаемость один раз, а не при каждом запуске.
 */
async function changeScale(direction: 1 | -1 | 0): Promise<void> {
  const settings = await api.settings.get().catch(() => null)
  if (!settings) return

  const current = settings.ui.scale
  const index = SCALES.indexOf(current)
  const next =
    direction === 0
      ? 100
      : (SCALES[Math.min(Math.max(index + direction, 0), SCALES.length - 1)] ?? current)

  if (next === current) {
    notify(`Масштаб интерфейса уже ${current} %.`)
    return
  }

  const ui = { ...settings.ui, scale: next }
  // Масштаб меняется сразу, не дожидаясь записи файла настроек.
  useThemeStore.getState().setUi(ui)
  await api.settings.save({ ...settings, ui })
  useAppStore.getState().set({ ui })
  notify(`Масштаб интерфейса: ${next} %.`)
}

/**
 * Отмена последнего обратимого действия с любого экрана. Данные меняются
 * мимо открытого экрана, поэтому после возврата поднимается счётчик
 * изменений: по нему экраны перечитывают себя.
 */
async function undoLast(): Promise<void> {
  const store = useAppStore.getState()
  const entry = await api.undo.last().catch(() => null)
  if (!entry) {
    notify('Отменять нечего.', 'В журнале нет обратимых действий.')
    return
  }
  await undoEntry(entry.id, () => {
    store.bumpData()
    void store.refresh()
  })
}
