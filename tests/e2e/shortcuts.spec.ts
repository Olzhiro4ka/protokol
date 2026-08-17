import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

/**
 * Каждая клавиша из реестра проверяется тем, что она делает.
 *
 * Исключение одно – Ctrl + P: печать открывает системный диалог, который из
 * Playwright не закрыть. Её путь проверяется в сценарии «Сохранить в PDF»,
 * где та же подготовка документа доходит до файла.
 */

let app: ElectronApplication
let dataDir: string

test.beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'protokol-keys-'))
  execFileSync(process.execPath, ['scripts/run-in-electron.js', 'out/main/seed.js'], {
    env: { ...process.env, PROTOKOL_DATA_DIR: dataDir },
    stdio: 'pipe'
  })
  app = await electron.launch({ args: ['.'], env: { ...process.env, PROTOKOL_DATA_DIR: dataDir } })
})

test.afterEach(async () => {
  await app.close()
  rmSync(dataDir, { recursive: true, force: true })
})

test('клавиши, работающие везде', async () => {
  const window = await app.firstWindow()
  // Клавиши уходят в окно, поэтому сначала оно должно получить фокус.
  await window.getByRole('link', { name: 'Сегодня' }).click()

  // Ctrl+K – командная палитра.
  await window.keyboard.press('Control+k')
  await expect(window.getByRole('combobox', { name: 'Командная палитра' })).toBeVisible()
  await window.keyboard.press('Escape')
  await expect(window.getByRole('combobox', { name: 'Командная палитра' })).toHaveCount(0)

  // «?» – справка, и в ней тот же список, что в реестре.
  await window.keyboard.press('?')
  await expect(window.getByRole('heading', { name: 'Горячие клавиши' })).toBeVisible()
  await expect(window.getByText('Командная палитра').first()).toBeVisible()
  await expect(window.getByText('Сохранить сейчас')).toBeVisible()
  await window.keyboard.press('Escape')
  await expect(window.getByRole('heading', { name: 'Горячие клавиши' })).toHaveCount(0)

  // Ctrl+Z – отменять пока нечего, и об этом сказано. Проверяется до поиска:
  // в поле ввода это сочетание не перехватывается, там оно отменяет набор.
  await window.keyboard.press('Control+z')
  await expect(window.getByText('Отменять нечего.')).toBeVisible()

  // Ctrl+Shift+F – полноэкранный поиск.
  await window.keyboard.press('Control+Shift+F')
  await expect(window.getByLabel('Строка поиска')).toBeVisible()

  // В поле поиска то же сочетание достаётся полю, а не отмене действия.
  await window.getByLabel('Строка поиска').fill('министерство')
  await window.keyboard.press('Control+z')
  await expect(window.getByLabel('Строка поиска')).toBeFocused()

  // Ctrl+N – новый протокол. Курсор сначала уводится из поля поиска: там это
  // сочетание тоже достаётся полю.
  await window.getByRole('link', { name: 'Сегодня' }).click()
  await window.keyboard.press('Control+n')
  await expect(window.getByLabel('Организация')).toBeVisible()
})

test('клавиши редактора', async () => {
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.locator('[class*="row-table"] button').first().click()
  await window.getByRole('button', { name: 'Форма' }).click()
  await window.getByRole('button', { name: 'Открыть в редакторе' }).click()
  await expect(window.getByLabel('Заголовок вопроса 1')).toBeVisible()

  const questions = await window.getByLabel(/^Заголовок вопроса/).count()

  // Ctrl+Enter – новый вопрос повестки.
  await window.keyboard.press('Control+Enter')
  await expect(window.getByLabel(/^Заголовок вопроса/)).toHaveCount(questions + 1)

  // Ctrl+S – сохранить сейчас.
  await window.keyboard.press('Control+s')
  await expect(window.getByText(/сохранено|изменений нет/i).first()).toBeVisible()

  // Ctrl+Shift+Enter – фокус на поле нового поручения последнего вопроса.
  await window.keyboard.press('Control+Shift+Enter')
  await expect(window.getByLabel('Текст нового поручения').last()).toBeFocused()

  // Esc – выйти из поля ввода.
  await window.keyboard.press('Escape')
  await expect(window.getByLabel('Текст нового поручения').last()).not.toBeFocused()

  // Ctrl+D – переключение формы и документа.
  await window.keyboard.press('Control+d')
  await expect(window.getByLabel('Заголовок вопроса 1')).toHaveCount(0)
  await window.keyboard.press('Control+d')
  await expect(window.getByLabel('Заголовок вопроса 1')).toBeVisible()
})

test('Esc снимает выделение строк в таблице протоколов', async () => {
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window
    .getByRole('checkbox', { name: /Выделить протокол/ })
    .first()
    .check()
  await expect(window.getByRole('button', { name: 'Удалить' })).toBeVisible()

  await window.keyboard.press('Escape')
  await expect(window.getByRole('button', { name: 'Удалить' })).toHaveCount(0)
})

test('палитра: действия, протоколы и возврат фокуса', async () => {
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.keyboard.press('Control+k')

  // Префикс «>» оставляет только действия.
  await window.keyboard.type('>метки')
  await expect(window.getByRole('option', { name: /Открыть «Метки»/ })).toBeVisible()
  await window.keyboard.press('Enter')
  await expect(window.getByRole('heading', { name: 'Метки' }).first()).toBeVisible()

  // Без префикса находятся и протоколы.
  await window.keyboard.press('Control+k')
  await window.keyboard.type('ГД')
  await expect(window.getByRole('option', { name: /Протокол №/ }).first()).toBeVisible()
  await expect(window.getByRole('option', { name: /Показать все результаты/ })).toBeVisible()

  // Стрелки ведут по списку, Esc закрывает.
  await window.keyboard.press('ArrowDown')
  await window.keyboard.press('Escape')
  await expect(window.getByRole('combobox', { name: 'Командная палитра' })).toHaveCount(0)
})

test('палитра открывает справку и создаёт копию данных', async () => {
  const window = await app.firstWindow()
  await window.getByRole('link', { name: 'Сегодня' }).click()

  await window.keyboard.press('Control+k')
  await window.keyboard.type('>справка')
  await window.keyboard.press('Enter')
  await expect(window.getByRole('heading', { name: 'Горячие клавиши' })).toBeVisible()
  await window.keyboard.press('Escape')

  await window.keyboard.press('Control+k')
  await window.keyboard.type('>копию данных')
  await window.keyboard.press('Enter')
  await expect(window.getByText(/Копия создана/)).toBeVisible({ timeout: 30_000 })
})
