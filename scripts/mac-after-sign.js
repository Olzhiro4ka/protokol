/**
 * Шаг после подписи для macOS. Делает две вещи по очереди.
 *
 * 1. Если сертификата Developer ID нет, подписывает приложение ad-hoc, то есть
 *    без сертификата, командой `codesign --sign -`. Без этого шага сборка
 *    остаётся с подписью, которую поставил линковщик: у неё не запечатаны
 *    ресурсы бандла, `codesign --verify` на ней падает, и macOS называет такое
 *    приложение повреждённым, не предлагая «Всё равно открыть». С ad-hoc
 *    подписью проверка проходит, и остаётся только предупреждение о
 *    неизвестном разработчике, которое человек может снять сам.
 *
 *    Hardened runtime при этом не включается намеренно: он нужен для
 *    нотаризации, а ad-hoc сборку нотаризовать всё равно нельзя, зато с ним
 *    легко получить падение из-за неунаследованных разрешений.
 *
 * 2. Передаёт управление нотаризации: она сама проверит, есть ли секреты.
 */

const { execFileSync } = require('node:child_process')

/** Есть ли в связке ключей сертификат, которым electron-builder уже подписал. */
function hasSigningIdentity() {
  try {
    const output = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
      encoding: 'utf8'
    })
    return !/0 valid identities found/.test(output)
  } catch {
    // Нет доступа к связке ключей - считаем, что сертификата нет.
    return false
  }
}

function signAdHoc(appPath) {
  console.log(`Подпись ad-hoc: ${appPath}`)
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' })
  console.log('Подпись ad-hoc проверена. Сертификата у неё нет, и это ожидаемо.')
}

exports.default = async function afterSign(context) {
  const { electronPlatformName, appOutDir, packager } = context
  if (electronPlatformName !== 'darwin') return

  const appPath = `${appOutDir}/${packager.appInfo.productFilename}.app`

  if (hasSigningIdentity()) {
    console.log('Сертификат найден, ad-hoc подпись не нужна.')
  } else {
    signAdHoc(appPath)
  }

  const notarize = require('./notarize.js')
  await notarize.default(context)
}
