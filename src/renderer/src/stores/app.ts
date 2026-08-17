import { create } from 'zustand'
import type { DocumentFormat, MeetingType, Tag, Theme, UiSettings } from '@shared/types'
import { ApiError, api } from '../api'

/**
 * Пока настройки не загрузились, предпросмотр листа рисуется по ГОСТ:
 * Times New Roman 14 пт и поля 20-10-20-20 мм.
 */
export const DEFAULT_DOCUMENT_FORMAT: DocumentFormat = {
  font: 'Times New Roman',
  size: 14,
  margins: { left: 20, right: 10, top: 20, bottom: 20 }
}

/**
 * Сведения, которые нужны оболочке приложения на каждом экране: подпись
 * организации в боковой колонке, путь к папке данных, счётчики меню и
 * справочники, которые открыты почти везде.
 */
export interface NavCounts {
  protocols: number
  tasks: number
  people: number
  labels: number
}

interface AppState {
  orgShort: string | null
  city: string | null
  dataDir: string | null
  counts: NavCounts | null
  theme: Theme | null
  /** Масштаб, плотность и контрастность интерфейса. */
  ui: UiSettings | null
  /** Поля и кегль выгрузки: по ним же рисуется лист на экране. */
  document: DocumentFormat
  needsSetup: boolean
  meetingTypes: MeetingType[]
  tags: Tag[]
  failure: { message: string; hint: string } | null
  /**
   * Счётчик изменений данных «со стороны»: возврат отменённого действия
   * трогает базу мимо того экрана, который сейчас открыт. Экраны держат его
   * в зависимостях загрузки и перечитывают данные, когда он меняется.
   */
  dataVersion: number
  bumpData: () => void
  /**
   * Мастер первого запуска на этот сеанс закрыт. Реквизиты могли остаться
   * незаполненными – это выбор человека, и переспрашивать при каждом переходе
   * между экранами нельзя.
   */
  setupSkipped: boolean
  skipSetup: () => void
  set: (patch: Partial<Omit<AppState, 'set' | 'refresh'>>) => void
  refresh: () => Promise<void>
}

export const useAppStore = create<AppState>((set) => ({
  orgShort: null,
  city: null,
  dataDir: null,
  counts: null,
  theme: null,
  ui: null,
  document: DEFAULT_DOCUMENT_FORMAT,
  needsSetup: false,
  meetingTypes: [],
  tags: [],
  failure: null,
  dataVersion: 0,
  bumpData: () => set((state) => ({ dataVersion: state.dataVersion + 1 })),
  setupSkipped: false,
  skipSetup: () => set({ setupSkipped: true }),
  set: (patch) => set(patch),
  refresh: async () => {
    try {
      const bootstrap = await api.bootstrap()
      set({
        orgShort: bootstrap.settings.organization.shortName || null,
        city: bootstrap.settings.organization.city || null,
        dataDir: bootstrap.dataDir.dir,
        counts: bootstrap.counts,
        theme: bootstrap.settings.theme,
        ui: bootstrap.settings.ui,
        document: bootstrap.settings.document,
        needsSetup: bootstrap.needsSetup,
        meetingTypes: bootstrap.meetingTypes,
        tags: bootstrap.tags,
        failure: null
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const hint = error instanceof ApiError ? error.hint : ''
      set({ failure: { message, hint } })
    }
  }
}))
