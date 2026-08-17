/**
 * Контрольные суммы готовых установщиков. Кладёт release/SHA256SUMS.txt в том
 * же виде, в каком его понимают sha256sum и Get-FileHash: сумма, пробел,
 * пробел, имя файла.
 *
 * Нужны, чтобы человек, скачавший файл, мог убедиться, что скачал именно его.
 */

const { createHash } = require('node:crypto')
const { existsSync, readFileSync, readdirSync, statSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const RELEASE_DIR = join(__dirname, '..', 'release')
const INSTALLERS = ['.exe', '.dmg', '.AppImage', '.zip']
const OUTPUT = 'SHA256SUMS.txt'

function installers(dir) {
  return readdirSync(dir)
    .filter((name) => INSTALLERS.some((extension) => name.endsWith(extension)))
    .filter((name) => statSync(join(dir, name)).isFile())
    .sort()
}

function main() {
  if (!existsSync(RELEASE_DIR)) {
    console.error('Папки release нет. Сначала соберите установщики.')
    process.exit(1)
  }

  const files = installers(RELEASE_DIR)
  if (files.length === 0) {
    console.error('В папке release нет установщиков. Сначала соберите их.')
    process.exit(1)
  }

  const lines = files.map((name) => {
    const hash = createHash('sha256')
      .update(readFileSync(join(RELEASE_DIR, name)))
      .digest('hex')
    return `${hash}  ${name}`
  })

  writeFileSync(join(RELEASE_DIR, OUTPUT), `${lines.join('\n')}\n`, 'utf8')

  console.log(`Готово, файлов: ${files.length}. Суммы записаны в release/${OUTPUT}.`)
  for (const line of lines) console.log(line)
}

main()
