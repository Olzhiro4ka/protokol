/**
 * Запускает обычный node-скрипт внутри Electron.
 *
 * better-sqlite3 — нативный модуль, собранный под ABI Electron. В системном
 * node он не загрузится. ELECTRON_RUN_AS_NODE превращает Electron в node
 * с нужным ABI, поэтому и заполнение базы, и юнит-тесты идут через него.
 */
const { spawn } = require('node:child_process')
const path = require('node:path')

const electron = require('electron')
const target = process.argv[2]

if (!target) {
  console.error('Укажите файл: node scripts/run-in-electron.js out/main/seed.js')
  process.exit(1)
}

const child = spawn(electron, [path.resolve(target), ...process.argv.slice(3)], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
})

child.on('exit', (code) => process.exit(code ?? 0))
