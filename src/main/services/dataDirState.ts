import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { app } from 'electron'
import type { DataDirInfo } from '../../shared/types'
import { initContext, closeContext } from '../db/context'
import { initLog, logInfo } from './log'
import {
  ensureDataDirLayout,
  probeWritable,
  programDirForExe,
  programDirRefusal,
  readSavedDataDir,
  resolveDataDir,
  writeSavedDataDir
} from './dataDir'

/**
 * Состояние папки данных на время работы приложения. Здесь же перенос данных
 * в другую папку – с копированием и проверкой, а не переименованием: между
 * дисками переименование не работает.
 */

let info: DataDirInfo | null = null

/**
 * Папка программы. В собранном приложении это каталог рядом с exe, а в macOS –
 * каталог, в котором лежит .app: внутрь бандла писать нельзя.
 * В разработке исполняемый файл лежит в node_modules, писать туда бессмысленно,
 * поэтому берётся корень проекта.
 */
function exeDir(): string {
  if (!app.isPackaged) return app.getAppPath()
  return programDirForExe(app.getPath('exe'), process.platform)
}

export function initDataDir(): DataDirInfo {
  const userDataDir = app.getPath('userData')
  const program = exeDir()
  const decision = resolveDataDir({
    env: process.env['PROTOKOL_DATA_DIR'],
    saved: readSavedDataDir(userDataDir),
    exeDir: program,
    exeSkipReason: app.isPackaged ? programDirRefusal(program, process.platform) : undefined,
    userDataDir,
    probe: probeWritable
  })

  ensureDataDirLayout(decision.dir)
  initLog(decision.dir)
  initContext(decision.dir)

  info = { dir: decision.dir, source: decision.source, skipped: decision.skipped }
  logInfo(`Папка данных: ${decision.dir} (источник: ${decision.source})`)
  return info
}

export function currentDataDirInfo(): DataDirInfo {
  if (!info) throw new Error('Папка данных ещё не определена')
  return info
}

/**
 * Перенос данных. Копируем, проверяем, что скопировалось, и только потом
 * удаляем исходную папку. Если что-то пойдёт не так, данные останутся на месте.
 */
export function moveDataDir(target: string): DataDirInfo {
  const current = currentDataDirInfo()
  if (target === current.dir) return current

  const writable = probeWritable(target)
  if (writable !== true) {
    throw new Error(`В папку ${target} нельзя писать: ${writable}`)
  }
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new Error(
      `Папка ${target} не пуста. Выберите пустую папку, чтобы данные не перемешались.`
    )
  }

  const source = current.dir
  closeContext()

  cpSync(source, target, { recursive: true })

  const copied = readdirSync(target)
  if (!copied.includes('base.db')) {
    // Ничего не удаляем и возвращаемся к прежней папке.
    initContext(source)
    throw new Error('База не скопировалась, данные остались на прежнем месте')
  }

  writeSavedDataDir(app.getPath('userData'), target)
  ensureDataDirLayout(target)
  initLog(target)
  initContext(target)
  rmSync(source, { recursive: true, force: true })

  info = { dir: target, source: 'settings', skipped: [] }
  logInfo(`Данные перенесены в ${target}`)
  return info
}
