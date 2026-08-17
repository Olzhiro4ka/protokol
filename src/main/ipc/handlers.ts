import { z } from 'zod'
import { app, dialog, shell } from 'electron'
import type { AppInfo, Bootstrap } from '../../shared/channels'
import type {
  ActivityEntry,
  Attachment,
  BackupFile,
  DraftState,
  EditorDraft,
  ExportedFile,
  Highlight,
  PrintDialogResult,
  MeetingTemplate,
  MeetingType,
  ParsedTask,
  ParticipantSuggestion,
  Person,
  Phrase,
  PersonCard,
  ProtocolFull,
  DuplicateCounts,
  ProtocolInput,
  ProtocolRow,
  ProtocolVersion,
  ProtocolVersionDetail,
  ReminderStatus,
  SearchResponse,
  Tag,
  TagRule,
  Task,
  TaskRow,
  TodaySummary,
  UndoEntry,
  UndoResult,
  ValidationIssue,
  WipeResult
} from '../../shared/types'
import { formatDate, today, weekRange } from '../../shared/dates'
import { withCount } from '../../shared/plural'
import { ctx, saveSettings } from '../db/context'
import {
  agendaIds,
  countProtocols,
  createProtocol,
  deleteProtocol,
  getProtocol,
  listNumbersOfYear,
  listProtocols,
  numberTakenByOther,
  saveProtocol,
  setProtocolStatus
} from '../db/repositories/protocols'
import {
  countDueBetween,
  countOverdue,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  listUpcoming,
  setTaskStatus,
  setTaskTag,
  transferTask,
  updateTask
} from '../db/repositories/tasks'
import {
  createPerson,
  deletePerson,
  getPerson,
  listName,
  listPeople,
  listPositions,
  mergePeople,
  personUsage,
  suggestPeople,
  updatePerson
} from '../db/repositories/people'
import {
  createRule,
  createTag,
  deleteRule,
  deleteTag,
  listRules,
  listTags,
  recomputeAll,
  recomputeProtocol,
  setProtocolTag,
  updateRule,
  updateTag
} from '../db/repositories/tags'
import {
  deleteMeetingType,
  deleteTemplate,
  ensureOrganization,
  listMeetingTypes,
  listTemplates,
  saveMeetingType,
  saveTemplate
} from '../db/repositories/dictionaries'
import { reindexProtocol, reindexTasksOfProtocol, search } from '../db/repositories/search'
import {
  deletePhrase,
  learnFromProtocol,
  listPhrases,
  resetPhrases,
  savePhrase,
  suggestPhrases
} from '../db/repositories/phrases'
import { listActivity, logActivity } from '../db/repositories/activity'
import {
  addAttachment,
  attachmentPath,
  deleteAttachment,
  listAttachments
} from '../db/repositories/attachments'
import {
  createHighlight,
  deleteHighlight,
  listHighlights,
  updateHighlightNote
} from '../db/repositories/highlights'
import { nextNumber } from '../services/numbering'
import { needsSetup } from '../services/settings'
import { parseDecided } from '../services/taskParser'
import { suggestParticipants } from '../services/participantsImport'
import { validateProtocol } from '../services/validateProtocol'
import { duplicateCounts, duplicateProtocol } from '../services/duplicate'
import { getVersion, listVersions, saveVersion } from '../services/versions'
import { dropDraft, getDraft, pendingDrafts, putDraft } from '../services/drafts'
import { loadDemoData, type DemoResult } from '../services/demoData'
import { crashedLastRun } from '../services/session'
import {
  applyReminderSettings,
  openSystemNotificationSettings,
  reminderStatus
} from '../services/reminders'
import { currentDataDirInfo, moveDataDir } from '../services/dataDirState'
import { defaultExportDir, runExport } from '../services/docx'
import { printDialog, printReady, printToPdf } from '../services/print'
import {
  apply as applyUndo,
  dropEntry,
  lastEntry,
  push as pushUndo,
  rowsOf,
  snapshotAgendaItems,
  snapshotMerge,
  snapshotParticipants,
  snapshotProtocol,
  snapshotTag,
  snapshotTask,
  type UndoStep
} from '../services/undo'
import { createBackup, listBackups, restoreBackup } from '../services/backup'
import { exportJson, importJson } from '../services/dataTransfer'
import { wipeData } from '../services/wipe'
import {
  define,
  highlightField,
  id,
  isoDate,
  labelColor,
  nothing,
  participantRole,
  phraseKind,
  protocolStatus,
  searchHitKind,
  tagRuleCondition,
  taskStatus,
  type RegisteredHandler
} from './define'

/* ── Схемы ───────────────────────────────────────────────────────────────── */

const participantSchema = z.object({
  personId: z.string().nullable(),
  role: participantRole,
  name: z.string(),
  position: z.string(),
  note: z.string()
})

const personRefSchema = z.object({ personId: z.string().nullable(), name: z.string() })

const agendaSchema = z.object({
  id: z.string().nullable(),
  title: z.string(),
  speakers: z.array(personRefSchema),
  listened: z.string(),
  spoke: z.string(),
  spokePeople: z.array(personRefSchema.extend({ text: z.string() })),
  decided: z.string()
})

const protocolInputSchema = z.object({
  number: z.string().min(1, 'номер не может быть пустым'),
  date: isoDate,
  meetingTypeId: z.string().nullable(),
  orgFullName: z.string(),
  orgShortName: z.string(),
  city: z.string(),
  templateId: z.string().nullable(),
  participants: z.array(participantSchema),
  agenda: z.array(agendaSchema)
})

const protocolFilterSchema = z.object({
  dateFrom: isoDate.nullable().optional(),
  dateTo: isoDate.nullable().optional(),
  meetingTypeId: z.string().nullable().optional(),
  participantId: z.string().nullable().optional(),
  tagId: z.string().nullable().optional(),
  status: z.array(protocolStatus).nullable().optional(),
  query: z.string().nullable().optional(),
  sort: z
    .object({
      column: z.enum(['number', 'date', 'meetingType', 'chair', 'taskCount', 'status']),
      direction: z.enum(['asc', 'desc'])
    })
    .nullable()
    .optional(),
  limit: z.number().int().positive().max(2000).optional(),
  offset: z.number().int().min(0).optional()
})

const taskInputSchema = z.object({
  protocolId: z.string().min(1),
  agendaItemId: z.string().nullable(),
  itemNumber: z.string(),
  assigneeId: z.string().nullable(),
  assigneeName: z.string(),
  text: z.string().min(1, 'текст поручения не может быть пустым'),
  dueDate: isoDate.nullable(),
  status: taskStatus,
  result: z.string()
})

const taskFilterSchema = z.object({
  assigneeId: z.string().nullable().optional(),
  dueFrom: isoDate.nullable().optional(),
  dueTo: isoDate.nullable().optional(),
  status: z.array(taskStatus).nullable().optional(),
  tagId: z.string().nullable().optional(),
  protocolId: z.string().nullable().optional(),
  onlyOverdue: z.boolean().optional()
})

const personInputSchema = z.object({
  lastName: z.string().min(1, 'фамилия обязательна'),
  firstName: z.string(),
  middleName: z.string(),
  position: z.string(),
  email: z.string(),
  phone: z.string(),
  active: z.boolean()
})

const settingsSchema = z.object({
  organization: z.object({
    fullName: z.string(),
    shortName: z.string(),
    city: z.string()
  }),
  theme: z.enum(['light', 'dark', 'system']),
  document: z.object({
    font: z.string().min(1),
    size: z.number().min(8).max(24),
    margins: z.object({
      left: z.number().min(0).max(100),
      right: z.number().min(0).max(100),
      top: z.number().min(0).max(100),
      bottom: z.number().min(0).max(100)
    })
  }),
  numbering: z.string(),
  exportDir: z.string(),
  reminders: z.object({
    enabled: z.boolean(),
    daysAhead: z.union([z.literal(1), z.literal(3), z.literal(7)]),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'время указывается как ЧЧ:ММ'),
    onceADay: z.boolean()
  }),
  ui: z.object({
    scale: z.union([z.literal(90), z.literal(100), z.literal(110), z.literal(125)]),
    density: z.enum(['normal', 'compact']),
    highContrast: z.boolean()
  })
})

const printRequestSchema = z.object({
  kind: z.enum(['protocol', 'extract', 'tasks']),
  protocolId: z.string().nullable().optional(),
  personId: z.string().nullable().optional(),
  periodFrom: isoDate.nullable().optional(),
  periodTo: isoDate.nullable().optional(),
  dir: z.string().nullable().optional()
})

/* ── Сборка данных для экранов ───────────────────────────────────────────── */

function bootstrap(): Bootstrap {
  const context = ctx()
  return {
    settings: context.settings,
    dataDir: currentDataDirInfo(),
    counts: {
      protocols: countProtocols(),
      tasks: listTasks().length,
      people: listPeople().length,
      labels: listTags().length
    },
    meetingTypes: listMeetingTypes(),
    tags: listTags(),
    needsSetup: needsSetup(context.settings)
  }
}

function todaySummary(): TodaySummary {
  const now = today()
  const week = weekRange(now)
  const context = ctx()
  return {
    overdue: countOverdue(now),
    dueThisWeek: countDueBetween(week.from, week.to),
    drafts: countProtocols({ status: ['draft'] }),
    total: countProtocols(),
    upcoming: listUpcoming(8, now),
    recent: listProtocols({ limit: 5, sort: { column: 'date', direction: 'desc' } }),
    needsSetup: needsSetup(context.settings),
    crashedLastRun: crashedLastRun(),
    pendingDrafts: pendingDrafts()
  }
}

function personCard(personId: string): PersonCard {
  const person = getPerson(personId)
  if (!person) throw new Error('Человек не найден')

  const db = ctx().db
  const protocols = db
    .prepare(
      `SELECT DISTINCT p.id, p.number, p.date, p.meeting_type_name
       FROM protocols p
       JOIN protocol_participants pp ON pp.protocol_id = p.id
       WHERE pp.person_id = ? ORDER BY p.date DESC`
    )
    .all(personId) as { id: string; number: string; date: string; meeting_type_name: string }[]

  const tasks = listTasks({ assigneeId: personId })
  const finished = tasks.filter((task) => task.status === 'done')
  const inTime = finished.filter(
    (task) => !task.dueDate || !task.doneAt || task.doneAt.slice(0, 10) <= task.dueDate
  )

  return {
    person,
    protocols: protocols.map((row) => ({
      id: row.id,
      number: row.number,
      date: row.date,
      meetingTypeName: row.meeting_type_name
    })),
    tasks,
    doneInTime: inTime.length,
    doneTotal: finished.length
  }
}

/* ── Отмена действия ─────────────────────────────────────────────────────── */

/** Как назвать протокол в сообщении об отмене. */
function protocolTitle(protocolId: string): string {
  const protocol = getProtocol(protocolId)
  if (!protocol) return 'Протокол'
  return `Протокол № ${protocol.number} от ${formatDate(protocol.date)}`
}

/**
 * Кого именно убрали из состава. Участники переписываются при каждом
 * сохранении целиком, поэтому сравниваем не по идентификаторам, которых у
 * новых строк ещё нет, а по человеку, роли и снимку имени.
 */
function removedParticipants(
  before: Record<string, unknown>[],
  kept: { personId: string | null; role: string; name: string }[]
): Record<string, unknown>[] {
  const key = (personId: unknown, role: unknown, name: unknown): string =>
    `${String(personId ?? '')}|${String(role ?? '')}|${String(name ?? '')}`

  const left = new Map<string, number>()
  for (const person of kept) {
    const value = key(person.personId, person.role, person.name)
    left.set(value, (left.get(value) ?? 0) + 1)
  }

  const removed: Record<string, unknown>[] = []
  for (const row of before) {
    const value = key(row['person_id'], row['role'], row['name_snapshot'])
    const count = left.get(value) ?? 0
    if (count > 0) left.set(value, count - 1)
    else removed.push(row)
  }
  return removed
}

/**
 * Запоминает, что уходит из протокола при сохранении: вопросы вместе с их
 * поручениями и выбывших участников. Снимок делается до записи – после неё
 * возвращать уже нечего.
 */
function rememberRemovedOnSave(protocolId: string, input: ProtocolInput): () => void {
  const keptItems = new Set(input.agenda.map((item) => item.id).filter(Boolean))
  const goneItems = rowsOf('agenda_items', 'WHERE protocol_id = ?', [protocolId])
    .filter((row) => !keptItems.has(String(row['id'])))
    .map((row) => ({ id: String(row['id']), title: String(row['title'] ?? '') }))

  const goneParticipants = removedParticipants(
    rowsOf('protocol_participants', 'WHERE protocol_id = ?', [protocolId]),
    input.participants
  ).map((row) => ({ id: String(row['id']), name: String(row['name_snapshot'] ?? '') }))

  const itemSteps: UndoStep[] =
    goneItems.length > 0 ? snapshotAgendaItems(goneItems.map((item) => item.id)) : []
  const participantSteps: UndoStep[] =
    goneParticipants.length > 0
      ? snapshotParticipants(goneParticipants.map((person) => person.id))
      : []

  // Записи кладутся после сохранения, но снимок снят до него. Участники
  // первыми: последним в журнале должен оказаться вопрос – потеря крупнее.
  return () => {
    if (participantSteps.length > 0) {
      const first = goneParticipants[0]
      pushUndo(
        'participant',
        goneParticipants.length === 1 && first?.name
          ? `Участник ${first.name}`
          : withCount(goneParticipants.length, 'участник', 'участника', 'участников'),
        participantSteps
      )
    }
    if (itemSteps.length > 0) {
      const first = goneItems[0]
      pushUndo(
        'agenda-item',
        goneItems.length === 1
          ? `Вопрос «${first?.title || 'без заголовка'}»`
          : withCount(goneItems.length, 'вопрос', 'вопроса', 'вопросов'),
        itemSteps
      )
    }
  }
}

/** После правки протокола обновляем индекс поиска и автометки. */
function afterProtocolChange(protocolId: string): void {
  reindexProtocol(protocolId)
  reindexTasksOfProtocol(protocolId)
  recomputeProtocol(protocolId)
}

/* ── Обработчики ─────────────────────────────────────────────────────────── */

export const HANDLERS: Record<string, RegisteredHandler> = {
  'app:info': define(nothing, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron
  })),

  'app:bootstrap': define(nothing, bootstrap),

  'today:summary': define(nothing, todaySummary),

  /* Настройки */
  'settings:get': define(nothing, () => ctx().settings),
  'settings:save': define(settingsSchema, (input) => {
    saveSettings(input)
    ensureOrganization(
      input.organization.fullName,
      input.organization.shortName,
      input.organization.city
    )
    // Расписание напоминаний перестраивается сразу: выключили – опрос
    // прекратился, поменяли время – новое время действует с этой минуты.
    // Проверять прямо сейчас незачем: человек сохранял настройки, а не просил
    // показать уведомление.
    applyReminderSettings(false)
    return bootstrap()
  }),
  'settings:openDataDir': define(nothing, async () => {
    await shell.openPath(ctx().dataDir)
    return true
  }),
  'settings:moveDataDir': define(nothing, async () => {
    const result = await dialog.showOpenDialog({
      title: 'Куда перенести папку данных',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Перенести сюда'
    })
    if (result.canceled || !result.filePaths[0]) return null
    return moveDataDir(result.filePaths[0])
  }),

  /* Протоколы */
  'protocols:list': define(protocolFilterSchema, (filter): ProtocolRow[] => listProtocols(filter)),
  'protocols:count': define(protocolFilterSchema, (filter): number => countProtocols(filter)),
  'protocols:get': define(id, ({ id: protocolId }): ProtocolFull | null => getProtocol(protocolId)),
  'protocols:create': define(protocolInputSchema, (input): string => {
    const protocolId = createProtocol(input)
    afterProtocolChange(protocolId)
    return protocolId
  }),
  'protocols:save': define(
    z.object({ id: z.string().min(1), input: protocolInputSchema }),
    ({ id: protocolId, input }): string[] => {
      const remember = rememberRemovedOnSave(protocolId, input)
      saveProtocol(protocolId, input)
      remember()
      // Правки в базе – восстанавливать больше нечего.
      dropDraft(protocolId)
      afterProtocolChange(protocolId)
      // То, что человек пишет из протокола в протокол, становится подсказкой.
      learnFromProtocol(protocolId)
      return agendaIds(protocolId)
    }
  ),
  'protocols:duplicateCounts': define(id, ({ id: protocolId }): DuplicateCounts =>
    duplicateCounts(protocolId)
  ),
  'protocols:duplicate': define(
    z.object({
      id: z.string().min(1),
      options: z.object({
        participants: z.boolean(),
        agendaTitles: z.boolean(),
        agendaTexts: z.boolean(),
        openTasks: z.boolean()
      })
    }),
    ({ id: protocolId, options }): string => {
      const created = duplicateProtocol(protocolId, options)
      afterProtocolChange(created)
      return created
    }
  ),
  'protocols:validate': define(id, ({ id: protocolId }): ValidationIssue[] => {
    const protocol = getProtocol(protocolId)
    if (!protocol) throw new Error('Протокол не найден, возможно он удалён')
    return validateProtocol(protocol, {
      today: today(),
      numberTaken: numberTakenByOther(protocolId, protocol.number, protocol.date)
    })
  }),
  'protocols:setStatus': define(
    z.object({
      id: z.string().min(1),
      status: protocolStatus,
      /** Замечания, с которыми человек решил подписать всё равно. */
      ignoredIssues: z.array(z.string()).optional()
    }),
    ({ id: protocolId, status, ignoredIssues }) => {
      const before = getProtocol(protocolId)?.status ?? null
      setProtocolStatus(protocolId, status)

      // Снимок содержимого на момент события: история помнит, что подписание
      // было, а редакция помнит, что именно подписали.
      if (status === 'signed') saveVersion(protocolId, 'signed')
      else if (status === 'draft' && before === 'signed') saveVersion(protocolId, 'reverted')

      // Решение подписать с замечаниями – часть истории документа: через год
      // должно быть видно, что о них знали.
      if (status === 'signed' && ignoredIssues && ignoredIssues.length > 0) {
        logActivity({
          entity: 'protocol',
          entityId: protocolId,
          protocolId,
          action: 'Подписан несмотря на замечания',
          details: ignoredIssues.join('; ')
        })
      }
      return getProtocol(protocolId)
    }
  ),
  'protocols:delete': define(id, ({ id: protocolId }) => {
    pushUndo('protocol', protocolTitle(protocolId), snapshotProtocol(protocolId))
    deleteProtocol(protocolId)
    return true
  }),
  'protocols:nextNumber': define(
    z.object({ meetingTypeId: z.string().nullable(), date: isoDate }),
    ({ meetingTypeId, date }): string => {
      const context = ctx()
      const year = date.slice(0, 4)
      const type = listMeetingTypes().find((item) => item.id === meetingTypeId) ?? null
      return nextNumber({
        template: context.settings.numbering,
        year,
        meetingType: type,
        existingNumbers: listNumbersOfYear(year)
      })
    }
  ),
  'protocols:bulkTag': define(
    z.object({ ids: z.array(z.string()), tagId: z.string(), applied: z.boolean() }),
    ({ ids, tagId, applied }) => {
      for (const protocolId of ids) setProtocolTag(protocolId, tagId, applied)
      return true
    }
  ),
  'protocols:bulkStatus': define(
    z.object({ ids: z.array(z.string()), status: protocolStatus }),
    ({ ids, status }) => {
      for (const protocolId of ids) setProtocolStatus(protocolId, status)
      return true
    }
  ),
  /**
   * Удаление нескольких протоколов. Спрашиваем подтверждение здесь, в main:
   * действие необратимо, и окно подтверждения должно быть настоящим,
   * а не кнопкой, которую легко нажать мимо.
   */
  'protocols:deleteMany': define(
    z.object({ ids: z.array(z.string().min(1)).min(1) }),
    async ({ ids }): Promise<number> => {
      const many = ids.length > 1
      const answer = await dialog.showMessageBox({
        type: 'warning',
        buttons: ['Удалить', 'Отмена'],
        defaultId: 1,
        cancelId: 1,
        title: 'Удаление протоколов',
        message: many ? `Удалить протоколов: ${ids.length}?` : 'Удалить протокол?',
        detail:
          'Вместе с протоколом удаляются его участники, вопросы, поручения, вложения и история. Отменить это будет нельзя.'
      })
      if (answer.response !== 0) return 0

      // Одна запись журнала на всё действие: человек нажал «Удалить» один
      // раз, и вернуть должен тоже одним нажатием.
      const steps = ids.flatMap((protocolId) => snapshotProtocol(protocolId))
      const first = ids[0]
      pushUndo(
        'protocol',
        many
          ? withCount(ids.length, 'протокол', 'протокола', 'протоколов')
          : protocolTitle(first ?? ''),
        steps
      )

      for (const protocolId of ids) deleteProtocol(protocolId)
      return ids.length
    }
  ),

  /* Люди */
  'people:list': define(nothing, (): Person[] => listPeople()),
  'people:get': define(id, ({ id: personId }): Person | null => getPerson(personId)),
  'people:card': define(id, ({ id: personId }): PersonCard => personCard(personId)),
  'people:create': define(personInputSchema, (input): Person => createPerson(input)),
  'people:update': define(
    z.object({ id: z.string().min(1), input: personInputSchema }),
    ({ id: personId, input }): Person => updatePerson(personId, input)
  ),
  'people:delete': define(id, async ({ id: personId }): Promise<boolean> => {
    const person = getPerson(personId)
    if (!person) throw new Error('Человек не найден')
    const usage = personUsage(personId)

    // Что именно потеряется, видно до нажатия, а не после.
    const links = [
      usage.protocols > 0 ? `протоколов с участием: ${usage.protocols}` : '',
      usage.tasks > 0 ? `поручений на этого человека: ${usage.tasks}` : '',
      usage.templates > 0 ? `шаблонов с этой записью: ${usage.templates}` : ''
    ].filter(Boolean)

    const answer = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Удалить', 'Отмена'],
      defaultId: 1,
      cancelId: 1,
      title: 'Удаление человека',
      message: `Удалить из справочника ${listName(person)}?`,
      detail:
        links.length > 0
          ? `Связи: ${links.join(', ')}. Протоколы и поручения останутся на месте – фамилия и должность в них хранятся снимком на день совещания. Из состава шаблонов запись пропадёт, и в подсказках редактора её больше не будет.`
          : 'Ни в одном протоколе эта запись не значится. Удаление ничего больше не затронет.'
    })
    if (answer.response !== 0) return false
    deletePerson(personId)
    return true
  }),
  'people:merge': define(
    z.object({ keepId: z.string().min(1), mergeId: z.string().min(1) }),
    ({ keepId, mergeId }): Person => {
      const merged = getPerson(mergeId)
      if (!merged) throw new Error('Запись, которую присоединяем, не найдена')
      // Объединение тихо переписывает связи по всей базе, поэтому прежние
      // значения запоминаются до него: без этого откатить нечем.
      pushUndo('people-merge', `Объединение с записью ${listName(merged)}`, snapshotMerge(mergeId))
      return mergePeople(keepId, mergeId)
    }
  ),
  'people:suggest': define(z.object({ query: z.string() }), ({ query }): Person[] =>
    suggestPeople(query)
  ),
  'positions:list': define(nothing, () => listPositions()),

  /* Поручения */
  'tasks:list': define(taskFilterSchema, (filter): TaskRow[] => listTasks(filter)),
  'tasks:create': define(taskInputSchema, (input): Task => {
    const task = createTask(input)
    afterProtocolChange(input.protocolId)
    return task
  }),
  'tasks:update': define(
    z.object({ id: z.string().min(1), input: taskInputSchema }),
    ({ id: taskId, input }): Task => {
      const task = updateTask(taskId, input)
      afterProtocolChange(input.protocolId)
      return task
    }
  ),
  'tasks:setStatus': define(
    z.object({ id: z.string().min(1), status: taskStatus, result: z.string().optional() }),
    ({ id: taskId, status, result }): Task => {
      const task = setTaskStatus(taskId, status, result ?? '')
      recomputeProtocol(task.protocolId)
      return task
    }
  ),
  'tasks:delete': define(id, async ({ id: taskId }): Promise<boolean> => {
    const task = getTask(taskId)
    if (!task) throw new Error('Поручение не найдено')

    const answer = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Удалить', 'Отмена'],
      defaultId: 1,
      cancelId: 1,
      title: 'Удаление поручения',
      message: 'Удалить поручение?',
      detail: `«${task.text}». Вместе с ним пропадут срок, результат и метки. Отменить это будет нельзя. Если поручение просто потеряло смысл, лучше поставить ему статус «отменено» – тогда след в протоколе останется.`
    })
    if (answer.response !== 0) return false

    const protocolId = task.protocolId
    pushUndo('task', `Поручение «${task.text}»`, snapshotTask(taskId))
    deleteTask(taskId)
    // Автометки считаются от состава поручений: после удаления их надо пересчитать.
    recomputeProtocol(protocolId)
    return true
  }),
  'tasks:transfer': define(
    z.object({
      id: z.string().min(1),
      targetProtocolId: z.string().min(1),
      dueDate: isoDate.nullable()
    }),
    ({ id: taskId, targetProtocolId, dueDate }): Task => {
      const task = transferTask(taskId, targetProtocolId, dueDate)
      afterProtocolChange(targetProtocolId)
      return task
    }
  ),
  'tasks:setTag': define(
    z.object({ taskId: z.string(), tagId: z.string(), applied: z.boolean() }),
    ({ taskId, tagId, applied }) => {
      setTaskTag(taskId, tagId, applied)
      return true
    }
  ),

  /* Метки */
  'tags:list': define(nothing, (): Tag[] => listTags()),
  'tags:create': define(
    z.object({ name: z.string().min(1), color: labelColor, description: z.string() }),
    ({ name, color, description }): Tag => createTag(name, color, description)
  ),
  'tags:update': define(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      color: labelColor,
      description: z.string()
    }),
    ({ id: tagId, name, color, description }): Tag => updateTag(tagId, name, color, description)
  ),
  'tags:delete': define(id, ({ id: tagId }) => {
    const tag = listTags().find((item) => item.id === tagId)
    pushUndo('tag', `Метка «${tag?.name ?? 'без названия'}»`, snapshotTag(tagId))
    deleteTag(tagId)
    return true
  }),
  'tags:setOnProtocol': define(
    z.object({ protocolId: z.string(), tagId: z.string(), applied: z.boolean() }),
    ({ protocolId, tagId, applied }) => {
      setProtocolTag(protocolId, tagId, applied)
      return true
    }
  ),
  'tags:rules': define(nothing, (): TagRule[] => listRules()),
  'tags:createRule': define(
    z.object({
      tagId: z.string().min(1),
      condition: tagRuleCondition,
      value: z.string(),
      enabled: z.boolean()
    }),
    ({ tagId, condition, value, enabled }): TagRule => createRule(tagId, condition, value, enabled)
  ),
  'tags:updateRule': define(
    z.object({
      id: z.string().min(1),
      tagId: z.string().min(1),
      condition: tagRuleCondition,
      value: z.string(),
      enabled: z.boolean()
    }),
    ({ id: ruleId, tagId, condition, value, enabled }): TagRule =>
      updateRule(ruleId, tagId, condition, value, enabled)
  ),
  'tags:deleteRule': define(id, ({ id: ruleId }) => {
    deleteRule(ruleId)
    recomputeAll()
    return true
  }),
  'tags:recompute': define(nothing, () => {
    recomputeAll()
    return true
  }),

  /* Поиск и разбор */
  'search:query': define(
    z.object({
      query: z.string(),
      selection: z
        .object({
          kind: z.array(searchHitKind).nullable().optional(),
          year: z.array(z.string()).nullable().optional(),
          personId: z.array(z.string()).nullable().optional(),
          tagId: z.array(z.string()).nullable().optional(),
          status: z.array(protocolStatus).nullable().optional()
        })
        .optional()
    }),
    ({ query, selection }): SearchResponse =>
      search(query, {
        kind: selection?.kind ?? null,
        year: selection?.year ?? null,
        personId: selection?.personId ?? null,
        tagId: selection?.tagId ?? null,
        status: selection?.status ?? null
      })
  ),
  'parse:decided': define(
    z.object({ text: z.string(), protocolDate: isoDate }),
    ({ text, protocolDate }): ParsedTask[] => parseDecided(text, protocolDate, listPeople())
  ),
  'parse:participants': define(
    z.object({ text: z.string() }),
    ({ text }): ParticipantSuggestion[] => suggestParticipants(text, listPeople())
  ),

  /* Справочники */
  'dict:meetingTypes': define(nothing, (): MeetingType[] => listMeetingTypes()),
  'dict:saveMeetingType': define(
    z.object({
      id: z.string().nullable(),
      name: z.string().min(1),
      genitive: z.string().min(1),
      code: z.string(),
      sortOrder: z.number().int()
    }),
    (input): MeetingType => saveMeetingType(input)
  ),
  'dict:deleteMeetingType': define(id, ({ id: typeId }) => {
    deleteMeetingType(typeId)
    return true
  }),
  'dict:templates': define(nothing, (): MeetingTemplate[] => listTemplates()),
  'dict:saveTemplate': define(
    z.object({
      id: z.string().nullable(),
      name: z.string().min(1),
      meetingTypeId: z.string().nullable(),
      agenda: z.array(z.string()),
      participants: z.array(z.object({ personId: z.string(), role: participantRole }))
    }),
    (input): MeetingTemplate => saveTemplate(input)
  ),
  'dict:deleteTemplate': define(id, ({ id: templateId }) => {
    deleteTemplate(templateId)
    return true
  }),

  /* История, вложения, выделения */
  'activity:list': define(id, ({ id: protocolId }): ActivityEntry[] => listActivity(protocolId)),
  'attachments:list': define(id, ({ id: protocolId }): Attachment[] => listAttachments(protocolId)),
  'attachments:add': define(id, async ({ id: protocolId }): Promise<Attachment | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Выберите файл вложения',
      properties: ['openFile']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return addAttachment(protocolId, result.filePaths[0])
  }),
  'attachments:delete': define(id, ({ id: attachmentId }) => {
    deleteAttachment(attachmentId)
    return true
  }),
  'attachments:reveal': define(id, ({ id: attachmentId }) => {
    const path = attachmentPath(attachmentId)
    if (!path) throw new Error('Файл вложения не найден')
    shell.showItemInFolder(path)
    return true
  }),

  'highlights:list': define(id, ({ id: protocolId }): Highlight[] => listHighlights(protocolId)),
  'highlights:create': define(
    z.object({
      protocolId: z.string().min(1),
      agendaItemId: z.string().nullable(),
      field: highlightField,
      startOffset: z.number().int().min(0),
      endOffset: z.number().int().min(0),
      quote: z.string(),
      color: labelColor,
      note: z.string(),
      author: z.string()
    }),
    (input): Highlight => createHighlight(input)
  ),
  'highlights:updateNote': define(
    z.object({ id: z.string().min(1), note: z.string(), color: labelColor }),
    ({ id: highlightId, note, color }): Highlight => updateHighlightNote(highlightId, note, color)
  ),
  'highlights:delete': define(id, ({ id: highlightId }) => {
    deleteHighlight(highlightId)
    return true
  }),

  /* Выгрузка в Word */
  'export:run': define(
    z.object({
      kind: z.enum(['protocol', 'extract', 'extract-batch', 'task-summary']),
      protocolId: z.string().nullable().optional(),
      personId: z.string().nullable().optional(),
      periodFrom: isoDate.nullable().optional(),
      periodTo: isoDate.nullable().optional(),
      dir: z.string().nullable().optional()
    }),
    (request): Promise<ExportedFile[]> => runExport(request)
  ),
  'export:defaultDir': define(nothing, (): string => defaultExportDir()),
  'export:chooseDir': define(nothing, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Куда сохранять документы',
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }),
  'export:reveal': define(z.object({ path: z.string().min(1) }), ({ path }) => {
    shell.showItemInFolder(path)
    return true
  }),

  /* Типовые формулировки */
  'phrases:suggest': define(
    z.object({ kind: phraseKind, prefix: z.string() }),
    ({ kind, prefix }): Phrase[] => suggestPhrases(kind, prefix)
  ),
  'phrases:list': define(nothing, (): Phrase[] => listPhrases()),
  'phrases:save': define(
    z.object({
      id: z.string().nullable(),
      text: z.string().min(1, 'формулировка не может быть пустой'),
      kind: phraseKind
    }),
    (input): Phrase => savePhrase(input)
  ),
  'phrases:delete': define(id, ({ id: phraseId }) => {
    deletePhrase(phraseId)
    return true
  }),
  'phrases:reset': define(nothing, (): number => resetPhrases()),

  /* Напоминания о сроках */
  'reminders:status': define(nothing, (): ReminderStatus => reminderStatus()),
  'reminders:openSystemSettings': define(nothing, (): Promise<boolean> =>
    openSystemNotificationSettings()
  ),

  /* Демонстрационные данные */
  'demo:load': define(nothing, (): DemoResult => {
    const result = loadDemoData()
    logActivity({
      entity: 'app',
      entityId: 'demo',
      action: 'Загружены демонстрационные данные',
      details: `протоколов: ${result.protocols}, поручений: ${result.tasks}`
    })
    return result
  }),

  /* Несохранённые правки редактора */
  'draft:put': define(
    z.object({ protocolId: z.string().min(1), payload: protocolInputSchema }),
    ({ protocolId, payload }): EditorDraft => putDraft(protocolId, payload)
  ),
  'draft:get': define(id, ({ id: protocolId }): DraftState => getDraft(protocolId)),
  'draft:drop': define(id, ({ id: protocolId }): boolean => dropDraft(protocolId)),

  /* Редакции протокола */
  'versions:list': define(id, ({ id: protocolId }): ProtocolVersion[] => listVersions(protocolId)),
  'versions:get': define(id, ({ id: versionId }): ProtocolVersionDetail => getVersion(versionId)),

  /* Отмена действия */
  'undo:last': define(nothing, (): UndoEntry | null => lastEntry()),
  'undo:apply': define(id, ({ id: entryId }): UndoResult => applyUndo(entryId)),
  'undo:drop': define(id, ({ id: entryId }): boolean => dropEntry(entryId)),

  /* Печать и PDF */
  'print:pdf': define(printRequestSchema, (request): Promise<ExportedFile> => printToPdf(request)),
  'print:dialog': define(printRequestSchema, (request): Promise<PrintDialogResult> =>
    printDialog(request)
  ),
  /**
   * Окно печати докладывает, что лист разложен по страницам и его можно
   * печатать. Из основного окна этот канал не вызывается никогда.
   */
  'print:ready': define(z.object({ token: z.string().min(1) }), ({ token }): boolean =>
    printReady(token)
  ),

  /* Резервные копии и перенос данных */
  'backup:list': define(nothing, (): BackupFile[] => listBackups(ctx().dataDir)),
  'backup:create': define(nothing, (): Promise<BackupFile> => createBackup(ctx().dataDir)),
  'backup:restore': define(nothing, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Выберите архив резервной копии',
      filters: [{ name: 'Архив копии', extensions: ['zip'] }],
      properties: ['openFile']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return restoreBackup(ctx().dataDir, result.filePaths[0])
  }),
  'data:exportJson': define(nothing, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Куда выгрузить файл данных',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return exportJson(result.filePaths[0]).path
  }),
  'data:importJson': define(nothing, async (): Promise<{ tables: number; rows: number } | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Выберите файл данных',
      filters: [{ name: 'Файл данных', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return importJson(result.filePaths[0])
  }),
  'data:wipe': define(
    z.object({ scope: z.enum(['protocols', 'all']) }),
    async ({ scope }): Promise<WipeResult | null> => {
      const everything = scope === 'all'
      const answer = await dialog.showMessageBox({
        type: 'warning',
        buttons: ['Удалить', 'Отмена'],
        defaultId: 1,
        cancelId: 1,
        title: 'Удаление данных',
        message: everything ? 'Удалить все данные?' : 'Удалить все протоколы и поручения?',
        detail: everything
          ? 'Будут удалены протоколы, поручения, люди, метки, виды совещаний и шаблоны. Реквизиты организации и настройки останутся. Перед удалением сохраняется резервная копия.'
          : 'Будут удалены протоколы со всем их содержимым и поручения. Справочник людей, метки и виды совещаний останутся. Перед удалением сохраняется резервная копия.'
      })
      if (answer.response !== 0) return null
      return wipeData(scope)
    }
  )
}
