import { useCallback, useState } from 'react'
import type { ValidationIssue } from '@shared/types'
import { notifyFailure } from '../stores/toasts'
import { api } from '../api'

/**
 * Подписание с проверкой. Один и тот же порядок на двух экранах: сохранить,
 * проверить, и если замечаний нет – подписать сразу, без лишнего окна.
 *
 * Решение «подписать всё равно» уходит в историю изменений вместе с
 * перечнем замечаний: через год должно быть видно, что о них знали.
 */

interface SignFlowOptions {
  protocolId: string | null
  /** Сохранить правки до проверки: в редакторе форма новее базы. */
  beforeCheck?: () => Promise<unknown>
  onSigned: () => void | Promise<void>
}

export interface SignFlow {
  /** Замечания показываются, пока не null. */
  issues: ValidationIssue[] | null
  busy: boolean
  start: () => Promise<void>
  signAnyway: () => Promise<void>
  close: () => void
}

export function useSignFlow({ protocolId, beforeCheck, onSigned }: SignFlowOptions): SignFlow {
  const [issues, setIssues] = useState<ValidationIssue[] | null>(null)
  const [busy, setBusy] = useState(false)

  const signNow = useCallback(
    async (ignored: string[]): Promise<void> => {
      if (!protocolId) return
      setBusy(true)
      try {
        await api.protocols.setStatus(protocolId, 'signed', ignored)
        setIssues(null)
        await onSigned()
      } catch (error) {
        notifyFailure(error, 'Протокол остался черновиком.')
      } finally {
        setBusy(false)
      }
    },
    [protocolId, onSigned]
  )

  const start = useCallback(async (): Promise<void> => {
    if (!protocolId) return
    setBusy(true)
    try {
      await beforeCheck?.()
      const found = await api.protocols.validate(protocolId)
      if (found.length === 0) {
        setBusy(false)
        await signNow([])
        return
      }
      setIssues(found)
    } catch (error) {
      notifyFailure(error, 'Протокол остался черновиком.')
    } finally {
      setBusy(false)
    }
  }, [protocolId, beforeCheck, signNow])

  const signAnyway = useCallback(async (): Promise<void> => {
    await signNow((issues ?? []).map((issue) => issue.text))
  }, [issues, signNow])

  return { issues, busy, start, signAnyway, close: () => setIssues(null) }
}
