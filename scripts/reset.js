/**
 * Удаляет папку данных целиком: базу, вложения, выгрузки, резервные копии
 * и настройки. Следующий запуск начинается с чистого листа.
 */
const fs = require('node:fs')
const path = require('node:path')

const dir = process.env.PROTOKOL_DATA_DIR
  ? path.resolve(process.env.PROTOKOL_DATA_DIR)
  : path.resolve(__dirname, '..', 'data')

if (!fs.existsSync(dir)) {
  console.log(`Папка данных не найдена, удалять нечего: ${dir}`)
  process.exit(0)
}

fs.rmSync(dir, { recursive: true, force: true })
console.log(`Папка данных удалена: ${dir}`)
