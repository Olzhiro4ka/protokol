/**
 * Нотаризация сборки macOS. Вызывается electron-builder после подписи.
 *
 * Главное свойство: без секретов сборка не падает. Локальная сборка на машине
 * разработчика, сборка в форке, сборка без сертификатов – всё это проходит до
 * конца, только с предупреждением в выводе. Нотаризовать нечего, если
 * приложение не подписано, и это нормальный случай, а не ошибка.
 */

const REQUIRED = ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']

exports.default = async function notarizing(context) {
  const { electronPlatformName, appOutDir, packager } = context
  if (electronPlatformName !== 'darwin') return

  const missing = REQUIRED.filter((name) => !process.env[name])
  if (missing.length > 0) {
    console.warn(
      `Нотаризация пропущена: нет переменных ${missing.join(', ')}. ` +
        'Сборка готова, но macOS предупредит о неизвестном разработчике при первом запуске.'
    )
    return
  }

  const appName = packager.appInfo.productFilename
  const appPath = `${appOutDir}/${appName}.app`

  // Модуль приходит вместе с electron-builder: отдельной зависимости он не
  // требует, а без electron-builder этот файл и не вызывается.
  const { notarize } = require('@electron/notarize')

  console.log(`Нотаризация ${appPath}, это занимает несколько минут…`)
  await notarize({
    appPath,
    appleId: process.env.APPLE_ID,
    appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
    teamId: process.env.APPLE_TEAM_ID
  })
  console.log('Нотаризация прошла, степлинг сделан.')
}
