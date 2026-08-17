import { useEffect, useRef } from 'react'

/**
 * Единственный список горячих клавиш приложения. Экраны берут клавиши только
 * отсюда: пока список был размазан по экранам, о клавишах нельзя было узнать
 * ниоткуда, а README расходился с тем, что работает на самом деле.
 *
 * Здесь же берёт команды палитра, и здесь же – справка по «?».
 */

export type ShortcutScope = 'global' | 'editor' | 'protocol' | 'protocols' | 'picker'

export const SCOPE_TITLE: Record<ShortcutScope, string> = {
  global: 'Везде',
  editor: 'Редактор протокола',
  protocol: 'Просмотр протокола',
  protocols: 'Таблица протоколов',
  picker: 'Подстановка человека'
}

export interface ShortcutDefinition {
  id: ShortcutId
  /** Сочетание в каноническом виде: mod – это Ctrl, а на macOS Cmd. */
  keys: string
  scope: ShortcutScope
  title: string
  /**
   * Работает и когда курсор стоит в поле ввода. По умолчанию сочетания с mod
   * работают, одиночные клавиши – нет: иначе «?» нельзя было бы набрать.
   */
  inFields?: boolean
  /**
   * Клавиша обрабатывается самим элементом, а не общим слушателем окна.
   * В справке она видна, через useShortcuts не вешается.
   */
  local?: boolean
}

export type ShortcutId =
  | 'palette'
  | 'search'
  | 'undo'
  | 'help'
  | 'newProtocol'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'save'
  | 'newQuestion'
  | 'newTask'
  | 'toggleView'
  | 'print'
  | 'blur'
  | 'clearSelection'
  | 'pickerMove'
  | 'pickerPick'
  | 'pickerNew'
  | 'pickerClose'

export const SHORTCUTS: ShortcutDefinition[] = [
  { id: 'palette', keys: 'mod+k', scope: 'global', title: 'Командная палитра', inFields: true },
  {
    id: 'search',
    keys: 'mod+shift+f',
    scope: 'global',
    title: 'Поиск во весь экран',
    inFields: true
  },
  /*
   * В поле ввода Ctrl+Z – это отмена набора текста, и перехватывать её нельзя:
   * человек ждёт возврата буквы, а не возврата удалённой записи.
   */
  {
    id: 'undo',
    keys: 'mod+z',
    scope: 'global',
    title: 'Отменить последнее действие',
    inFields: false
  },
  { id: 'help', keys: '?', scope: 'global', title: 'Справка по клавишам' },
  /*
   * Ctrl+N в поле ввода не перехватывается: то же сочетание внутри подстановки
   * человека создаёт нового человека, и два действия на одну клавишу
   * разошлись бы неожиданно.
   */
  { id: 'newProtocol', keys: 'mod+n', scope: 'global', title: 'Новый протокол', inFields: false },
  /*
   * Масштаб интерфейса. Работает и в поле ввода: человек увеличивает
   * интерфейс как раз тогда, когда не видит, что набирает.
   */
  { id: 'zoomIn', keys: 'mod+=', scope: 'global', title: 'Крупнее', inFields: true },
  { id: 'zoomOut', keys: 'mod+-', scope: 'global', title: 'Мельче', inFields: true },
  { id: 'zoomReset', keys: 'mod+0', scope: 'global', title: 'Обычный масштаб', inFields: true },

  { id: 'save', keys: 'mod+s', scope: 'editor', title: 'Сохранить сейчас', inFields: true },
  {
    id: 'newQuestion',
    keys: 'mod+enter',
    scope: 'editor',
    title: 'Новый вопрос повестки',
    inFields: true
  },
  {
    id: 'newTask',
    keys: 'mod+shift+enter',
    scope: 'editor',
    title: 'Новое поручение под последним вопросом',
    inFields: true
  },
  {
    id: 'toggleView',
    keys: 'mod+d',
    scope: 'editor',
    title: 'Переключить форму и документ',
    inFields: true
  },
  { id: 'blur', keys: 'escape', scope: 'editor', title: 'Выйти из поля ввода', inFields: true },

  { id: 'print', keys: 'mod+p', scope: 'protocol', title: 'Печать протокола', inFields: true },

  {
    id: 'clearSelection',
    keys: 'escape',
    scope: 'protocols',
    title: 'Снять выделение строк',
    inFields: true
  },

  {
    id: 'pickerMove',
    keys: 'arrowup / arrowdown',
    scope: 'picker',
    title: 'Ходить по подсказкам',
    local: true
  },
  { id: 'pickerPick', keys: 'enter', scope: 'picker', title: 'Добавить человека', local: true },
  {
    id: 'pickerNew',
    keys: 'mod+n',
    scope: 'picker',
    title: 'Создать нового человека',
    local: true
  },
  { id: 'pickerClose', keys: 'escape', scope: 'picker', title: 'Закрыть подсказки', local: true }
]

export function shortcutById(id: ShortcutId): ShortcutDefinition | undefined {
  return SHORTCUTS.find((item) => item.id === id)
}

/* ── Показ сочетания ─────────────────────────────────────────────────────── */

const KEY_TITLE: Record<string, string> = {
  mod: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  enter: 'Enter',
  escape: 'Esc',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  '?': '?'
}

/** «Ctrl + S», а на macOS «⌘ + S». */
export function formatKeys(keys: string, platform: string = navigator.platform): string {
  const mac = platform.toLowerCase().includes('mac')
  return keys
    .split(' / ')
    .map((combo) =>
      combo
        .split('+')
        .map((part) => {
          if (part === 'mod') return mac ? '⌘' : 'Ctrl'
          return KEY_TITLE[part] ?? part.toUpperCase()
        })
        .join(' + ')
    )
    .join(' или ')
}

/* ── Обработка ───────────────────────────────────────────────────────────── */

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || target.isContentEditable
}

/** Событие подходит под сочетание. */
export function matches(event: KeyboardEvent, keys: string): boolean {
  const parts = keys.split('+')
  const key = parts[parts.length - 1] ?? ''
  const needMod = parts.includes('mod')
  const needShift = parts.includes('shift')
  const needAlt = parts.includes('alt')

  const mod = event.ctrlKey || event.metaKey
  if (needMod !== mod) return false
  if (needShift !== event.shiftKey) return false
  if (needAlt !== event.altKey) return false

  return event.key.toLowerCase() === key
}

export type ShortcutHandlers = Partial<Record<ShortcutId, (event: KeyboardEvent) => void>>

/**
 * Вешает обработчики на окно по списку из реестра. Экран объявляет только то,
 * что умеет делать; какими клавишами это вызывается – знает реестр.
 */
export function useShortcuts(handlers: ShortcutHandlers, enabled = true): void {
  // Обработчики пересоздаются на каждом кадре, а слушатель – один на экран.
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    if (!enabled) return

    const onKey = (event: KeyboardEvent): void => {
      for (const shortcut of SHORTCUTS) {
        if (shortcut.local) continue
        const handler = latest.current[shortcut.id]
        if (!handler) continue
        if (!matches(event, shortcut.keys)) continue

        // По умолчанию одиночная клавиша в поле ввода не перехватывается:
        // человек набирает текст, а не зовёт справку.
        const allowed = shortcut.inFields ?? shortcut.keys.includes('mod')
        if (!allowed && isTextField(event.target)) continue

        event.preventDefault()
        handler(event)
        return
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
