/**
 * Шаг после упаковки для macOS: ad-hoc подпись, когда сертификата нет.
 *
 * Если сертификата Developer ID нет, приложение подписывается ad-hoc, то есть
 * без сертификата, командой `codesign --sign -`. Без этого шага сборка остаётся
 * с подписью, которую поставил линковщик: у неё не запечатаны ресурсы бандла,
 * `codesign --verify` на ней падает, и macOS называет такое приложение
 * повреждённым, не предлагая «Всё равно открыть». С ad-hoc подписью проверка
 * проходит, и остаётся только предупреждение о неизвестном разработчике,
 * которое человек может снять сам.
 *
 * Hardened runtime при этом не включается намеренно: он нужен для нотаризации,
 * а ad-hoc сборку нотаризовать всё равно нельзя, зато с ним легко получить
 * падение из-за неунаследованных разрешений.
 *
 * Почему afterPack, а не afterSign: electron-builder зовёт afterSign только
 * после настоящей подписи, а без сертификата подписи не происходит и хук
 * молча пропускается - ровно в том случае, ради которого он и писался.
 * afterPack вызывается всегда, приложение к этому моменту уже собрано, а
 * настоящая подпись, если сертификат есть, ляжет следом поверх нашей.
 * Нотаризация осталась на afterSign: нотаризовать неподписанное нечего.
 */

const { execFileSync } = require('node:child_process')

/** Будет ли electron-builder подписывать сборку сертификатом. */
function hasSigningIdentity() {
  if (process.env.CSC_LINK) return true
  if (process.env.CSC_IDENTITY_AUTO_DISCOVERY === 'false') return false

  try {
    const output = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
      encoding: 'utf8'
    })
    return output.includes('"Developer ID Application: ')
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

exports.default = async function afterPack(context) {
  const { electronPlatformName, appOutDir, packager } = context
  if (electronPlatformName !== 'darwin') return

  const appPath = `${appOutDir}/${packager.appInfo.productFilename}.app`

  if (hasSigningIdentity()) {
    console.log('Сертификат найден, ad-hoc подпись не нужна.')
  } else {
    signAdHoc(appPath)
  }
}
