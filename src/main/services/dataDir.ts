import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Определение рабочей папки. Порядок жёстко задан правилами проекта:
 *
 *   1. переменная окружения PROTOKOL_DATA_DIR;
 *   2. путь, сохранённый пользователем в настройках;
 *   3. папка data рядом с исполняемым файлом;
 *   4. app.getPath('userData')/data как запасной вариант.
 *
 * Проверка на запись выполняется настоящей записью и удалением временного
 * файла: флагам прав доверять нельзя, особенно на macOS внутри /Applications.
 */

export type DataDirSource = 'env' | 'settings' | 'exe' | 'userData'

export interface DataDirDecision {
  dir: string
  source: DataDirSource
  /**
   * Ветки, которые не подошли, и почему. Показывается в настройках, чтобы
   * пользователь понимал, отчего данные лежат не рядом с программой.
   */
  skipped: { source: DataDirSource; dir: string; reason: string }[]
}

export interface DataDirInput {
  /** Значение PROTOKOL_DATA_DIR, если задано. */
  env?: string | undefined
  /** Путь, выбранный пользователем ранее. */
  saved?: string | undefined
  /** Папка программы: рядом с exe в Windows, рядом с .app в macOS. */
  exeDir: string
  /**
   * Причина, по которой папку программы использовать нельзя, даже если туда
   * пишется. Так отсекается /Applications: система разрешает туда писать, но
   * данные там переживут не каждое обновление и не каждую проверку подписи.
   */
  exeSkipReason?: string | undefined
  /** app.getPath('userData'). */
  userDataDir: string
  /** Проверка «сюда можно писать». Подменяется в тестах. */
  probe: (dir: string) => true | string
}

/**
 * Папка программы по пути исполняемого файла.
 *
 * В macOS исполняемый файл лежит внутри бандла, в Contents/MacOS. Класть
 * данные туда нельзя ни при каких условиях: это ломает подпись приложения, и
 * при переустановке всё пропадает вместе с бандлом. Папкой программы там
 * считается каталог, в котором лежит сам .app.
 */
export function programDirForExe(exePath: string, platform: NodeJS.Platform): string {
  const parts = exePath.split('/')
  if (platform === 'darwin') {
    const bundle = parts.findIndex((part) => part.endsWith('.app'))
    if (bundle > 0) return parts.slice(0, bundle).join('/') || '/'
  }
  return exePath.slice(0, Math.max(exePath.lastIndexOf('/'), 0)) || '/'
}

/**
 * Каталоги, рядом с которыми данные не хранятся. Приложение, установленное
 * в /Applications, обязано писать в userData: так его видит система, так же
 * ведут себя все остальные программы, и переустановка ничего не уносит.
 */
export function programDirRefusal(dir: string, platform: NodeJS.Platform): string | undefined {
  if (platform !== 'darwin') return undefined
  if (dir === '/Applications' || dir.startsWith('/Applications/')) {
    return 'приложение установлено в /Applications, данные там не хранятся'
  }
  if (/^\/Users\/[^/]+\/Applications(\/|$)/.test(dir)) {
    return 'приложение установлено в папку «Программы» пользователя, данные там не хранятся'
  }
  return undefined
}

/** Имя папки данных внутри каталога программы и внутри userData. */
export const DATA_DIR_NAME = 'data'

/**
 * Настоящая проверка на запись: создаём папку, пишем файл, читаем, удаляем.
 * Возвращает true либо причину отказа деловым языком.
 */
export function probeWritable(dir: string): true | string {
  const marker = join(dir, `.protokol-probe-${randomBytes(6).toString('hex')}`)
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(marker, 'проверка записи', 'utf8')
    const read = readFileSync(marker, 'utf8')
    rmSync(marker, { force: true })
    if (read !== 'проверка записи') return 'файл записался неверно'
    return true
  } catch (error) {
    try {
      rmSync(marker, { force: true })
    } catch {
      // Убрать не удалось – не страшно, папка всё равно не подходит.
    }
    return error instanceof Error ? error.message : String(error)
  }
}

export function resolveDataDir(input: DataDirInput): DataDirDecision {
  const skipped: DataDirDecision['skipped'] = []

  const candidates: { source: DataDirSource; dir: string | undefined }[] = [
    { source: 'env', dir: input.env?.trim() || undefined },
    { source: 'settings', dir: input.saved?.trim() || undefined },
    { source: 'exe', dir: join(input.exeDir, DATA_DIR_NAME) },
    { source: 'userData', dir: join(input.userDataDir, DATA_DIR_NAME) }
  ]

  for (const candidate of candidates) {
    if (!candidate.dir) continue

    if (candidate.source === 'exe' && input.exeSkipReason) {
      skipped.push({ source: 'exe', dir: candidate.dir, reason: input.exeSkipReason })
      continue
    }

    const result = input.probe(candidate.dir)
    if (result === true) return { dir: candidate.dir, source: candidate.source, skipped }
    skipped.push({ source: candidate.source, dir: candidate.dir, reason: result })
  }

  // Сюда попасть нельзя: userData всегда доступна на запись. Но если система
  // отказала и в ней, пользователь должен увидеть внятную причину.
  const reasons = skipped.map((item) => `${item.dir}: ${item.reason}`).join('; ')
  throw new Error(
    `Не удалось найти папку для данных. Проверенные пути – ${reasons}. ` +
      'Укажите доступную папку в переменной окружения PROTOKOL_DATA_DIR.'
  )
}

/** Файл-указатель на выбранную пользователем папку. Лежит рядом, в userData. */
export function readSavedDataDir(userDataDir: string): string | undefined {
  const pointer = join(userDataDir, 'data-dir.json')
  if (!existsSync(pointer)) return undefined
  try {
    const parsed: unknown = JSON.parse(readFileSync(pointer, 'utf8'))
    if (parsed && typeof parsed === 'object' && 'dir' in parsed) {
      const dir = (parsed as { dir: unknown }).dir
      return typeof dir === 'string' && dir.trim() ? dir : undefined
    }
    return undefined
  } catch {
    return undefined
  }
}

export function writeSavedDataDir(userDataDir: string, dir: string | null): void {
  const pointer = join(userDataDir, 'data-dir.json')
  mkdirSync(userDataDir, { recursive: true })
  if (dir === null) {
    rmSync(pointer, { force: true })
    return
  }
  writeFileSync(pointer, JSON.stringify({ dir }, null, 2), 'utf8')
}

/** Подпапки, которые обязаны существовать внутри папки данных. */
export const SUBDIRS = ['attachments', 'exports', 'backups'] as const

export function ensureDataDirLayout(dir: string): void {
  mkdirSync(dir, { recursive: true })
  for (const name of SUBDIRS) {
    mkdirSync(join(dir, name), { recursive: true })
  }
}
