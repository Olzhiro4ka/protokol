import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SCOPE_TITLE, SHORTCUTS, formatKeys, matches, shortcutById } from '@renderer/shortcuts'

/**
 * Реестр клавиш и таблица в README обязаны совпадать: список, о котором
 * нельзя узнать из README, и README, который врёт про список, – одинаково
 * бесполезны. Экран справки берёт тот же реестр, поэтому достаточно сверить
 * реестр с README.
 */

const README = readFileSync(join(__dirname, '..', '..', 'README.md'), 'utf8')

/** Строки таблицы клавиш из README. */
function readmeRows(): string[] {
  const section = README.split('### Горячие клавиши')[1]?.split('\n### ')[0] ?? ''
  return section
    .split('\n')
    .filter(
      (line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.startsWith('| Клавиши')
    )
    .map((line) => line.trim())
}

function registryRow(item: (typeof SHORTCUTS)[number]): string {
  return `| ${formatKeys(item.keys, 'win32')} | ${item.title} | ${SCOPE_TITLE[item.scope]} |`
}

describe('реестр горячих клавиш', () => {
  it('не содержит двух одинаковых сочетаний в одной области', () => {
    const seen = new Set<string>()
    for (const item of SHORTCUTS) {
      const key = `${item.scope}|${item.keys}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
    }
  })

  it('не содержит двух записей с одним идентификатором', () => {
    const ids = SHORTCUTS.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('находится по идентификатору', () => {
    expect(shortcutById('save')?.keys).toBe('mod+s')
    expect(shortcutById('help')?.keys).toBe('?')
  })
})

describe('README и реестр', () => {
  it('в README есть строка для каждой клавиши из реестра', () => {
    const rows = readmeRows()
    for (const item of SHORTCUTS) {
      expect(rows).toContain(registryRow(item))
    }
  })

  it('в README нет клавиш, которых нет в реестре', () => {
    const expected = new Set(SHORTCUTS.map(registryRow))
    for (const row of readmeRows()) {
      expect(expected.has(row)).toBe(true)
    }
  })
})

describe('показ сочетаний', () => {
  it('на macOS показывает знак команды, на Windows – Ctrl', () => {
    expect(formatKeys('mod+s', 'MacIntel')).toBe('⌘ + S')
    expect(formatKeys('mod+s', 'Win32')).toBe('Ctrl + S')
  })

  it('переводит служебные клавиши по-русски', () => {
    expect(formatKeys('escape', 'Win32')).toBe('Esc')
    expect(formatKeys('mod+shift+enter', 'Win32')).toBe('Ctrl + Shift + Enter')
    expect(formatKeys('arrowup / arrowdown', 'Win32')).toBe('↑ или ↓')
  })
})

describe('разбор события', () => {
  const event = (init: Partial<KeyboardEvent>): KeyboardEvent =>
    ({
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      key: '',
      ...init
    }) as KeyboardEvent

  it('узнаёт сочетание с Ctrl и с Cmd одинаково', () => {
    expect(matches(event({ ctrlKey: true, key: 's' }), 'mod+s')).toBe(true)
    expect(matches(event({ metaKey: true, key: 'S' }), 'mod+s')).toBe(true)
  })

  it('не путает Ctrl+S с Ctrl+Shift+S', () => {
    expect(matches(event({ ctrlKey: true, shiftKey: true, key: 's' }), 'mod+s')).toBe(false)
    expect(matches(event({ ctrlKey: true, key: 's' }), 'mod+shift+s')).toBe(false)
  })

  it('не считает одиночную клавишу сочетанием', () => {
    expect(matches(event({ key: 's' }), 'mod+s')).toBe(false)
    expect(matches(event({ key: '?' }), '?')).toBe(true)
    expect(matches(event({ ctrlKey: true, key: '?' }), '?')).toBe(false)
  })
})
