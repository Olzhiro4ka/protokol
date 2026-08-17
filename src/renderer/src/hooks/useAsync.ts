import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api'

/**
 * Загрузка данных из main-процесса. Ошибка не теряется: она попадает в
 * состояние и показывается пользователем текстом, а не пропадает в консоли.
 */

export interface AsyncState<T> {
  data: T | null
  loading: boolean
  error: { message: string; hint: string } | null
  reload: () => void
}

function describe(error: unknown): { message: string; hint: string } {
  if (error instanceof ApiError) return { message: error.message, hint: error.hint }
  if (error instanceof Error) return { message: error.message, hint: '' }
  return { message: String(error), hint: '' }
}

export function useAsync<T>(load: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)
  const [tick, setTick] = useState(0)
  const latest = useRef(0)

  const reload = useCallback(() => setTick((value) => value + 1), [])

  useEffect(() => {
    const run = ++latest.current
    setLoading(true)
    setError(null)
    load()
      .then((result) => {
        if (run !== latest.current) return
        setData(result)
        setLoading(false)
      })
      .catch((cause: unknown) => {
        if (run !== latest.current) return
        setError(describe(cause))
        setLoading(false)
      })
    // Список зависимостей задаёт вызывающая сторона.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  return { data, loading, error, reload }
}

/**
 * Обёртка для действий: возвращает функцию запуска и текст ошибки.
 * Результат действия приходит в «after»: по нему видно, например, что
 * пользователь отказался от удаления в окне подтверждения.
 */
export function useAction(): {
  run: <T>(action: () => Promise<T>, after?: (result: T) => void) => void
  error: { message: string; hint: string } | null
  clear: () => void
  busy: boolean
} {
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const run = useCallback(<T>(action: () => Promise<T>, after?: (result: T) => void) => {
    setBusy(true)
    setError(null)
    action()
      .then((result) => {
        setBusy(false)
        after?.(result)
      })
      .catch((cause: unknown) => {
        setError(describe(cause))
        setBusy(false)
      })
  }, [])

  return { run, error, clear: () => setError(null), busy }
}
