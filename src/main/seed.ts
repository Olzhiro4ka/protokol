/**
 * npm run seed – демонстрационные данные из командной строки.
 *
 * Сами данные лежат в services/demoData.ts: их же грузит кнопка в мастере
 * первого запуска. Здесь только обвязка – папка, открытие базы, сообщение.
 */
import { resolve } from 'node:path'
import { closeContext, initContext } from './db/context'
import { ensureDataDirLayout } from './services/dataDir'
import { loadDemoData } from './services/demoData'

function dataDir(): string {
  return process.env['PROTOKOL_DATA_DIR']
    ? resolve(process.env['PROTOKOL_DATA_DIR'])
    : resolve(__dirname, '..', '..', 'data')
}

function run(): void {
  const dir = dataDir()
  ensureDataDirLayout(dir)
  initContext(dir)

  try {
    const result = loadDemoData()
    console.log(
      `Готово: ${result.protocols} протоколов, ${result.tasks} поручений, ${result.people} человек.`
    )
    console.log(`Папка данных: ${dir}`)
  } catch (error) {
    console.log(error instanceof Error ? error.message : String(error))
    console.log('Сначала выполните npm run reset.')
  } finally {
    closeContext()
  }
}

run()
