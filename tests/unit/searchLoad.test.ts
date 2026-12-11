import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { closeContext, ctx, initContext } from '@main/db/context'
import { createProtocol } from '@main/db/repositories/protocols'
import { reindexProtocol, search } from '@main/db/repositories/search'
import { ensureDataDirLayout } from '@main/services/dataDir'

test('поиск по базе из 2000 протоколов', () => {
  const dir = mkdtempSync(join(tmpdir(), 'protokol-search-load-'))
  try {
    ensureDataDirLayout(dir)
    initContext(dir)
    const seed = ctx().db.transaction(() => {
      for (let index = 0; index < 2000; index++) {
        const protocolId = createProtocol({
          number: String(index + 1),
          date: '2026-01-30',
          meetingTypeId: null,
          orgFullName: 'Учебная организация',
          orgShortName: '',
          city: '',
          templateId: null,
          participants: [],
          agenda: [
            {
              id: null,
              title: index % 500 === 0 ? 'Утверждение бюджета' : 'Регламент заседания',
              speakers: [],
              listened: '',
              spoke: '',
              spokePeople: [],
              decided: ''
            }
          ]
        })
        reindexProtocol(protocolId)
      }
    })
    seed()

    const samples = Array.from({ length: 40 }, () => {
      const start = performance.now()
      const result = search('утверждение бюджета', {})
      const elapsedMs = performance.now() - start
      expect(result.totalProtocols).toBe(4)
      return elapsedMs
    }).sort((a, b) => a - b)

    const p95Ms = samples[Math.ceil(samples.length * 0.95) - 1]!
    process.stdout.write(`search_load protocols=2000 queries=40 p95_ms=${p95Ms.toFixed(2)}\n`)
    expect(p95Ms).toBeLessThan(500)
  } finally {
    closeContext()
    rmSync(dir, { recursive: true, force: true })
  }
}, 30_000)
