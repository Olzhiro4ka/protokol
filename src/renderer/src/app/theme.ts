import { useEffect } from 'react'
import { create } from 'zustand'
import type { Theme, UiSettings } from '@shared/types'

/** Пока настройки не загрузились, интерфейс живёт в обычном виде. */
export const DEFAULT_UI: UiSettings = { scale: 100, density: 'normal', highContrast: false }

interface ThemeState {
  /** Что выбрал пользователь: светлая, тёмная или как в системе. */
  preference: Theme
  setPreference: (theme: Theme) => void
  /** Масштаб, плотность и контрастность. */
  ui: UiSettings
  setUi: (ui: UiSettings) => void
}

export const useThemeStore = create<ThemeState>((set) => ({
  preference: 'system',
  setPreference: (preference) => set({ preference }),
  ui: DEFAULT_UI,
  setUi: (ui) => set({ ui })
}))

function resolve(preference: Theme, systemDark: boolean): 'light' | 'dark' {
  if (preference === 'system') return systemDark ? 'dark' : 'light'
  return preference
}

/**
 * Держит атрибут data-theme в актуальном состоянии. Больше при смене темы
 * не меняется ничего: вся разница – в наборе переменных из tokens.css.
 *
 * Значение force задаёт тему жёстко и отключает слежение за системой: так
 * работает окно печати, где документ всегда на белой бумаге.
 */
export function useApplyTheme(force: 'light' | 'dark' | null = null): void {
  const preference = useThemeStore((state) => state.preference)

  useEffect(() => {
    if (force) {
      document.documentElement.setAttribute('data-theme', force)
      return
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      document.documentElement.setAttribute('data-theme', resolve(preference, media.matches))
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [preference, force])
}

/**
 * Держит масштаб, плотность и контрастность на корневом элементе. Компоненты
 * об этом не знают: меняются только значения токенов.
 *
 * Окно печати вызывает это с plain = true – документ печатается в своём
 * размере и своими цветами при любом виде интерфейса.
 */
export function useApplyUi(plain = false): void {
  const ui = useThemeStore((state) => state.ui)

  useEffect(() => {
    const root = document.documentElement
    const value = plain ? DEFAULT_UI : ui
    root.style.setProperty('--ui-scale', String(value.scale / 100))
    root.setAttribute('data-density', value.density)
    root.setAttribute('data-contrast', value.highContrast ? 'high' : 'normal')
  }, [ui, plain])
}
