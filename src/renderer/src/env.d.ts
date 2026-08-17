/// <reference types="vite/client" />

import type { ProtokolApi } from '../../preload'

declare global {
  interface Window {
    /** Мост в main-процесс. Ставится в preload, другого доступа наружу нет. */
    protokol: ProtokolApi
  }
}

export {}
