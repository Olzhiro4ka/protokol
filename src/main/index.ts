import { join } from 'node:path'
import { app, BrowserWindow, dialog, session } from 'electron'
import { registerIpc } from './ipc'
import { initDataDir } from './services/dataDirState'
import { logError, logInfo } from './services/log'
import { trim as trimUndoJournal } from './services/undo'
import { beginRun, endRun } from './services/session'
import { startReminders, stopReminders } from './services/reminders'

/**
 * Приложение полностью офлайн. Здесь нет и не должно появиться ни одного
 * сетевого запроса, автообновления или обращения к внешнему сервису.
 */

const isDev = !app.isPackaged

/**
 * Явно заданная папка данных – это отдельный экземпляр приложения: так
 * работают e2e и запуск на чужой базе. Профиль Chromium ему тоже нужен свой,
 * иначе такой экземпляр упрётся в запрет второго запуска и молча закроется,
 * пока рядом открыто обычное окно.
 */
const explicitDataDir = process.env['PROTOKOL_DATA_DIR']
if (explicitDataDir) {
  app.setPath('userData', join(explicitDataDir, 'userData'))
}

/**
 * Политика безопасности содержимого. Внешних источников нет ни одного:
 * connect-src отсутствует вовсе, поэтому запрос наружу технически невозможен.
 * В режиме разработки Vite отдаёт модули со своего адреса и обновляет их по
 * веб-сокету, поэтому там политика мягче.
 */
function applyContentSecurityPolicy(): void {
  const production = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'"
  ].join('; ')

  const development = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    'connect-src http://localhost:* ws://localhost:*'
  ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [isDev ? development : production]
      }
    })
  })
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#E7E9E4',
    title: 'Протокол',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false
    }
  })

  // Окно показывается собранным, без белой вспышки.
  window.on('ready-to-show', () => window.show())

  // Ни одна ссылка не открывается внутри приложения.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return window
}

// Второй экземпляр не запускается: база одна, писать в неё должен один процесс.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [existing] = BrowserWindow.getAllWindows()
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.focus()
    }
  })

  void app.whenReady().then(() => {
    applyContentSecurityPolicy()

    try {
      initDataDir()
    } catch (error) {
      const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
      // Журнал ещё не открыт, поэтому причина уходит в стандартный поток ошибок.
      console.error(message)
      dialog.showErrorBox('Не удалось открыть папку данных', message)
      app.quit()
      return
    }

    // Журнал отмены чистится при старте: он про ближайшее действие, а не архив.
    try {
      trimUndoJournal()
    } catch (error) {
      logError('undo:trim', error)
    }

    // Отметка о начале работы. Если прошлый запуск не закрылся штатно, это
    // видно здесь и попадает на экран «Сегодня» строкой.
    try {
      if (beginRun()) logInfo('Прошлый запуск завершился аварийно')
    } catch (error) {
      logError('session:begin', error)
    }

    registerIpc()
    const window = createWindow()

    // Напоминания о сроках: проверка сейчас и дальше раз в час. Если в
    // настройках они выключены, ни проверки, ни таймера не будет.
    try {
      startReminders(window)
    } catch (error) {
      logError('reminders:start', error)
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) startReminders(createWindow())
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  /*
   * Штатное завершение. Дальше этого места приложение уже не работает с
   * базой, поэтому флаг ставится последним действием: всё, что было
   * недописано, останется недописанным и будет видно при следующем запуске.
   */
  app.on('will-quit', () => {
    stopReminders()
    try {
      endRun()
    } catch (error) {
      logError('session:end', error)
    }
  })
}
