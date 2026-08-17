import type { AppInfo, Bootstrap, Channel, NavigateEvent } from '@shared/channels'
import type {
  ActivityEntry,
  AppSettings,
  Attachment,
  BackupFile,
  DataDirInfo,
  DraftState,
  DuplicateCounts,
  DuplicateOptions,
  EditorDraft,
  ExportRequest,
  ExportedFile,
  Highlight,
  HighlightField,
  LabelColor,
  MeetingTemplate,
  MeetingType,
  ParsedTask,
  ParticipantRole,
  ParticipantSuggestion,
  Person,
  PersonCard,
  PersonInput,
  Phrase,
  PhraseKind,
  PrintDialogResult,
  PrintRequest,
  ProtocolFilter,
  ProtocolFull,
  ProtocolInput,
  ProtocolRow,
  ProtocolStatus,
  ProtocolVersion,
  ProtocolVersionDetail,
  ReminderStatus,
  SearchResponse,
  SearchSelection,
  Tag,
  TagRule,
  TagRuleCondition,
  Task,
  TaskFilter,
  TaskInput,
  TaskRow,
  TaskStatus,
  TodaySummary,
  UndoEntry,
  UndoResult,
  ValidationIssue,
  WipeResult,
  WipeScope
} from '@shared/types'

/**
 * Тонкая типизированная обёртка над мостом в main-процесс.
 * Ошибка приходит значением, здесь она превращается в исключение с текстом,
 * который можно показать пользователю как есть.
 */

export class ApiError extends Error {
  readonly hint: string

  constructor(message: string, hint: string) {
    super(message)
    this.name = 'ApiError'
    this.hint = hint
  }
}

async function call<T>(channel: Channel, payload?: unknown): Promise<T> {
  const result = await window.protokol.invoke(channel, payload)
  if (!result.ok) throw new ApiError(result.error, result.hint ?? '')
  return result.data as T
}

/**
 * Переход, о котором просит main: человек нажал на системное уведомление о
 * сроках. Данные так не приходят – только маршрут, содержимое экран читает сам.
 */
export function onNavigate(handler: (route: string) => void): () => void {
  return window.protokol.on('app:navigate', (payload) => {
    const route = (payload as NavigateEvent | null)?.route
    if (typeof route === 'string') handler(route)
  })
}

export const api = {
  info: () => call<AppInfo>('app:info'),
  bootstrap: () => call<Bootstrap>('app:bootstrap'),
  todaySummary: () => call<TodaySummary>('today:summary'),

  settings: {
    get: () => call<AppSettings>('settings:get'),
    save: (settings: AppSettings) => call<Bootstrap>('settings:save', settings),
    openDataDir: () => call<boolean>('settings:openDataDir'),
    moveDataDir: () => call<DataDirInfo | null>('settings:moveDataDir')
  },

  protocols: {
    list: (filter: ProtocolFilter = {}) => call<ProtocolRow[]>('protocols:list', filter),
    count: (filter: ProtocolFilter = {}) => call<number>('protocols:count', filter),
    get: (id: string) => call<ProtocolFull | null>('protocols:get', { id }),
    create: (input: ProtocolInput) => call<string>('protocols:create', input),
    save: (id: string, input: ProtocolInput) => call<string[]>('protocols:save', { id, input }),
    validate: (id: string) => call<ValidationIssue[]>('protocols:validate', { id }),
    duplicateCounts: (id: string) => call<DuplicateCounts>('protocols:duplicateCounts', { id }),
    duplicate: (id: string, options: DuplicateOptions) =>
      call<string>('protocols:duplicate', { id, options }),
    /** ignoredIssues – замечания, с которыми подписали всё равно. */
    setStatus: (id: string, status: ProtocolStatus, ignoredIssues?: string[]) =>
      call<ProtocolFull>('protocols:setStatus', { id, status, ignoredIssues }),
    remove: (id: string) => call<boolean>('protocols:delete', { id }),
    nextNumber: (meetingTypeId: string | null, date: string) =>
      call<string>('protocols:nextNumber', { meetingTypeId, date }),
    bulkTag: (ids: string[], tagId: string, applied: boolean) =>
      call<boolean>('protocols:bulkTag', { ids, tagId, applied }),
    bulkStatus: (ids: string[], status: ProtocolStatus) =>
      call<boolean>('protocols:bulkStatus', { ids, status }),
    deleteMany: (ids: string[]) => call<number>('protocols:deleteMany', { ids })
  },

  people: {
    list: () => call<Person[]>('people:list'),
    get: (id: string) => call<Person | null>('people:get', { id }),
    card: (id: string) => call<PersonCard>('people:card', { id }),
    create: (input: PersonInput) => call<Person>('people:create', input),
    update: (id: string, input: PersonInput) => call<Person>('people:update', { id, input }),
    remove: (id: string) => call<boolean>('people:delete', { id }),
    merge: (keepId: string, mergeId: string) => call<Person>('people:merge', { keepId, mergeId }),
    suggest: (query: string) => call<Person[]>('people:suggest', { query }),
    positions: () => call<{ id: string; name: string }[]>('positions:list')
  },

  tasks: {
    list: (filter: TaskFilter = {}) => call<TaskRow[]>('tasks:list', filter),
    create: (input: TaskInput) => call<Task>('tasks:create', input),
    update: (id: string, input: TaskInput) => call<Task>('tasks:update', { id, input }),
    setStatus: (id: string, status: TaskStatus, result?: string) =>
      call<Task>('tasks:setStatus', { id, status, result }),
    remove: (id: string) => call<boolean>('tasks:delete', { id }),
    transfer: (id: string, targetProtocolId: string, dueDate: string | null) =>
      call<Task>('tasks:transfer', { id, targetProtocolId, dueDate }),
    setTag: (taskId: string, tagId: string, applied: boolean) =>
      call<boolean>('tasks:setTag', { taskId, tagId, applied })
  },

  tags: {
    list: () => call<Tag[]>('tags:list'),
    create: (name: string, color: LabelColor, description: string) =>
      call<Tag>('tags:create', { name, color, description }),
    update: (id: string, name: string, color: LabelColor, description: string) =>
      call<Tag>('tags:update', { id, name, color, description }),
    remove: (id: string) => call<boolean>('tags:delete', { id }),
    setOnProtocol: (protocolId: string, tagId: string, applied: boolean) =>
      call<boolean>('tags:setOnProtocol', { protocolId, tagId, applied }),
    rules: () => call<TagRule[]>('tags:rules'),
    createRule: (tagId: string, condition: TagRuleCondition, value: string, enabled: boolean) =>
      call<TagRule>('tags:createRule', { tagId, condition, value, enabled }),
    updateRule: (
      id: string,
      tagId: string,
      condition: TagRuleCondition,
      value: string,
      enabled: boolean
    ) => call<TagRule>('tags:updateRule', { id, tagId, condition, value, enabled }),
    removeRule: (id: string) => call<boolean>('tags:deleteRule', { id }),
    recompute: () => call<boolean>('tags:recompute')
  },

  search: (query: string, selection: SearchSelection = {}) =>
    call<SearchResponse>('search:query', { query, selection }),

  parseDecided: (text: string, protocolDate: string) =>
    call<ParsedTask[]>('parse:decided', { text, protocolDate }),

  parseParticipants: (text: string) =>
    call<ParticipantSuggestion[]>('parse:participants', { text }),

  dict: {
    meetingTypes: () => call<MeetingType[]>('dict:meetingTypes'),
    saveMeetingType: (input: {
      id: string | null
      name: string
      genitive: string
      code: string
      sortOrder: number
    }) => call<MeetingType>('dict:saveMeetingType', input),
    removeMeetingType: (id: string) => call<boolean>('dict:deleteMeetingType', { id }),
    templates: () => call<MeetingTemplate[]>('dict:templates'),
    saveTemplate: (input: {
      id: string | null
      name: string
      meetingTypeId: string | null
      agenda: string[]
      participants: { personId: string; role: ParticipantRole }[]
    }) => call<MeetingTemplate>('dict:saveTemplate', input),
    removeTemplate: (id: string) => call<boolean>('dict:deleteTemplate', { id })
  },

  activity: (protocolId: string) => call<ActivityEntry[]>('activity:list', { id: protocolId }),

  attachments: {
    list: (protocolId: string) => call<Attachment[]>('attachments:list', { id: protocolId }),
    add: (protocolId: string) => call<Attachment | null>('attachments:add', { id: protocolId }),
    remove: (id: string) => call<boolean>('attachments:delete', { id }),
    reveal: (id: string) => call<boolean>('attachments:reveal', { id })
  },

  highlights: {
    list: (protocolId: string) => call<Highlight[]>('highlights:list', { id: protocolId }),
    create: (input: {
      protocolId: string
      agendaItemId: string | null
      field: HighlightField
      startOffset: number
      endOffset: number
      quote: string
      color: LabelColor
      note: string
      author: string
    }) => call<Highlight>('highlights:create', input),
    updateNote: (id: string, note: string, color: LabelColor) =>
      call<Highlight>('highlights:updateNote', { id, note, color }),
    remove: (id: string) => call<boolean>('highlights:delete', { id })
  },

  exportDocs: {
    run: (request: ExportRequest) => call<ExportedFile[]>('export:run', request),
    defaultDir: () => call<string>('export:defaultDir'),
    chooseDir: () => call<string | null>('export:chooseDir'),
    reveal: (path: string) => call<boolean>('export:reveal', { path })
  },

  demo: {
    load: () => call<{ protocols: number; tasks: number; people: number }>('demo:load')
  },

  phrases: {
    suggest: (kind: PhraseKind, prefix: string) =>
      call<Phrase[]>('phrases:suggest', { kind, prefix }),
    list: () => call<Phrase[]>('phrases:list'),
    save: (input: { id: string | null; text: string; kind: PhraseKind }) =>
      call<Phrase>('phrases:save', input),
    remove: (id: string) => call<boolean>('phrases:delete', { id }),
    reset: () => call<number>('phrases:reset')
  },

  reminders: {
    status: () => call<ReminderStatus>('reminders:status'),
    openSystemSettings: () => call<boolean>('reminders:openSystemSettings')
  },

  drafts: {
    put: (protocolId: string, payload: ProtocolInput) =>
      call<EditorDraft>('draft:put', { protocolId, payload }),
    get: (protocolId: string) => call<DraftState>('draft:get', { id: protocolId }),
    drop: (protocolId: string) => call<boolean>('draft:drop', { id: protocolId })
  },

  versions: {
    list: (protocolId: string) => call<ProtocolVersion[]>('versions:list', { id: protocolId }),
    get: (versionId: string) => call<ProtocolVersionDetail>('versions:get', { id: versionId })
  },

  undo: {
    last: () => call<UndoEntry | null>('undo:last'),
    apply: (id: string) => call<UndoResult>('undo:apply', { id }),
    drop: (id: string) => call<boolean>('undo:drop', { id })
  },

  print: {
    pdf: (request: PrintRequest) => call<ExportedFile>('print:pdf', request),
    dialog: (request: PrintRequest) => call<PrintDialogResult>('print:dialog', request),
    /** Вызывается только из скрытого окна печати. */
    ready: (token: string) => call<boolean>('print:ready', { token })
  },

  backup: {
    list: () => call<BackupFile[]>('backup:list'),
    create: () => call<BackupFile>('backup:create'),
    restore: () => call<string | null>('backup:restore'),
    exportJson: () => call<string | null>('data:exportJson'),
    importJson: () => call<{ tables: number; rows: number } | null>('data:importJson'),
    wipe: (scope: WipeScope) => call<WipeResult | null>('data:wipe', { scope })
  }
}
