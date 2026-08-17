import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import { MIGRATIONS } from './migrations'

export type Db = Database.Database

export const DB_FILE_NAME = 'base.db'

/**
 * better-sqlite3 – нативный модуль, и у Electron с системным node разный ABI.
 * Скрипт scripts/rebuild-native.js собирает обе версии: приложение берёт
 * build/Release, а тесты и заполнение базы под node – build/Release-node.
 */
function nativeBinding(): string | undefined {
  if (process.versions.electron) return undefined
  try {
    const moduleDir = dirname(require.resolve('better-sqlite3/package.json'))
    const candidate = join(moduleDir, 'build', 'Release-node', 'better_sqlite3.node')
    return existsSync(candidate) ? candidate : undefined
  } catch {
    return undefined
  }
}

/**
 * Открывает базу в папке данных и доводит её схему до последней версии.
 * PRAGMA выставляются при каждом открытии соединения, а не один раз при
 * создании файла: WAL и внешние ключи – свойства соединения.
 */
export function openDatabase(dataDir: string): Db {
  const binding = nativeBinding()
  const db = new Database(join(dataDir, DB_FILE_NAME), binding ? { nativeBinding: binding } : {})

  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  // Разумный компромисс между скоростью и сохранностью для настольного
  // приложения: при WAL потерять можно только последнюю транзакцию при
  // отключении питания, а не целостность базы.
  db.pragma('synchronous = NORMAL')

  registerRuLower(db)
  migrate(db)
  return db
}

/**
 * Встроенная в SQLite функция lower() приводит к нижнему регистру только
 * латиницу: «Малыгина» так и остаётся «Малыгина», и поиск без учёта регистра
 * по русскому тексту не работает. Подставляем собственную функцию на JS.
 */
export function registerRuLower(db: Db): void {
  db.function('ru_lower', { deterministic: true }, (value: unknown) =>
    typeof value === 'string' ? value.toLowerCase() : (value as string | null)
  )
}

/** Накатывает недостающие миграции. Каждая – в своей транзакции. */
export function migrate(db: Db): number {
  const current = Number(db.pragma('user_version', { simple: true }))

  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue

    const apply = db.transaction(() => {
      db.exec(migration.sql)
      // user_version не принимает параметры, номер подставляется числом,
      // который взят из кода, а не из ввода пользователя.
      db.pragma(`user_version = ${migration.version}`)
    })

    try {
      apply()
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`Не удалось применить миграцию ${migration.name}: ${reason}`)
    }
  }

  return Number(db.pragma('user_version', { simple: true }))
}

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0
