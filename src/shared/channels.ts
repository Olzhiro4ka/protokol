import type { AppSettings, DataDirInfo, MeetingType, Tag } from './types'

/**
 * Белый список IPC-каналов. Единственный источник истины: preload пропускает
 * только эти строки, main регистрирует обработчики только для них и падает
 * при запуске, если какой-то канал остался без обработчика.
 */
export const CHANNELS = [
  'app:info',
  'app:bootstrap',
  'today:summary',

  'settings:get',
  'settings:save',
  'settings:openDataDir',
  'settings:moveDataDir',

  'protocols:list',
  'protocols:count',
  'protocols:get',
  'protocols:create',
  'protocols:save',
  'protocols:setStatus',
  'protocols:delete',
  'protocols:duplicate',
  'protocols:duplicateCounts',
  'protocols:validate',
  'protocols:nextNumber',
  'protocols:bulkTag',
  'protocols:bulkStatus',
  'protocols:deleteMany',

  'people:list',
  'people:get',
  'people:card',
  'people:create',
  'people:update',
  'people:delete',
  'people:merge',
  'people:suggest',
  'positions:list',

  'tasks:list',
  'tasks:create',
  'tasks:update',
  'tasks:setStatus',
  'tasks:delete',
  'tasks:transfer',
  'tasks:setTag',

  'tags:list',
  'tags:create',
  'tags:update',
  'tags:delete',
  'tags:setOnProtocol',
  'tags:rules',
  'tags:createRule',
  'tags:updateRule',
  'tags:deleteRule',
  'tags:recompute',

  'search:query',
  'parse:decided',
  'parse:participants',

  'dict:meetingTypes',
  'dict:saveMeetingType',
  'dict:deleteMeetingType',
  'dict:templates',
  'dict:saveTemplate',
  'dict:deleteTemplate',

  'activity:list',
  'attachments:list',
  'attachments:add',
  'attachments:delete',
  'attachments:reveal',

  'highlights:list',
  'highlights:create',
  'highlights:updateNote',
  'highlights:delete',

  'export:run',
  'export:defaultDir',
  'export:chooseDir',
  'export:reveal',

  'print:pdf',
  'print:dialog',
  'print:ready',

  'demo:load',

  'phrases:suggest',
  'phrases:list',
  'phrases:save',
  'phrases:delete',
  'phrases:reset',

  'reminders:status',
  'reminders:openSystemSettings',

  'draft:put',
  'draft:get',
  'draft:drop',

  'versions:list',
  'versions:get',

  'undo:last',
  'undo:apply',
  'undo:drop',

  'backup:list',
  'backup:create',
  'backup:restore',
  'data:exportJson',
  'data:importJson',
  'data:wipe'
] as const

export type Channel = (typeof CHANNELS)[number]

const allowed = new Set<string>(CHANNELS)

export function isChannel(value: string): value is Channel {
  return allowed.has(value)
}

/**
 * Обратное направление: main сообщает окну о том, что случилось без его
 * участия. Список тоже белый и тоже единственный. Данные так не передаются –
 * только повод перейти на экран, за содержимым окно сходит само.
 */
export const EVENTS = ['app:navigate'] as const

export type Event = (typeof EVENTS)[number]

const allowedEvents = new Set<string>(EVENTS)

export function isEvent(value: string): value is Event {
  return allowedEvents.has(value)
}

/** Куда перейти по нажатию на системное уведомление. */
export interface NavigateEvent {
  route: string
}

/** Сведения о приложении для экрана настроек. */
export interface AppInfo {
  version: string
  platform: NodeJS.Platform
  electron: string
}

/** Всё, что оболочке нужно знать сразу после запуска. */
export interface Bootstrap {
  settings: AppSettings
  dataDir: DataDirInfo
  counts: { protocols: number; tasks: number; people: number; labels: number }
  meetingTypes: MeetingType[]
  tags: Tag[]
  needsSetup: boolean
}
