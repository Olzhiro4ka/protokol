import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProtocolInput } from '@shared/types'
import { today } from '@shared/dates'
import { closeContext, ctx, initContext } from '@main/db/context'
import { createProtocol, deleteProtocol, saveProtocol } from '@main/db/repositories/protocols'
import { ensureDataDirLayout } from '@main/services/dataDir'
import { dropDraft, getDraft, pendingDrafts, putDraft } from '@main/services/drafts'
import { beginRun, crashedLastRun, endRun } from '@main/services/session'

/**
 * Несохранённые правки и признак аварийного завершения. Проверяется главное:
 * черновик виден только тогда, когда он новее протокола, и исчезает, как
 * только правки дошли до базы.
 */

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'protokol-drafts-'))
  ensureDataDirLayout(dir)
  initContext(dir)
})

afterEach(() => {
  closeContext()
  rmSync(dir, { recursive: true, force: true })
})

function input(overrides: Partial<ProtocolInput> = {}): ProtocolInput {
  return {
    number: '1/ГД',
    date: today(),
    meetingTypeId: null,
    orgFullName: 'АО «Ресурс»',
    orgShortName: 'АО «Ресурс»',
    city: 'Москва',
    templateId: null,
    participants: [],
    agenda: [
      {
        id: null,
        title: 'Вопрос',
        speakers: [],
        listened: '',
        spoke: '',
        spokePeople: [],
        decided: ''
      }
    ],
    ...overrides
  }
}

/** Сдвигает отметку времени протокола назад: черновик должен стать новее. */
function ageProtocol(protocolId: string, seconds: number): void {
  ctx()
    .db.prepare('UPDATE protocols SET updated_at = ? WHERE id = ?')
    .run(new Date(Date.now() - seconds * 1000).toISOString(), protocolId)
}

describe('черновик редактора', () => {
  it('записывается и читается обратно', () => {
    const protocolId = createProtocol(input())
    ageProtocol(protocolId, 60)

    putDraft(protocolId, input({ number: '2/ГД' }))
    const state = getDraft(protocolId)

    expect(state.draft?.payload.number).toBe('2/ГД')
    expect(state.newer).toBe(true)
  })

  it('на протоколе без черновика возвращает пусто', () => {
    const protocolId = createProtocol(input())
    expect(getDraft(protocolId)).toEqual({ draft: null, newer: false })
  })

  it('черновик старее протокола восстанавливать не предлагает', () => {
    const protocolId = createProtocol(input())
    putDraft(protocolId, input({ number: '2/ГД' }))
    // Протокол сохранили после черновика – значит, правки уже в базе.
    ctx()
      .db.prepare('UPDATE protocols SET updated_at = ? WHERE id = ?')
      .run(new Date(Date.now() + 60_000).toISOString(), protocolId)

    const state = getDraft(protocolId)
    expect(state.draft).not.toBeNull()
    expect(state.newer).toBe(false)
  })

  it('вторая запись заменяет первую, а не добавляет вторую строку', () => {
    const protocolId = createProtocol(input())
    putDraft(protocolId, input({ number: '2/ГД' }))
    putDraft(protocolId, input({ number: '3/ГД' }))

    const count = ctx().db.prepare('SELECT COUNT(*) AS count FROM editor_drafts').get() as {
      count: number
    }
    expect(count.count).toBe(1)
    expect(getDraft(protocolId).draft?.payload.number).toBe('3/ГД')
  })

  it('удаляется вместе с протоколом', () => {
    const protocolId = createProtocol(input())
    putDraft(protocolId, input())
    deleteProtocol(protocolId)

    const count = ctx().db.prepare('SELECT COUNT(*) AS count FROM editor_drafts').get() as {
      count: number
    }
    expect(count.count).toBe(0)
  })

  it('удаляется по требованию', () => {
    const protocolId = createProtocol(input())
    putDraft(protocolId, input())

    expect(dropDraft(protocolId)).toBe(true)
    expect(getDraft(protocolId).draft).toBeNull()
    expect(dropDraft(protocolId)).toBe(false)
  })
})

describe('список несохранённых правок', () => {
  it('показывает только те протоколы, где черновик новее', () => {
    const stale = createProtocol(input({ number: '1/ГД' }))
    const fresh = createProtocol(input({ number: '2/ГД' }))

    putDraft(stale, input({ number: '1/ГД' }))
    putDraft(fresh, input({ number: '2/ГД' }))
    // У первого протокола правки уже сохранены.
    saveProtocol(stale, input({ number: '1/ГД' }))
    ageProtocol(fresh, 60)

    const list = pendingDrafts()
    expect(list).toHaveLength(1)
    expect(list[0]?.protocolId).toBe(fresh)
    expect(list[0]?.number).toBe('2/ГД')
  })

  it('на чистой базе пуст', () => {
    expect(pendingDrafts()).toEqual([])
  })
})

describe('признак аварийного завершения', () => {
  it('первый запуск аварийным не считается', () => {
    expect(beginRun()).toBe(false)
    expect(crashedLastRun()).toBe(false)
  })

  it('после штатного закрытия следующий запуск чистый', () => {
    beginRun()
    endRun()
    expect(beginRun()).toBe(false)
  })

  it('запуск без штатного закрытия виден как аварийный', () => {
    beginRun()
    // Штатного endRun не было: процесс оборвался.
    expect(beginRun()).toBe(true)
    expect(crashedLastRun()).toBe(true)
  })

  it('после аварийного запуска и штатного закрытия признак снимается', () => {
    beginRun()
    beginRun()
    endRun()
    expect(beginRun()).toBe(false)
  })
})
