import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import yazl from 'yazl'
import yauzl from 'yauzl'
import type { BackupFile } from '../../shared/types'
import { nowStamp, today } from '../../shared/dates'
import { ctx, initContext } from '../db/context'
import { reindexAll } from '../db/repositories/search'
import { logInfo } from './log'

/**
 * Резервная копия – обычный zip со всем содержимым папки данных.
 * Восстановление кладёт файлы на место и переоткрывает базу: так копию можно
 * распаковать и вручную, без приложения, а это главное свойство архива.
 */

/** Всё, что относится к работе базы, но не является данными. */
const SKIP = new Set(['base.db-wal', 'base.db-shm', 'app.log'])

function collect(root: string, dir: string, into: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      // backups – прошлые копии, их складывать внутрь новой незачем.
      // userData – профиль Chromium: он оказывается внутри папки данных,
      // когда путь задан переменной окружения, и данными не является.
      if (entry.name === 'backups' || entry.name === 'userData') continue
      collect(root, full, into)
      continue
    }
    if (SKIP.has(entry.name)) continue
    // Только обычные файлы: сокет или ссылка из чужой папки подвесили бы упаковку.
    if (!entry.isFile()) continue
    into.push(full)
  }
}

export function backupsDir(dataDir: string): string {
  const dir = join(dataDir, 'backups')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function listBackups(dataDir: string): BackupFile[] {
  const dir = backupsDir(dataDir)
  return readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith('.zip'))
    .map((name) => {
      const path = join(dir, name)
      const stat = statSync(path)
      return { path, name, size: stat.size, createdAt: stat.mtime.toISOString() }
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
}

/**
 * Перед копированием база переводится в один файл: WAL сливается в base.db,
 * иначе в архив попадёт вчерашнее состояние.
 */
function checkpoint(): void {
  ctx().db.pragma('wal_checkpoint(TRUNCATE)')
}

export async function createBackup(dataDir: string, targetDir?: string): Promise<BackupFile> {
  checkpoint()

  const dir = targetDir?.trim() || backupsDir(dataDir)
  mkdirSync(dir, { recursive: true })
  const name = `protokol-${today()}-${nowStamp().slice(11, 16).replace(':', '-')}.zip`
  const path = join(dir, name)

  const files: string[] = []
  collect(dataDir, dataDir, files)

  const zip = new yazl.ZipFile()
  for (const file of files) {
    zip.addFile(file, relative(dataDir, file).split(sep).join('/'))
  }
  zip.end()

  await new Promise<void>((resolve, reject) => {
    const out = createWriteStream(path)
    out.on('close', resolve)
    out.on('error', reject)
    zip.outputStream.on('error', reject).pipe(out)
  })

  logInfo(`Резервная копия создана: ${path}`)
  const stat = statSync(path)
  return { path, name, size: stat.size, createdAt: stat.mtime.toISOString() }
}

/**
 * Восстановление: содержимое архива распаковывается поверх папки данных,
 * база переоткрывается, поисковый индекс собирается заново.
 * Текущая папка данных перед этим уходит в собственную копию – если архив
 * окажется не тем, будет куда вернуться.
 */
export async function restoreBackup(dataDir: string, archivePath: string): Promise<string> {
  if (!existsSync(archivePath)) throw new Error('Файл архива не найден')

  const safety = await createBackup(dataDir)

  await new Promise<void>((resolve, reject) => {
    yauzl.open(archivePath, { lazyEntries: true }, (openError, zipFile) => {
      if (openError || !zipFile) {
        reject(openError ?? new Error('Архив не открывается'))
        return
      }

      zipFile.on('entry', (entry: yauzl.Entry) => {
        const name = entry.fileName
        if (name.includes('..') || name.startsWith('/')) {
          reject(new Error(`В архиве недопустимый путь: ${name}`))
          return
        }
        if (name.endsWith('/')) {
          mkdirSync(join(dataDir, name), { recursive: true })
          zipFile.readEntry()
          return
        }
        zipFile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error(`Не читается файл ${name}`))
            return
          }
          const target = join(dataDir, name)
          mkdirSync(dirname(target), { recursive: true })
          const out = createWriteStream(target)
          out.on('close', () => zipFile.readEntry())
          out.on('error', reject)
          stream.pipe(out)
        })
      })
      zipFile.on('end', resolve)
      zipFile.on('error', reject)
      zipFile.readEntry()
    })
  })

  // Хвосты WAL от прежней базы сделали бы восстановленный файл несогласованным.
  for (const tail of ['base.db-wal', 'base.db-shm']) {
    const path = join(dataDir, tail)
    if (existsSync(path)) rmSync(path)
  }

  initContext(dataDir)
  reindexAll()
  logInfo(`Восстановление из архива ${basename(archivePath)} завершено`)
  return safety.path
}
