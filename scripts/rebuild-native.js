/**
 * Сборка нативного модуля better-sqlite3.
 *
 * Приложение работает в Electron, а инструменты разработчика — юнит-тесты и
 * заполнение базы — в системном node. У них разный ABI, поэтому модуль
 * собирается дважды:
 *
 *   build/Release/better_sqlite3.node       под Electron, его берёт приложение;
 *   build/Release-node/better_sqlite3.node  под node, его берут тесты.
 *
 * Выбор между ними делает src/main/db/connection.ts по process.versions.electron.
 *
 * npm приносит с собой старый node-gyp, который не запускается на Python 3.12
 * и новее: оттуда убрали distutils. Поэтому сборке подсовывается node-gyp 11
 * из devDependencies.
 */
const { spawnSync } = require('node:child_process')
const { copyFileSync, existsSync, mkdirSync } = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const moduleDir = path.join(root, 'node_modules', 'better-sqlite3')
const nodeGyp = path.join(root, 'node_modules', 'node-gyp', 'bin', 'node-gyp.js')
const releaseFile = path.join(moduleDir, 'build', 'Release', 'better_sqlite3.node')
const nodeDir = path.join(moduleDir, 'build', 'Release-node')

if (!existsSync(moduleDir)) {
  console.log('better-sqlite3 не установлен, сборка пропущена')
  process.exit(0)
}

const env = existsSync(nodeGyp) ? { ...process.env, npm_config_node_gyp: nodeGyp } : process.env

function run(command, args, label) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env
  })
  if (result.status !== 0) {
    console.error(
      `Не удалось собрать better-sqlite3 (${label}).\n` +
        'Нужны инструменты сборки: на macOS — Xcode Command Line Tools,\n' +
        'на Windows — Visual Studio Build Tools, на Linux — build-essential и python3.'
    )
    process.exit(result.status ?? 1)
  }
}

// 1. Сборка под системный node.
run(process.execPath, [nodeGyp, 'rebuild', '--release', `--directory=${moduleDir}`], 'node')
mkdirSync(nodeDir, { recursive: true })
copyFileSync(releaseFile, path.join(nodeDir, 'better_sqlite3.node'))

// 2. Сборка под Electron поверх той же папки Release.
const rebuild = path.join(root, 'node_modules', '.bin', 'electron-rebuild')
if (existsSync(rebuild)) {
  run(rebuild, ['-f', '-w', 'better-sqlite3'], 'electron')
} else {
  console.log('electron-rebuild не установлен, сборка под Electron пропущена')
}

console.log('better-sqlite3 собран под node и под Electron')
