import { join } from 'node:path'
import type { ExportRequest, ExportedFile, Participant, ProtocolFull } from '../../../shared/types'
import { ctx } from '../../db/context'
import { getProtocol } from '../../db/repositories/protocols'
import { getPerson } from '../../db/repositories/people'
import { listTasks } from '../../db/repositories/tasks'
import { writeDocument } from './common'
import { protocolDocument, protocolFileName } from './protocol'
import { extractDocument, extractFileName } from './extract'
import { taskSummaryDocument, taskSummaryFileName } from './taskSummary'

/**
 * Единая точка выгрузки в Word. Все три вида документа складываются в одну
 * папку: выбранную пользователем, папку по умолчанию из настроек или
 * data/exports.
 */

export function defaultExportDir(): string {
  const context = ctx()
  return context.settings.exportDir || join(context.dataDir, 'exports')
}

/** Кому делать выписки: тем, кто присутствовал, был приглашён или вёл совещание. */
function extractTargets(participants: Participant[]): Participant[] {
  return participants.filter((person) => person.role !== 'absent')
}

export async function runExport(request: ExportRequest): Promise<ExportedFile[]> {
  const context = ctx()
  const format = context.settings.document
  const dir = request.dir?.trim() || defaultExportDir()

  if (request.kind === 'protocol') {
    const protocol = requireProtocol(request.protocolId)
    return [
      await writeDocument(protocolDocument(protocol, format), dir, protocolFileName(protocol))
    ]
  }

  if (request.kind === 'extract') {
    const protocol = requireProtocol(request.protocolId)
    const participant = protocol.participants.find(
      (person) => person.personId === request.personId || person.id === request.personId
    )
    if (!participant) {
      throw new Error('Этот человек не значится участником протокола, выписку делать не из чего')
    }
    return [
      await writeDocument(
        extractDocument(protocol, participant, format),
        dir,
        extractFileName(protocol, participant)
      )
    ]
  }

  if (request.kind === 'extract-batch') {
    const protocol = requireProtocol(request.protocolId)
    const targets = extractTargets(protocol.participants)
    if (targets.length === 0) {
      throw new Error('В протоколе нет участников, кому делать выписки')
    }
    const files: ExportedFile[] = []
    for (const participant of targets) {
      files.push(
        await writeDocument(
          extractDocument(protocol, participant, format),
          dir,
          extractFileName(protocol, participant)
        )
      )
    }
    return files
  }

  const person = request.personId ? getPerson(request.personId) : null
  if (request.personId && !person) throw new Error('Человек не найден в справочнике')

  const tasks = listTasks({
    assigneeId: person?.id ?? null,
    dueFrom: request.periodFrom ?? null,
    dueTo: request.periodTo ?? null
  })

  return [
    await writeDocument(
      taskSummaryDocument(tasks, {
        organization: context.settings.organization,
        person,
        periodFrom: request.periodFrom ?? null,
        periodTo: request.periodTo ?? null,
        format
      }),
      dir,
      taskSummaryFileName(person)
    )
  ]
}

function requireProtocol(id: string | null | undefined): ProtocolFull {
  if (!id) throw new Error('Не выбран протокол для выгрузки')
  const protocol = getProtocol(id)
  if (!protocol) throw new Error('Протокол не найден, возможно он удалён')
  return protocol
}
