import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

/**
 * Приложение запускается на отдельной папке данных, чтобы e2e никогда
 * не трогали рабочую базу разработчика.
 */
let app: ElectronApplication
let dataDir: string

test.beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'protokol-e2e-'))
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, PROTOKOL_DATA_DIR: dataDir }
  })
})

test.afterEach(async () => {
  await app.close()
  rmSync(dataDir, { recursive: true, force: true })
})

/**
 * На чистой папке данных приложение открывает мастер первого запуска.
 * Этим тестам нужна сама оболочка, поэтому мастер закрывается сразу.
 */
async function skipSetup(window: Awaited<ReturnType<ElectronApplication['firstWindow']>>) {
  await window.getByRole('button', { name: 'Пропустить настройку' }).click()
}

test('окно открывается, боковая колонка на месте', async () => {
  const window = await app.firstWindow()
  await skipSetup(window)
  await expect(window.locator('nav[aria-label="Разделы"]')).toBeVisible()

  for (const label of ['Сегодня', 'Протоколы', 'Поручения', 'Люди', 'Настройки']) {
    await expect(window.getByRole('link', { name: label })).toBeVisible()
  }
})

test('разделы переключаются', async () => {
  const window = await app.firstWindow()
  await skipSetup(window)
  await window.getByRole('link', { name: 'Поручения' }).click()
  await expect(window.getByRole('heading', { name: 'Поручения' })).toBeVisible()
})
