import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LATEST_VERSION, migrate, openDatabase } from '@main/db/connection'
import { MIGRATIONS } from '@main/db/migrations'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'protokol-db-'))
  dirs.push(dir)
  return dir
}

describe('миграции', () => {
  it('номера идут подряд и не повторяются', () => {
    MIGRATIONS.forEach((migration, index) => {
      expect(migration.version).toBe(index + 1)
    })
  })

  it('на пустой базе поднимают схему до последней версии', () => {
    const db = openDatabase(freshDir())
    expect(Number(db.pragma('user_version', { simple: true }))).toBe(LATEST_VERSION)
    db.close()
  })

  it('создают все таблицы из модели данных', () => {
    const db = openDatabase(freshDir())
    const names = (
      db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table')").all() as {
        name: string
      }[]
    ).map((row) => row.name)

    for (const table of [
      'organizations',
      'positions',
      'people',
      'meeting_types',
      'templates',
      'protocols',
      'protocol_participants',
      'agenda_items',
      'tasks',
      'tags',
      'tag_rules',
      'protocol_tags',
      'task_tags',
      'highlights',
      'attachments',
      'activity_log',
      'settings',
      'protocols_fts',
      'tasks_fts'
    ]) {
      expect(names).toContain(table)
    }
    db.close()
  })

  it('включают внешние ключи и журнал WAL', () => {
    const db = openDatabase(freshDir())
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(String(db.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal')
    db.close()
  })

  it('повторный запуск на заполненной базе ничего не ломает', () => {
    const dir = freshDir()
    const db = openDatabase(dir)

    db.prepare(
      `INSERT INTO protocols (id, number, date, status, created_at, updated_at)
       VALUES ('p1', '1/ГД', '2017-01-30', 'signed', '2017-01-30T10:00:00+03:00', '2017-01-30T10:00:00+03:00')`
    ).run()
    db.close()

    const again = openDatabase(dir)
    expect(migrate(again)).toBe(LATEST_VERSION)
    const row = again.prepare('SELECT number FROM protocols WHERE id = ?').get('p1') as {
      number: string
    }
    expect(row.number).toBe('1/ГД')
    again.close()
  })

  it('переносят докладчика вопроса в список докладчиков', () => {
    const dir = freshDir()
    // База первой версии: докладчик один, столбца speakers ещё нет, журнала
    // отмены тоже. Всё, что появилось после первой миграции, здесь убирается
    // руками – иначе это не первая версия, а нынешняя с другим номером.
    const old = openDatabase(dir)
    old.exec('ALTER TABLE agenda_items DROP COLUMN speakers')
    old.exec('DROP TABLE undo_stack')
    old.exec('DROP TABLE protocol_versions')
    old.exec('DROP TABLE editor_drafts')
    old.exec('DROP TABLE phrases')
    old.pragma('user_version = 1')
    const stamp = '2017-01-30T10:00:00+03:00'
    old
      .prepare(
        `INSERT INTO protocols (id, number, date, status, created_at, updated_at)
         VALUES ('p1', '1/ГД', '2017-01-30', 'signed', ?, ?)`
      )
      .run(stamp, stamp)
    old
      .prepare(
        `INSERT INTO agenda_items (id, protocol_id, position, title, speaker_id, speaker_snapshot)
         VALUES ('a1', 'p1', 1, 'Вопрос', NULL, 'И.Ю. Павлюченко'),
                ('a2', 'p1', 2, 'Вопрос без докладчика', NULL, '')`
      )
      .run()
    old.close()

    const db = openDatabase(dir)
    expect(Number(db.pragma('user_version', { simple: true }))).toBe(LATEST_VERSION)
    const rows = db.prepare('SELECT id, speakers FROM agenda_items ORDER BY position').all() as {
      id: string
      speakers: string
    }[]
    expect(JSON.parse(rows[0]?.speakers ?? '[]')).toEqual([
      { personId: null, name: 'И.Ю. Павлюченко' }
    ])
    expect(JSON.parse(rows[1]?.speakers ?? 'null')).toEqual([])
    db.close()
  })

  it('удаляют вопросы и поручения вместе с протоколом', () => {
    const db = openDatabase(freshDir())
    const stamp = '2017-01-30T10:00:00+03:00'
    db.prepare(
      `INSERT INTO protocols (id, number, date, status, created_at, updated_at)
       VALUES ('p1', '1/ГД', '2017-01-30', 'draft', ?, ?)`
    ).run(stamp, stamp)
    db.prepare(
      `INSERT INTO agenda_items (id, protocol_id, position, title) VALUES ('a1', 'p1', 1, 'Вопрос')`
    ).run()
    db.prepare(
      `INSERT INTO tasks (id, protocol_id, agenda_item_id, text, created_at, updated_at)
       VALUES ('t1', 'p1', 'a1', 'Поручение', ?, ?)`
    ).run(stamp, stamp)

    db.prepare('DELETE FROM protocols WHERE id = ?').run('p1')

    expect(db.prepare('SELECT COUNT(*) AS c FROM agenda_items').get()).toEqual({ c: 0 })
    expect(db.prepare('SELECT COUNT(*) AS c FROM tasks').get()).toEqual({ c: 0 })
    db.close()
  })

  it('не дают повторить номер протокола внутри одного года', () => {
    const db = openDatabase(freshDir())
    const stamp = '2017-01-30T10:00:00+03:00'
    const insert = db.prepare(
      `INSERT INTO protocols (id, number, date, status, created_at, updated_at)
       VALUES (?, ?, ?, 'draft', ?, ?)`
    )
    insert.run('p1', '1/ГД', '2017-01-30', stamp, stamp)
    expect(() => insert.run('p2', '1/ГД', '2017-05-05', stamp, stamp)).toThrow()
    // В другом году тот же номер допустим.
    expect(() => insert.run('p3', '1/ГД', '2018-01-15', stamp, stamp)).not.toThrow()
    db.close()
  })

  it('отклоняют недопустимый статус', () => {
    const db = openDatabase(freshDir())
    const stamp = '2017-01-30T10:00:00+03:00'
    expect(() =>
      db
        .prepare(
          `INSERT INTO protocols (id, number, date, status, created_at, updated_at)
           VALUES ('p1', '1/ГД', '2017-01-30', 'напечатан', ?, ?)`
        )
        .run(stamp, stamp)
    ).toThrow()
    db.close()
  })
})
