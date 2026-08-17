import { describe, expect, it } from 'vitest'
import { CHANNELS, isChannel } from '@shared/channels'

describe('белый список IPC-каналов', () => {
  it('пропускает объявленный канал', () => {
    for (const channel of CHANNELS) {
      expect(isChannel(channel)).toBe(true)
    }
  })

  it('не пропускает неизвестный канал', () => {
    expect(isChannel('db:drop')).toBe(false)
    expect(isChannel('')).toBe(false)
  })

  it('не содержит повторов', () => {
    expect(new Set(CHANNELS).size).toBe(CHANNELS.length)
  })
})
