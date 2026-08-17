import { create } from 'zustand'
import type { UndoEntry } from '@shared/types'
import { UNDO_LABEL } from '@shared/types'
import { ApiError, api } from '../api'

/**
 * Тосты в углу экрана: короткое сообщение о том, что действие состоялось,
 * и, если действие обратимо, кнопка возврата. Единственный способ сказать
 * «готово» так, чтобы не перебивать работу диалогом.
 */

/** Сколько живёт сообщение. Возврат должен успеть попасться на глаза. */
const LIFETIME_MS = 10_000
const ERROR_LIFETIME_MS = 15_000

export interface ToastAction {
  label: string
  run: () => void | Promise<void>
}

export interface Toast {
  id: string
  text: string
  hint: string
  tone: 'info' | 'error'
  action: ToastAction | null
  /** Когда сообщение само уйдёт. 0 – не уходит, пока не закроют. */
  lifetime: number
}

interface ToastState {
  items: Toast[]
  show: (toast: Omit<Toast, 'id' | 'lifetime'> & { lifetime?: number }) => string
  dismiss: (id: string) => void
}

let counter = 0

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  show: (toast) => {
    counter += 1
    const id = `toast-${counter}`
    const lifetime = toast.lifetime ?? (toast.tone === 'error' ? ERROR_LIFETIME_MS : LIFETIME_MS)
    set((state) => ({ items: [...state.items, { ...toast, id, lifetime, action: toast.action }] }))
    return id
  },
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) }))
}))

/** Короткая запись для обычного сообщения без действия. */
export function notify(text: string, hint = ''): void {
  useToastStore.getState().show({ text, hint, tone: 'info', action: null })
}

export function notifyFailure(error: unknown, hint = ''): void {
  useToastStore.getState().show({
    text: error instanceof Error ? error.message : String(error),
    hint: error instanceof ApiError && error.hint ? error.hint : hint,
    tone: 'error',
    action: null
  })
}

function entryText(entry: UndoEntry): string {
  return `${entry.title} ${UNDO_LABEL[entry.kind].done}.`
}

/**
 * Показывает тост о последнем обратимом действии. Вызывается после удаления:
 * что именно вернётся, знает main, поэтому текст берётся из журнала, а не
 * собирается на месте.
 *
 * afterUndo вызывается после успешного возврата – экрану нужно перечитать
 * данные, иначе вернувшаяся запись не появится.
 */
export async function offerUndo(afterUndo: () => void | Promise<void>): Promise<void> {
  let entry: UndoEntry | null = null
  try {
    entry = await api.undo.last()
  } catch {
    // Журнал недоступен – это не повод показывать человеку ошибку после
    // успешного удаления. Просто не предлагаем возврат.
    return
  }
  if (!entry) return

  const found = entry
  useToastStore.getState().show({
    text: entryText(found),
    hint: '',
    tone: 'info',
    action: { label: 'Вернуть', run: () => undoEntry(found.id, afterUndo) }
  })
}

/** Возврат записи журнала с сообщением о том, что получилось. */
export async function undoEntry(
  entryId: string,
  afterUndo: () => void | Promise<void>
): Promise<void> {
  try {
    const result = await api.undo.apply(entryId)
    await afterUndo()
    notify(
      `${result.title} ${UNDO_LABEL[result.kind].undone}.`,
      result.renamed ? 'Прежний номер записи оказался занят, поэтому она вернулась под новым.' : ''
    )
  } catch (error) {
    notifyFailure(error, 'Попробуйте ещё раз или восстановите данные из копии.')
  }
}
