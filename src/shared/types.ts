/**
 * Общие типы. Импортируются и main-, и preload-, и renderer-процессом.
 * Здесь не должно быть ничего, что тянет за собой node или dom.
 */

/** Результат вызова через IPC. Ошибка возвращается значением, а не исключением. */
export type IpcOk<T> = { ok: true; data: T }
export type IpcFail = {
  ok: false
  /** Что произошло – деловым языком, показывается пользователю. */
  error: string
  /** Что делать дальше. Показывается второй строкой. */
  hint?: string
}
export type IpcResult<T> = IpcOk<T> | IpcFail

export type Theme = 'light' | 'dark' | 'system'

export type ProtocolStatus = 'draft' | 'signed' | 'archived'
export type TaskStatus = 'new' | 'in_progress' | 'done' | 'cancelled'

/** Цвет метки – только один из восьми, номер соответствует токену --l1…--l8. */
export type LabelColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

/** Роль человека в протоколе. */
export type ParticipantRole = 'chair' | 'secretary' | 'present' | 'invited' | 'absent'

export const PROTOCOL_STATUS_LABEL: Record<ProtocolStatus, string> = {
  draft: 'черновик',
  signed: 'подписан',
  archived: 'в архиве'
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  new: 'новое',
  in_progress: 'в работе',
  done: 'выполнено',
  cancelled: 'отменено'
}

/* ── Справочники ─────────────────────────────────────────────────────────── */

export interface Person {
  id: string
  lastName: string
  firstName: string
  middleName: string
  positionId: string | null
  /** Название должности из справочника. */
  position: string
  email: string
  phone: string
  active: boolean
}

export interface PersonInput {
  lastName: string
  firstName: string
  middleName: string
  position: string
  email: string
  phone: string
  active: boolean
}

export interface MeetingType {
  id: string
  /** «Совещание у генерального директора» – именительный, для списков. */
  name: string
  /** «совещания у генерального директора» – родительный, для листа. */
  genitive: string
  /** Буквенная часть номера: ГД, ЗК, ОТ. */
  code: string
  sortOrder: number
}

export interface Organization {
  fullName: string
  shortName: string
  city: string
}

/* ── Протокол ────────────────────────────────────────────────────────────── */

export interface Participant {
  id: string
  personId: string | null
  role: ParticipantRole
  /** Снимок имени в виде «И.О. Фамилия». */
  name: string
  /** Снимок должности на момент совещания. */
  position: string
  /** Причина отсутствия – только у роли absent. */
  note: string
  sortOrder: number
}

/** Ссылка на человека со снимком имени в виде «И.О. Фамилия». */
export interface PersonRef {
  personId: string | null
  name: string
}

/** Выступивший по вопросу: имя и его собственная реплика. */
export interface SpokePerson extends PersonRef {
  /** Что сказал именно этот человек. Пусто – реплика в общем тексте блока. */
  text: string
}

export interface AgendaItem {
  id: string
  position: number
  title: string
  /** Докладчики по вопросу. Их может быть несколько. */
  speakers: PersonRef[]
  listened: string
  /** Общий текст ВЫСТУПИЛИ – то, что не привязано к конкретному человеку. */
  spoke: string
  spokePeople: SpokePerson[]
  decided: string
}

export interface Task {
  id: string
  protocolId: string
  agendaItemId: string | null
  itemNumber: string
  assigneeId: string | null
  assigneeName: string
  text: string
  dueDate: string | null
  status: TaskStatus
  result: string
  doneAt: string | null
  sourceTaskId: string | null
}

export interface Protocol {
  id: string
  number: string
  date: string
  meetingTypeId: string | null
  meetingTypeName: string
  meetingTypeGenitive: string
  orgFullName: string
  orgShortName: string
  city: string
  status: ProtocolStatus
  signedAt: string | null
  templateId: string | null
  createdAt: string
  updatedAt: string
}

export interface ProtocolFull extends Protocol {
  participants: Participant[]
  agenda: AgendaItem[]
  tasks: Task[]
  tags: AppliedTag[]
}

export interface ParticipantInput {
  personId: string | null
  role: ParticipantRole
  name: string
  position: string
  note: string
}

export interface AgendaItemInput {
  /** Пусто у только что добавленного вопроса. */
  id: string | null
  title: string
  speakers: PersonRef[]
  listened: string
  spoke: string
  spokePeople: SpokePerson[]
  decided: string
}

export interface ProtocolInput {
  number: string
  date: string
  meetingTypeId: string | null
  orgFullName: string
  orgShortName: string
  city: string
  templateId: string | null
  participants: ParticipantInput[]
  agenda: AgendaItemInput[]
}

export interface TaskInput {
  protocolId: string
  agendaItemId: string | null
  itemNumber: string
  assigneeId: string | null
  assigneeName: string
  text: string
  dueDate: string | null
  status: TaskStatus
  result: string
}

/** Строка таблицы протоколов. Считается одним запросом, без дозагрузки. */
export interface ProtocolRow {
  id: string
  number: string
  date: string
  meetingTypeName: string
  chair: string
  taskCount: number
  status: ProtocolStatus
  tags: AppliedTag[]
}

/* ── Метки ───────────────────────────────────────────────────────────────── */

export interface Tag {
  id: string
  name: string
  color: LabelColor
  description: string
  /** Сколько объектов помечено: протоколов и поручений. */
  protocolCount: number
  taskCount: number
}

export interface AppliedTag {
  id: string
  name: string
  color: LabelColor
  /** Метка поставлена правилом – вручную её не снять. */
  auto: boolean
}

export type TagRuleCondition =
  'has_overdue_task' | 'all_tasks_done' | 'no_tasks' | 'meeting_type_is' | 'text_contains'

export const TAG_RULE_LABEL: Record<TagRuleCondition, string> = {
  has_overdue_task: 'есть просроченное поручение',
  all_tasks_done: 'все поручения выполнены',
  no_tasks: 'нет поручений',
  meeting_type_is: 'вид совещания равен',
  text_contains: 'в тексте встречается слово'
}

export interface TagRule {
  id: string
  tagId: string
  condition: TagRuleCondition
  value: string
  enabled: boolean
  /** Сколько протоколов сейчас попадает под правило. */
  matchCount: number
}

/* ── Выделения, вложения, история ────────────────────────────────────────── */

export type HighlightField = 'title' | 'listened' | 'spoke' | 'decided'

export interface Highlight {
  id: string
  protocolId: string
  agendaItemId: string | null
  field: HighlightField
  startOffset: number
  endOffset: number
  quote: string
  color: LabelColor
  note: string
  author: string
  createdAt: string
}

export interface Attachment {
  id: string
  protocolId: string
  fileName: string
  storedName: string
  size: number
  addedAt: string
}

export interface ActivityEntry {
  id: string
  entity: string
  entityId: string
  protocolId: string | null
  action: string
  details: string
  at: string
}

/* ── Шаблоны совещаний ───────────────────────────────────────────────────── */

export interface TemplateParticipant {
  personId: string
  role: ParticipantRole
  name: string
  position: string
  sortOrder: number
}

export interface MeetingTemplate {
  id: string
  name: string
  meetingTypeId: string | null
  agenda: string[]
  participants: TemplateParticipant[]
}

/* ── Типовые формулировки ────────────────────────────────────────────────── */

/** В каком поле подсказывается формулировка. */
export type PhraseKind = 'listened' | 'decided' | 'task'

export const PHRASE_KIND_LABEL: Record<PhraseKind, string> = {
  listened: 'СЛУШАЛИ',
  decided: 'РЕШИЛИ',
  task: 'Поручение'
}

export interface Phrase {
  id: string
  text: string
  kind: PhraseKind
  /** Сколько раз формулировка встретилась в базе. Начальный набор – ноль. */
  uses: number
}

/* ── Вставка списка участников ───────────────────────────────────────────── */

/** Одна строка вставленного списка после разбора. */
export interface ParsedParticipantLine {
  /** Исходная строка как её вставили. */
  source: string
  lastName: string
  /** Полное имя, если оно было написано целиком. */
  firstName: string
  middleName: string
  /** Буквы инициалов, если имя дано инициалами: ['И', 'И']. */
  initials: string[]
  position: string
  /** Разобрать строку не удалось – здесь сказано, что именно не так. */
  problem: string
}

/** Строка списка вместе с тем, что нашлось в справочнике. */
export interface ParticipantSuggestion {
  line: ParsedParticipantLine
  /** Люди, подходящие под фамилию и инициалы. Больше одного – выбор за человеком. */
  candidates: Person[]
  /** Единственный подходящий – его и предлагаем добавить. */
  personId: string | null
}

/* ── Настройки ───────────────────────────────────────────────────────────── */

export interface DocumentFormat {
  font: string
  /** Кегль в пунктах. */
  size: number
  margins: { left: number; right: number; top: number; bottom: number }
}

/** Масштаб интерфейса в процентах. */
export type UiScale = 90 | 100 | 110 | 125

export type UiDensity = 'normal' | 'compact'

export interface UiSettings {
  scale: UiScale
  density: UiDensity
  /** Отдельный набор значений токенов, а не фильтр поверх интерфейса. */
  highContrast: boolean
}

/** За сколько дней до срока предупреждать. */
export type ReminderDays = 1 | 3 | 7

export interface ReminderSettings {
  enabled: boolean
  daysAhead: ReminderDays
  /** Время показа в формате ЧЧ:ММ. Раньше него напоминание не появится. */
  time: string
  /** Не повторять в тот же день, даже если приложение перезапускали. */
  onceADay: boolean
}

export interface AppSettings {
  organization: Organization
  theme: Theme
  document: DocumentFormat
  /** Шаблон номера: {номер}/{вид}. */
  numbering: string
  /** Папка выгрузки по умолчанию. Пусто – data/exports. */
  exportDir: string
  reminders: ReminderSettings
  ui: UiSettings
}

/** Что система умеет с уведомлениями – для экрана настроек. */
export interface ReminderStatus {
  /** Notification.isSupported() в этой системе. */
  supported: boolean
  platform: NodeJS.Platform
  /** Систему можно открыть на разделе уведомлений. */
  systemSettingsAvailable: boolean
  /** Когда напоминание показывалось в последний раз, YYYY-MM-DD. */
  lastShownDate: string | null
}

export interface DataDirInfo {
  dir: string
  source: 'env' | 'settings' | 'exe' | 'userData'
  /** Ветки, которые не подошли, и почему. */
  skipped: { source: string; dir: string; reason: string }[]
}

/* ── Поручения: фильтры и сводки ─────────────────────────────────────────── */

export interface TaskFilter {
  assigneeId?: string | null
  dueFrom?: string | null
  dueTo?: string | null
  status?: TaskStatus[] | null
  tagId?: string | null
  protocolId?: string | null
  onlyOverdue?: boolean
}

/** Поручение вместе с тем, что нужно показать в списке. */
export interface TaskRow extends Task {
  protocolNumber: string
  protocolDate: string
  tags: AppliedTag[]
  overdue: boolean
}

export interface ProtocolFilter {
  dateFrom?: string | null
  dateTo?: string | null
  meetingTypeId?: string | null
  participantId?: string | null
  tagId?: string | null
  status?: ProtocolStatus[] | null
  query?: string | null
  sort?: {
    column: 'number' | 'date' | 'meetingType' | 'chair' | 'taskCount' | 'status'
    direction: 'asc' | 'desc'
  } | null
  limit?: number
  offset?: number
}

export interface TodaySummary {
  overdue: number
  dueThisWeek: number
  drafts: number
  total: number
  upcoming: TaskRow[]
  recent: ProtocolRow[]
  /** Реквизиты организации ещё не заполнены – первый запуск. */
  needsSetup: boolean
  /** Прошлый запуск завершился аварийно. */
  crashedLastRun: boolean
  /** Протоколы с несохранёнными правками – их можно восстановить. */
  pendingDrafts: PendingDraft[]
}

export interface PersonCard {
  person: Person
  protocols: { id: string; number: string; date: string; meetingTypeName: string }[]
  tasks: TaskRow[]
  /** Сколько поручений выполнено в срок и сколько всего завершено. */
  doneInTime: number
  doneTotal: number
}

/* ── Поиск ───────────────────────────────────────────────────────────────── */

export type SearchHitKind =
  'title' | 'listened' | 'spoke' | 'decided' | 'task' | 'person' | 'number' | 'tag'

export const SEARCH_HIT_LABEL: Record<SearchHitKind, string> = {
  title: 'в заголовке вопроса',
  listened: 'в СЛУШАЛИ',
  spoke: 'в ВЫСТУПИЛИ',
  decided: 'в РЕШИЛИ',
  task: 'в поручении',
  person: 'в участниках',
  number: 'в номере протокола',
  tag: 'в метке'
}

export interface SearchHit {
  protocolId: string
  protocolNumber: string
  protocolDate: string
  meetingTypeName: string
  kind: SearchHitKind
  /** Фрагмент с разметкой совпадения: [[ и ]] вокруг найденного. */
  snippet: string
  score: number
}

export interface SearchFacet {
  key: string
  label: string
  count: number
}

export interface SearchFacets {
  kind: SearchFacet[]
  year: SearchFacet[]
  person: SearchFacet[]
  tag: SearchFacet[]
  status: SearchFacet[]
}

export interface SearchSelection {
  kind?: SearchHitKind[] | null
  year?: string[] | null
  personId?: string[] | null
  tagId?: string[] | null
  status?: ProtocolStatus[] | null
}

export interface SearchResponse {
  hits: SearchHit[]
  facets: SearchFacets
  totalHits: number
  totalProtocols: number
}

/* ── Разбор РЕШИЛИ ───────────────────────────────────────────────────────── */

export interface ParsedTask {
  /** Номер пункта в блоке РЕШИЛИ, если он был нумерованным. */
  itemNumber: string
  text: string
  assigneeId: string | null
  assigneeName: string
  dueDate: string | null
  /** Исполнитель не опознан или опознан неоднозначно. */
  needsReview: boolean
  /** Что именно осталось неясным. */
  reviewReason: string
}

/* ── Выгрузка ────────────────────────────────────────────────────────────── */

export type ExportKind = 'protocol' | 'extract' | 'extract-batch' | 'task-summary'

export interface ExportRequest {
  kind: ExportKind
  protocolId?: string | null
  personId?: string | null
  periodFrom?: string | null
  periodTo?: string | null
  dir?: string | null
}

export interface ExportedFile {
  path: string
  name: string
  size: number
}

/* ── Печать и PDF ────────────────────────────────────────────────────────── */

/**
 * Что печатаем. Три вида документа, те же, что уходят в Word: протокол
 * целиком, выписка одному участнику, сводка поручений.
 */
export type PrintKind = 'protocol' | 'extract' | 'tasks'

export interface PrintRequest {
  kind: PrintKind
  protocolId?: string | null
  personId?: string | null
  periodFrom?: string | null
  periodTo?: string | null
  /** Куда положить PDF. Пусто – папка выгрузки по умолчанию. */
  dir?: string | null
}

/** Итог системной печати. Отказ от печати – это не ошибка. */
export interface PrintDialogResult {
  printed: boolean
  /** Причина, если принтер вернул отказ. Пусто, когда печать отменил человек. */
  reason: string
}

/* ── Создание по образцу ─────────────────────────────────────────────────── */

export interface DuplicateOptions {
  /** Состав – с актуальными должностями из справочника. */
  participants: boolean
  /** Заголовки вопросов повестки. */
  agendaTitles: boolean
  /** Тексты СЛУШАЛИ и РЕШИЛИ. По умолчанию новый протокол начинается пустым. */
  agendaTexts: boolean
  /** Вопросы «О ходе исполнения поручения ...» по невыполненным поручениям. */
  openTasks: boolean
}

/** Сколько чего есть в образце – показывается в диалоге до создания. */
export interface DuplicateCounts {
  participants: number
  agenda: number
  openTasks: number
}

/* ── Несохранённые правки ────────────────────────────────────────────────── */

export interface EditorDraft {
  protocolId: string
  payload: ProtocolInput
  updatedAt: string
}

export interface DraftState {
  draft: EditorDraft | null
  /** Черновик новее того, что записано в протоколе: есть что восстанавливать. */
  newer: boolean
}

/** Протокол, у которого остались несохранённые правки. */
export interface PendingDraft {
  protocolId: string
  number: string
  date: string
  updatedAt: string
}

/* ── Редакции протокола ──────────────────────────────────────────────────── */

/** Почему снят снимок: подписали или вернули в черновик. */
export type VersionReason = 'signed' | 'reverted'

export const VERSION_REASON_LABEL: Record<VersionReason, string> = {
  signed: 'подписан',
  reverted: 'возвращён в черновик'
}

export interface ProtocolVersion {
  id: string
  protocolId: string
  /** Порядковый номер редакции внутри протокола, начиная с 1. */
  version: number
  createdAt: string
  reason: VersionReason
}

export interface ProtocolVersionDetail {
  version: ProtocolVersion
  /** Протокол в том виде, в каком он был в этой редакции. */
  snapshot: ProtocolFull
  /** Чем редакция отличается от того, что в протоколе сейчас. */
  differences: string[]
}

/* ── Проверка перед подписанием ──────────────────────────────────────────── */

/**
 * Ошибка мешает документу быть протоколом по ГОСТ, предупреждение – повод
 * посмотреть ещё раз. Подписать можно и с тем, и с другим, но осознанно.
 */
export type ValidationLevel = 'error' | 'warning'

export type ValidationCode =
  | 'no-chair'
  | 'no-secretary'
  | 'no-participants'
  | 'no-agenda'
  | 'empty-decided'
  | 'task-no-assignee'
  | 'task-no-due'
  | 'task-due-before-protocol'
  | 'number-taken'
  | 'future-date'
  | 'no-organization'

export interface ValidationIssue {
  level: ValidationLevel
  code: ValidationCode
  /** Что не так – готовая фраза для списка замечаний. */
  text: string
  /**
   * Куда вести в редакторе: значение атрибута data-anchor у нужного поля.
   * Вид «agenda:<id>:decided» или «task:<id>» – у поля внутри вопроса.
   */
  anchor: string
}

/* ── Отмена действия ─────────────────────────────────────────────────────── */

/**
 * Что можно вернуть. Подписание и возврат в черновик сюда не входят: это
 * события, они пишутся в историю изменений, а не откатываются.
 */
export type UndoKind = 'protocol' | 'agenda-item' | 'participant' | 'task' | 'tag' | 'people-merge'

/** Как называется отменяемое действие. Род слова разный, отсюда две формы. */
export const UNDO_LABEL: Record<UndoKind, { done: string; undone: string }> = {
  protocol: { done: 'удалён', undone: 'возвращён' },
  'agenda-item': { done: 'удалён', undone: 'возвращён' },
  participant: { done: 'удалён', undone: 'возвращён' },
  task: { done: 'удалено', undone: 'возвращено' },
  tag: { done: 'удалена', undone: 'возвращена' },
  'people-merge': { done: 'выполнено', undone: 'отменено' }
}

export interface UndoEntry {
  id: string
  kind: UndoKind
  /** Как назвать это человеку: «Протокол № 5/ГД от 12.03.2026». */
  title: string
  createdAt: string
}

export interface UndoResult {
  kind: UndoKind
  title: string
  /**
   * Запись вернулась под новым идентификатором: старый успел занять кто-то
   * другой. Об этом говорится прямо, чтобы ссылки на неё не искали молча.
   */
  renamed: boolean
}

/* ── Резервные копии ─────────────────────────────────────────────────────── */

export interface BackupFile {
  path: string
  name: string
  size: number
  createdAt: string
}

/* ── Удаление данных ─────────────────────────────────────────────────────── */

/**
 * protocols – протоколы и поручения, справочники остаются;
 * all – ещё и люди, метки, виды совещаний, шаблоны.
 * Реквизиты организации и настройки не удаляются никогда.
 */
export type WipeScope = 'protocols' | 'all'

export interface WipeResult {
  /** Копия, сделанная перед удалением. */
  backupPath: string
  removed: { protocols: number; tasks: number; people: number; tags: number }
}
