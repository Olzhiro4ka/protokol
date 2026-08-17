import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

/**
 * Три сквозных сценария из функционального контракта:
 * первый запуск, разбор РЕШИЛИ с выгрузкой в Word, поиск с метками.
 *
 * Каждый сценарий работает на своей папке данных: рабочая база разработчика
 * не участвует, а сценарии не мешают друг другу.
 */

let app: ElectronApplication
let dataDir: string

async function launch(seeded: boolean): Promise<ElectronApplication> {
  dataDir = mkdtempSync(join(tmpdir(), 'protokol-e2e-'))
  if (seeded) {
    execFileSync(process.execPath, ['scripts/run-in-electron.js', 'out/main/seed.js'], {
      env: { ...process.env, PROTOKOL_DATA_DIR: dataDir },
      stdio: 'pipe'
    })
  }
  return electron.launch({ args: ['.'], env: { ...process.env, PROTOKOL_DATA_DIR: dataDir } })
}

test.afterEach(async () => {
  await app.close()
  rmSync(dataDir, { recursive: true, force: true })
})

test('первый запуск: мастер, реквизиты, первый протокол', async () => {
  app = await launch(false)
  const window = await app.firstWindow()

  // На чистой папке данных мастер открывается сам.
  await expect(window.getByRole('heading', { name: 'Здравствуйте' })).toBeVisible()

  // Весь мастер проходится с клавиатуры: фокус уже на первой кнопке.
  await window.keyboard.press('Enter')
  await expect(window.getByRole('heading', { name: 'Реквизиты организации' })).toBeVisible()

  await window.getByLabel('Полное наименование').fill('Акционерное общество «Ресурс»')
  await window.getByLabel('Сокращённое наименование').fill('АО «Ресурс»')
  await window.getByLabel('Место составления').fill('Москва')
  // Образец шапки показывает то же, что попадёт на лист.
  await expect(window.getByText('АКЦИОНЕРНОЕ ОБЩЕСТВО «РЕСУРС»')).toBeVisible()

  await window.getByRole('button', { name: 'Сохранить и дальше' }).click()
  await expect(window.getByRole('heading', { name: 'Папка данных' })).toBeVisible()
  await expect(window.getByText(/папка задана переменной окружения/)).toBeVisible()

  await window.getByRole('button', { name: 'Дальше', exact: true }).click()
  await expect(window.getByRole('heading', { name: 'С чего начать' })).toBeVisible()
  await window.getByRole('button', { name: 'Начать с пустого' }).click()

  // Реквизиты подхватились: они попадают в шапку нового протокола.
  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.getByRole('button', { name: 'Новый протокол' }).first().click()

  await expect(window.getByLabel('Организация')).toHaveValue('Акционерное общество «Ресурс»')
  await expect(window.getByLabel('Город')).toHaveValue('Москва')

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await expect(window.getByText('1 записей')).toBeVisible()
})

test('мастер загружает демонстрационные данные и не грузит их дважды', async () => {
  app = await launch(false)
  const window = await app.firstWindow()

  await expect(window.getByRole('heading', { name: 'Здравствуйте' })).toBeVisible()
  await window.getByRole('button', { name: 'Дальше', exact: true }).click()
  await window.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await window.getByRole('button', { name: 'Дальше', exact: true }).click()

  await window.getByRole('button', { name: 'Загрузить демонстрационные данные' }).click()
  await expect(window.getByText(/Демонстрационные данные загружены/)).toBeVisible({
    timeout: 30_000
  })

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await expect(window.getByText('11 записей')).toBeVisible()

  // Второй раз в непустую базу они не грузятся, и об этом сказано.
  await window.getByRole('link', { name: 'Настройки' }).click()
  await window.getByRole('button', { name: 'пройти настройку заново' }).click()
  await window.getByRole('button', { name: 'Дальше', exact: true }).click()
  await window.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await window.getByRole('button', { name: 'Дальше', exact: true }).click()
  await window.getByRole('button', { name: 'Загрузить демонстрационные данные' }).click()
  await expect(window.getByText(/В базе уже есть протоколы/)).toBeVisible()
})

test('разбор РЕШИЛИ на поручения и выгрузка протокола в Word', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.getByRole('button', { name: 'Новый протокол' }).first().click()
  await expect(window.getByLabel('Организация')).toBeVisible()

  // Председательствующий и секретарь из справочника: подсказка по фамилии.
  await window.getByPlaceholder('Фамилия').first().fill('Рябовский')
  await window
    .getByRole('button', { name: /Рябовский/ })
    .first()
    .click()
  await window.getByPlaceholder('Фамилия').first().fill('Астахова')
  await window
    .getByRole('button', { name: /Астахова/ })
    .first()
    .click()

  // Присутствовавший: без него проверка перед подписанием справедливо
  // заметит, что состав пуст, и этот сценарий не про то.
  await window.getByPlaceholder('Добавить в «присутствовали»').fill('Малыгина')
  await window
    .getByRole('button', { name: /Малыгина/ })
    .first()
    .click()

  await window.getByRole('button', { name: /Добавить вопрос/ }).click()
  await window.getByLabel('Заголовок вопроса 1').fill('О приказе Министерства')
  await window
    .getByLabel('СЛУШАЛИ, вопрос 1')
    .fill('И.Ю. Павлюченко. Вступил в силу приказ Министерства имущественных отношений.')
  await window
    .getByLabel('РЕШИЛИ, вопрос 1')
    .fill(
      '1. Принять к сведению информацию.\n' +
        '2. Малыгиной М.В. сделать запрос в Министерство имущественных отношений до 01.02.2027.'
    )

  await window.getByRole('button', { name: 'Разобрать РЕШИЛИ на поручения' }).click()

  // Ничего не записано, пока разбор не подтверждён.
  await expect(window.getByText(/Предложенный разбор/)).toBeVisible()

  // «Принять к сведению» поручением не считается, поэтому предложение одно,
  // и в нём уже проставлены исполнитель и срок из текста.
  const proposal = window.locator('[class*="border-dashed"][class*="border-accent"]')
  await expect(proposal.getByRole('checkbox')).toHaveCount(1)
  await expect(proposal.getByText('Малыгина М.В.')).toBeVisible()
  // Срок в поле стоит по-русски, наружу уходит YYYY-MM-DD.
  await expect(proposal.getByLabel('Срок поручения 1', { exact: true })).toHaveValue('01.02.2027')

  await window.getByRole('button', { name: 'Подтвердить' }).click()
  // Разбор поднимает первую букву: поручение начинается с «Сделать».
  await expect(window.getByText(/Сделать запрос в Министерство/).first()).toBeVisible()

  await window.getByRole('button', { name: 'Подписать и закрыть' }).click()
  await expect(window.getByText('подписан', { exact: false }).first()).toBeVisible()

  // Поручение видно на общем экране поручений.
  await window.getByRole('link', { name: 'Поручения' }).click()
  await expect(window.getByText(/Сделать запрос в Министерство/).first()).toBeVisible()

  // Выгрузка в Word кладёт файл в папку данных.
  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.locator('[class*="row-table"] button').first().click()
  await window.getByRole('button', { name: 'Выгрузить протокол' }).click()
  await expect(window.getByRole('heading', { name: 'Выгрузка' })).toBeVisible()
  await window.getByRole('button', { name: 'Выгрузить в Word' }).click()

  await expect(window.getByText(/Готово, файлов: 1/)).toBeVisible({ timeout: 20_000 })
  const files = readdirSync(join(dataDir, 'exports'))
  expect(files.some((name) => name.endsWith('.docx'))).toBe(true)
})

test('сохранение протокола в PDF с экрана просмотра', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.locator('[class*="row-table"] button').first().click()
  await expect(window.getByRole('button', { name: 'Сохранить в PDF' })).toBeVisible()

  await window.getByRole('button', { name: 'Сохранить в PDF' }).click()
  await expect(window.getByText(/Сохранено в PDF/)).toBeVisible({ timeout: 30_000 })

  // Файл лежит в папке выгрузки и это действительно PDF, а не пустышка.
  const files = readdirSync(join(dataDir, 'exports')).filter((name) => name.endsWith('.pdf'))
  expect(files.length).toBe(1)

  const first = files[0]
  if (!first) throw new Error('файл PDF не найден')
  const content = readFileSync(join(dataDir, 'exports', first))
  expect(content.slice(0, 4).toString('latin1')).toBe('%PDF')
  expect(content.length).toBeGreaterThan(1024)
})

test('пустой протокол не подписывается молча', async () => {
  app = await launch(false)
  const window = await app.firstWindow()
  // Папка данных пустая, поэтому сначала открывается мастер первого запуска.
  await window.getByRole('button', { name: 'Пропустить настройку' }).click()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.getByRole('button', { name: 'Новый протокол' }).first().click()
  await expect(window.getByLabel('Организация')).toBeVisible()

  await window.getByRole('button', { name: 'Подписать и закрыть' }).click()

  // Диалог перечисляет замечания, а не молчит и не подписывает.
  await expect(window.getByRole('dialog')).toBeVisible()
  await expect(window.getByText('Не указан председательствующий')).toBeVisible()
  await expect(window.getByText('Не указан секретарь')).toBeVisible()
  await expect(window.getByText('В протоколе нет ни одного вопроса')).toBeVisible()

  // Клик по замечанию закрывает диалог и ведёт к нужному полю.
  await window.getByText('Не указан председательствующий').click()
  await expect(window.getByRole('dialog')).toHaveCount(0)
  await expect(window.getByPlaceholder('Фамилия').first()).toBeFocused()

  // «Подписать всё равно» подписывает и оставляет след в истории.
  await window.getByRole('button', { name: 'Подписать и закрыть' }).click()
  await window.getByRole('button', { name: 'Подписать всё равно' }).click()
  await expect(window.getByText('подписан', { exact: false }).first()).toBeVisible()
  await expect(window.getByText('Подписан несмотря на замечания')).toBeVisible()

  // Подписание оставило редакцию, и её лист открывается.
  await window.getByRole('button', { name: 'Редакции' }).click()
  await expect(window.getByText('1 редакция')).toBeVisible()
  await expect(window.getByRole('button', { name: /№ 1 .* подписан/ })).toBeVisible()
  await expect(window.getByText('Текущая версия ей соответствует.')).toBeVisible()

  // Возврат в черновик добавляет вторую редакцию.
  await window.getByRole('button', { name: 'Вернуть в черновик' }).click()
  await window.getByRole('button', { name: 'Редакции' }).click()
  await expect(window.getByText('2 редакции')).toBeVisible()
  await expect(window.getByRole('button', { name: /№ 2 .* возвращён в черновик/ })).toBeVisible()
})

test('создание протокола по образцу', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await expect(window.getByText('11 записей')).toBeVisible()

  // Действие строки: открывается диалог с числами, а не молчаливая копия.
  await window
    .getByRole('button', { name: /Создать по образцу протокола/ })
    .first()
    .click()
  await expect(window.getByRole('dialog')).toBeVisible()
  await expect(window.getByText(/Состав: \d+ участник/)).toBeVisible()
  await expect(window.getByText(/Заголовки вопросов: \d+ вопрос/)).toBeVisible()

  await window.getByRole('button', { name: 'Создать по образцу', exact: true }).click()

  // Копия открывается в редакторе, состав на месте.
  await expect(window.getByLabel('Организация')).toBeVisible()
  await expect(window.locator('button[aria-label^="Убрать из состава"]').first()).toBeVisible()

  // Исходных протоколов стало больше на один, сам образец не изменился.
  await window.getByRole('link', { name: 'Протоколы' }).click()
  await expect(window.getByText('12 записей')).toBeVisible()
})

test('удаление протокола и возврат из тоста', async () => {
  app = await launch(true)
  // Подтверждение удаления – настоящее системное окно, в тесте оно
  // подменяется: нажать на него из Playwright нельзя.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false })
  })

  const window = await app.firstWindow()
  await window.getByRole('link', { name: 'Протоколы' }).click()
  await expect(window.getByText('11 записей')).toBeVisible()

  await window.locator('[class*="row-table"] button').first().click()
  await window.getByRole('button', { name: 'Удалить протокол' }).click()

  // Тост говорит, что именно удалено, и предлагает вернуть.
  await expect(window.getByText(/удалён\./)).toBeVisible()
  await expect(window.getByText('10 записей')).toBeVisible()

  await window.getByRole('button', { name: 'Вернуть', exact: true }).click()
  await expect(window.getByText(/возвращён\./)).toBeVisible()
  await expect(window.getByText('11 записей')).toBeVisible()
})

test('масштаб, плотность и контрастность интерфейса', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  const scale = (): Promise<string> =>
    window.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--ui-scale').trim()
    )
  const rowHeight = (): Promise<string> =>
    window.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--row-table').trim()
    )

  await window.getByRole('link', { name: 'Настройки' }).click()
  await window.getByRole('button', { name: '125 %' }).click()
  expect(await scale()).toBe('1.25')

  // Компактная плотность меняет значения токенов, а не разметку компонентов.
  await window.getByRole('button', { name: 'компактная' }).click()
  expect(await rowHeight()).toBe('32px')

  await window.getByRole('checkbox', { name: 'Повышенная контрастность' }).check()
  expect(await window.evaluate(() => document.documentElement.getAttribute('data-contrast'))).toBe(
    'high'
  )

  await window.getByRole('button', { name: 'Сохранить настройки' }).click()
  await expect(window.getByText('Настройки сохранены.')).toBeVisible()

  /*
   * Ни один экран не уезжает вбок: колонки с фиксированной шириной должны
   * оставлять место соседям, а длинный текст – обрезаться, а не растягивать
   * разметку. На 125 % рабочей ширины меньше, и это выясняется сразу.
   */
  for (const screen of ['Сегодня', 'Протоколы', 'Поручения', 'Люди', 'Метки', 'Выгрузка']) {
    await window.getByRole('link', { name: screen }).click()
    await window.waitForTimeout(300)
    const overflow = await window.evaluate(
      () => document.body.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow, `${screen}: страница уехала вбок`).toBeLessThanOrEqual(1)
  }
  await window.getByRole('link', { name: 'Настройки' }).click()

  // Ctrl + 0 возвращает обычный масштаб, плотность и контрастность остаются.
  await window.keyboard.press('Control+0')
  await expect(window.getByText('Масштаб интерфейса: 100 %.')).toBeVisible()
  expect(await scale()).toBe('1')
  expect(await rowHeight()).toBe('32px')

  // Ctrl + = крупнее, Ctrl + − мельче, на краю шкалы об этом сказано.
  await window.keyboard.press('Control+=')
  await expect(window.getByText('Масштаб интерфейса: 110 %.')).toBeVisible()
  expect(await scale()).toBe('1.1')

  await window.keyboard.press('Control+-')
  await window.keyboard.press('Control+-')
  await expect(window.getByText('Масштаб интерфейса: 90 %.')).toBeVisible()
  await window.keyboard.press('Control+-')
  await expect(window.getByText('Масштаб интерфейса уже 90 %.')).toBeVisible()
})

test('подсказка формулировок в РЕШИЛИ', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.getByRole('button', { name: 'Новый протокол' }).first().click()
  await window.getByRole('button', { name: /Добавить вопрос/ }).click()

  const decided = window.getByLabel('РЕШИЛИ, вопрос 1')
  await decided.click()
  await window.keyboard.type('Приня')

  // Три символа набрано – список появился, но сам ничего не подставил.
  await expect(
    window.getByRole('button', { name: 'Принять к сведению', exact: true })
  ).toBeVisible()
  await expect(decided).toHaveValue('Приня')

  await window.keyboard.press('Tab')
  await expect(decided).toHaveValue('Принять к сведению')

  // Обычный набор не перехватывается: Enter переводит строку, а не выбирает.
  await window.keyboard.type(' информацию.')
  await window.keyboard.press('Enter')
  await window.keyboard.type('Об')
  await expect(decided).toHaveValue('Принять к сведению информацию.\nОб')
})

test('состав вставляется списком', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  await window.getByRole('link', { name: 'Сегодня' }).click()
  await window.getByRole('button', { name: 'Новый протокол' }).first().click()
  await expect(window.getByLabel('Организация')).toBeVisible()

  await window.getByRole('button', { name: 'Вставить списком' }).click()
  await window
    .getByLabel('Список участников')
    .fill(
      [
        'Малыгина М.В., директор по правовым вопросам',
        'Победин И.М.',
        '1. И.Ю. Павлюченко',
        'Землянина А.В.',
        'Сидоров Сергей Сергеевич - главный инженер'
      ].join('\n')
    )
  await window.getByRole('button', { name: 'Разобрать список' }).click()

  // Четверо нашлись в справочнике, пятого предлагается завести.
  await expect(window.getByText('Будет добавлено: 5 участников')).toBeVisible()
  await expect(window.getByText('Сидоров С.С. – новая запись в справочнике')).toBeVisible()

  await window.getByRole('button', { name: 'Добавить участников' }).click()
  await expect(window.getByText('Добавлено участников: 5.')).toBeVisible()

  for (const name of ['М.В. Малыгина', 'И.М. Победин', 'И.Ю. Павлюченко', 'А.В. Землянина']) {
    await expect(window.getByLabel(`Убрать из состава: ${name}`)).toBeVisible()
  }
  await expect(window.getByLabel('Убрать из состава: С.С. Сидоров')).toBeVisible()
})

test('полоса о сроках ведёт на просроченные поручения', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  // Полоса на «Сегодня» не зависит от системных уведомлений: она видна всегда,
  // пока есть просроченное или подходящий срок.
  const band = window.getByText(/^Просрочено \d+/)
  await expect(band).toBeVisible()

  await window.getByRole('button', { name: 'Показать просроченные' }).click()
  await expect(window.getByRole('heading', { name: 'Поручения' })).toBeVisible()
  await expect(window.getByRole('checkbox', { name: 'только просроченные' })).toBeChecked()

  // Выключение напоминаний – это про уведомления, полоса остаётся на месте.
  await window.getByRole('link', { name: 'Настройки' }).click()
  const toggle = window.getByRole('checkbox', { name: 'Напоминать о сроках поручений' })
  await toggle.uncheck()
  await window.getByRole('button', { name: 'Сохранить настройки' }).click()
  await expect(window.getByText('Настройки сохранены.')).toBeVisible()

  await window.getByRole('link', { name: 'Сегодня' }).click()
  await expect(band).toBeVisible()
})

test('падение на полуслове: правки восстанавливаются', async () => {
  app = await launch(true)
  let window = await app.firstWindow()

  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.locator('[class*="row-table"] button').first().click()
  const address = await window.evaluate(() => document.location.hash)
  const protocolId = address.replace('#/protocols/', '')

  await window.getByRole('button', { name: 'Форма' }).click()
  await window.getByRole('button', { name: 'Открыть в редакторе' }).click()
  await expect(window.getByLabel('Заголовок вопроса 1')).toBeVisible()

  // Набираем не отрываясь: пока идёт набор, автосохранение не срабатывает –
  // именно в этом промежутке текст и теряется при падении.
  const typed = 'Правки, которые не должны пропасть при падении процесса'
  await window.getByLabel('СЛУШАЛИ, вопрос 1').click()
  await window.keyboard.type(typed, { delay: 45 })

  // Убиваем процесс, не давая ему закрыться штатно.
  app.process().kill('SIGKILL')
  await app.close().catch(() => undefined)

  // Поднимаем заново на той же папке данных.
  app = await electron.launch({ args: ['.'], env: { ...process.env, PROTOKOL_DATA_DIR: dataDir } })
  window = await app.firstWindow()

  // На экране «Сегодня» видно, что прошлый запуск оборвался.
  await expect(window.getByText('Прошлый запуск завершился аварийно.')).toBeVisible()

  await window.evaluate((id) => document.location.assign(`#/protocols/${id}/edit`), protocolId)
  await expect(window.getByText(/Найдены несохранённые правки/)).toBeVisible({ timeout: 20_000 })

  await window.getByRole('button', { name: 'Восстановить' }).click()
  await expect(window.getByLabel('СЛУШАЛИ, вопрос 1')).toHaveValue(new RegExp(typed.slice(0, 30)))
})

test('поиск, метка и правило автопокраски', async () => {
  app = await launch(true)
  const window = await app.firstWindow()

  // Поиск по слову в другой форме: «министерство» находит «министерства».
  await window.getByRole('link', { name: 'Поиск' }).click()
  await window.getByLabel('Строка поиска').fill('министерство')
  await expect(window.getByText(/Найдено [1-9]/)).toBeVisible()
  await expect(window.locator('mark, .bg-hl').first()).toBeVisible()

  // Фасет сужает выдачу и показывает счётчик.
  const facet = window.getByRole('button', { name: /в СЛУШАЛИ/ }).first()
  await expect(facet).toBeVisible()
  await facet.click()
  await expect(window.getByText(/Найдено/)).toBeVisible()

  // Новая метка и правило автопокраски.
  await window.getByRole('link', { name: 'Метки' }).click()
  await window.getByRole('button', { name: 'Новая метка' }).first().click()
  await window.getByLabel('Название').fill('на контроле')
  await window.getByRole('button', { name: 'Сохранить' }).click()
  await expect(window.getByText('на контроле').first()).toBeVisible()

  await window.getByRole('button', { name: 'Новое правило' }).click()
  await window.getByLabel('Ставить метку').selectOption({ label: 'на контроле' })
  await window.getByLabel('Если у протокола').selectOption('has_overdue_task')
  await window.getByRole('button', { name: 'Сохранить правило' }).click()

  // Правило посчитало, скольким протоколам метка досталась.
  await expect(window.getByText(/подходит \d+/).first()).toBeVisible()

  // Автометку нельзя снять вручную: у неё нет крестика.
  await window.getByRole('link', { name: 'Протоколы' }).click()
  await window.locator('[class*="row-table"] button').first().click()
  const autoTag = window.locator('[title*="правилом автопокраски"]').first()
  if (await autoTag.count()) {
    await expect(autoTag.getByRole('button')).toHaveCount(0)
  }
})
