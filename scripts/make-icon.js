/**
 * Рисует иконку приложения и раскладывает её по форматам платформ.
 *
 * Никаких загрузок и внешних редакторов: изображение собирается пикселями
 * и кодируется в PNG средствами zlib из состава node. Из готового PNG
 * png2icons делает .ico для Windows и .icns для macOS.
 *
 * Рисунок повторяет язык интерфейса: лист бумаги с полем подшивки,
 * двумя отверстиями и строками текста.
 */
const { deflateSync } = require('node:zlib')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const png2icons = require('png2icons')

const SIZE = 1024

/* Цвета взяты из светлой темы токенов. */
const INK = [26, 27, 24, 255]
const PAPER = [253, 253, 251, 255]
const LINE = [214, 214, 208, 255]
const ACCENT = [43, 92, 74, 255]

function canvas(size, fill) {
  const data = Buffer.alloc(size * size * 4)
  for (let index = 0; index < size * size; index += 1) {
    data[index * 4] = fill[0]
    data[index * 4 + 1] = fill[1]
    data[index * 4 + 2] = fill[2]
    data[index * 4 + 3] = fill[3]
  }
  return data
}

function rect(data, size, x0, y0, width, height, color) {
  const left = Math.max(0, Math.round(x0))
  const top = Math.max(0, Math.round(y0))
  const right = Math.min(size, Math.round(x0 + width))
  const bottom = Math.min(size, Math.round(y0 + height))
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const index = (y * size + x) * 4
      data[index] = color[0]
      data[index + 1] = color[1]
      data[index + 2] = color[2]
      data[index + 3] = color[3]
    }
  }
}

function disc(data, size, cx, cy, radius, color) {
  for (let y = Math.round(cy - radius); y <= Math.round(cy + radius); y += 1) {
    for (let x = Math.round(cx - radius); x <= Math.round(cx + radius); x += 1) {
      if (x < 0 || y < 0 || x >= size || y >= size) continue
      const dx = x - cx
      const dy = y - cy
      if (dx * dx + dy * dy > radius * radius) continue
      const index = (y * size + x) * 4
      data[index] = color[0]
      data[index + 1] = color[1]
      data[index + 2] = color[2]
      data[index + 3] = color[3]
    }
  }
}

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, body) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typed))
  return Buffer.concat([length, typed, crc])
}

/** Кодирует RGBA-буфер в PNG без фильтрации строк. */
function encodePng(data, size) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // бит на канал
  header[9] = 6 // RGBA
  header[10] = 0
  header[11] = 0
  header[12] = 0

  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0
    data.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function draw() {
  const data = canvas(SIZE, INK)

  // Лист.
  const sheetX = SIZE * 0.16
  const sheetY = SIZE * 0.12
  const sheetW = SIZE * 0.68
  const sheetH = SIZE * 0.76
  rect(data, SIZE, sheetX, sheetY, sheetW, sheetH, PAPER)

  // Поле подшивки и два отверстия.
  const railX = sheetX + SIZE * 0.11
  rect(data, SIZE, railX, sheetY, SIZE * 0.006, sheetH, LINE)
  disc(data, SIZE, sheetX + SIZE * 0.055, sheetY + sheetH * 0.3, SIZE * 0.022, LINE)
  disc(data, SIZE, sheetX + SIZE * 0.055, sheetY + sheetH * 0.7, SIZE * 0.022, LINE)

  // Заголовок ПРОТОКОЛ и строки текста.
  const textX = railX + SIZE * 0.05
  const textW = sheetX + sheetW - textX - SIZE * 0.06
  rect(data, SIZE, textX + textW * 0.15, sheetY + sheetH * 0.13, textW * 0.7, SIZE * 0.035, INK)

  const rows = [0.32, 0.42, 0.52, 0.62, 0.72]
  rows.forEach((position, index) => {
    const width = index % 3 === 2 ? textW * 0.55 : textW
    rect(data, SIZE, textX, sheetY + sheetH * position, width, SIZE * 0.017, LINE)
  })

  // Отметка о поручении: строка цветом акцента.
  rect(data, SIZE, textX, sheetY + sheetH * 0.82, textW * 0.75, SIZE * 0.017, ACCENT)

  return encodePng(data, SIZE)
}

const resources = join(__dirname, '..', 'resources')
mkdirSync(resources, { recursive: true })

const png = draw()
writeFileSync(join(resources, 'icon.png'), png)

const ico = png2icons.createICO(png, png2icons.BILINEAR, 0, false, true)
if (!ico) throw new Error('Не удалось собрать icon.ico')
writeFileSync(join(resources, 'icon.ico'), ico)

const icns = png2icons.createICNS(png, png2icons.BILINEAR, 0)
if (!icns) throw new Error('Не удалось собрать icon.icns')
writeFileSync(join(resources, 'icon.icns'), icns)

console.error(`Иконки готовы: ${resources}`)
