import { contextBridge, ipcRenderer } from 'electron'
import { isChannel, isEvent } from '../shared/channels'
import type { IpcResult } from '../shared/types'

/**
 * Единственный мост между окном и main-процессом. Renderer не получает ни
 * ipcRenderer, ни node, ни файловую систему – только вызов по белому списку.
 */
const api = {
  invoke(channel: string, payload?: unknown): Promise<IpcResult<unknown>> {
    if (!isChannel(channel)) {
      return Promise.resolve({
        ok: false,
        error: `Канал «${channel}» не разрешён.`,
        hint: 'Это ошибка в коде приложения, обратитесь к разработчику.'
      })
    }
    return ipcRenderer.invoke(channel, payload) as Promise<IpcResult<unknown>>
  },

  /**
   * Подписка на сообщения из main. Событие сюда приходит только из своего
   * процесса, но объект события наружу не отдаётся: окно получает лишь
   * полезную часть.
   */
  on(channel: string, listener: (payload: unknown) => void): () => void {
    if (!isEvent(channel)) return () => undefined
    const handler = (_event: unknown, payload: unknown): void => listener(payload)
    ipcRenderer.on(channel, handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  }
}

contextBridge.exposeInMainWorld('protokol', api)

export type ProtokolApi = typeof api
