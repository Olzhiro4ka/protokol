import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DATA_DIR_NAME,
  SUBDIRS,
  ensureDataDirLayout,
  probeWritable,
  programDirForExe,
  programDirRefusal,
  readSavedDataDir,
  resolveDataDir,
  writeSavedDataDir
} from '@main/services/dataDir'

/** Проверка записи подменяется, чтобы прогнать все четыре ветки без реальных прав. */
function probeAllowing(...allowed: string[]): (dir: string) => true | string {
  return (dir) => (allowed.includes(dir) ? true : 'папка недоступна на запись')
}

const BASE = {
  exeDir: '/приложение',
  userDataDir: '/пользователь'
}

const EXE_DATA = join(BASE.exeDir, DATA_DIR_NAME)
const USER_DATA = join(BASE.userDataDir, DATA_DIR_NAME)

const created: string[] = []

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'protokol-test-'))
  created.push(dir)
  return dir
}

describe('определение папки данных', () => {
  it('первой берёт переменную окружения', () => {
    const decision = resolveDataDir({
      ...BASE,
      env: '/из-окружения',
      saved: '/из-настроек',
      probe: probeAllowing('/из-окружения', '/из-настроек', EXE_DATA, USER_DATA)
    })
    expect(decision.source).toBe('env')
    expect(decision.dir).toBe('/из-окружения')
  })

  it('без переменной берёт путь из настроек', () => {
    const decision = resolveDataDir({
      ...BASE,
      saved: '/из-настроек',
      probe: probeAllowing('/из-настроек', EXE_DATA, USER_DATA)
    })
    expect(decision.source).toBe('settings')
    expect(decision.dir).toBe('/из-настроек')
  })

  it('без настроек берёт папку рядом с приложением', () => {
    const decision = resolveDataDir({
      ...BASE,
      probe: probeAllowing(EXE_DATA, USER_DATA)
    })
    expect(decision.source).toBe('exe')
    expect(decision.dir).toBe(EXE_DATA)
  })

  it('когда рядом с приложением писать нельзя, уходит в userData', () => {
    const decision = resolveDataDir({ ...BASE, probe: probeAllowing(USER_DATA) })
    expect(decision.source).toBe('userData')
    expect(decision.dir).toBe(USER_DATA)
  })

  it('перечисляет отвергнутые ветки с причиной', () => {
    const decision = resolveDataDir({ ...BASE, probe: probeAllowing(USER_DATA) })
    expect(decision.skipped).toHaveLength(1)
    expect(decision.skipped[0]?.source).toBe('exe')
    expect(decision.skipped[0]?.reason).toContain('недоступна')
  })

  it('пустая переменная окружения не считается заданной', () => {
    const decision = resolveDataDir({
      ...BASE,
      env: '   ',
      probe: probeAllowing(EXE_DATA, USER_DATA)
    })
    expect(decision.source).toBe('exe')
  })

  it('если писать некуда, объясняет причину', () => {
    expect(() => resolveDataDir({ ...BASE, probe: probeAllowing() })).toThrow(/PROTOKOL_DATA_DIR/)
  })
})

describe('проверка записи', () => {
  it('на доступной папке проходит и не оставляет мусора', () => {
    const dir = tempDir()
    expect(probeWritable(dir)).toBe(true)
    expect(statSync(dir).isDirectory()).toBe(true)
  })

  it('на запрещённом пути возвращает причину, а не исключение', () => {
    const result = probeWritable('/этого-пути-нет/и-создать-нельзя')
    expect(result).not.toBe(true)
    expect(typeof result).toBe('string')
  })
})

describe('файл-указатель на выбранную папку', () => {
  it('сохраняет и читает путь', () => {
    const dir = tempDir()
    writeSavedDataDir(dir, '/выбранная/папка')
    expect(readSavedDataDir(dir)).toBe('/выбранная/папка')
  })

  it('на отсутствующем файле возвращает undefined', () => {
    expect(readSavedDataDir(tempDir())).toBeUndefined()
  })

  it('сброс удаляет указатель', () => {
    const dir = tempDir()
    writeSavedDataDir(dir, '/выбранная/папка')
    writeSavedDataDir(dir, null)
    expect(readSavedDataDir(dir)).toBeUndefined()
  })
})

describe('папка программы в macOS', () => {
  it('для .app берёт каталог, в котором лежит бандл, а не Contents/MacOS', () => {
    expect(programDirForExe('/Applications/Протокол.app/Contents/MacOS/Протокол', 'darwin')).toBe(
      '/Applications'
    )
    expect(programDirForExe('/Volumes/Флешка/Протокол.app/Contents/MacOS/Протокол', 'darwin')).toBe(
      '/Volumes/Флешка'
    )
  })

  it('в Windows это просто папка исполняемого файла', () => {
    expect(programDirForExe('C:/Program Files/Protokol/Protokol.exe', 'win32')).toBe(
      'C:/Program Files/Protokol'
    )
  })

  it('отказывает папке /Applications и пользовательской папке программ', () => {
    expect(programDirRefusal('/Applications', 'darwin')).toContain('/Applications')
    expect(programDirRefusal('/Users/ivan/Applications', 'darwin')).toContain('Программы')
  })

  it('обычной папке не отказывает и в других системах молчит', () => {
    expect(programDirRefusal('/Volumes/Флешка', 'darwin')).toBeUndefined()
    expect(programDirRefusal('/Applications', 'win32')).toBeUndefined()
  })

  it('отказ уводит данные в userData и объясняет причину', () => {
    const decision = resolveDataDir({
      ...BASE,
      exeSkipReason: 'приложение установлено в /Applications, данные там не хранятся',
      probe: probeAllowing(EXE_DATA, USER_DATA)
    })

    expect(decision.source).toBe('userData')
    expect(decision.skipped.map((item) => item.source)).toContain('exe')
    expect(decision.skipped[0]?.reason).toContain('/Applications')
  })
})

describe('раскладка папки данных', () => {
  it('создаёт подпапки для вложений, выгрузок и копий', () => {
    const dir = join(tempDir(), 'data')
    ensureDataDirLayout(dir)
    for (const name of SUBDIRS) {
      expect(statSync(join(dir, name)).isDirectory()).toBe(true)
    }
  })
})
