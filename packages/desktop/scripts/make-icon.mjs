// Crea build/icon.ico per l'installer dall'icona della mod (PNG 512x512), senza dipendenze:
// legge il PNG, lo riduce a ogni dimensione con la media dei pixel e scrive un ICO.
// La 256 è un PNG; le altre sono bitmap, il formato che leggono anche gli strumenti più vecchi (NSIS, GDI+).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync, inflateSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const SOURCE = join(here, '../../../mod/.claude-plugin/icon.png')
const TARGET = join(here, '../build/icon.ico')
const SIZES = [256, 128, 64, 48, 32, 24, 16]

/** Pixel RGBA di un PNG a 8 bit, RGB o RGBA, non interlacciato. */
function decodePng(file) {
  if (file.readUInt32BE(0) !== 0x89504e47) throw new Error('non è un PNG')
  let width = 0
  let height = 0
  let channels = 0
  const idat = []
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at)
    const type = file.toString('latin1', at + 4, at + 8)
    const data = file.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      const [depth, color, , , interlace] = data.subarray(8)
      channels = { 2: 3, 6: 4 }[color] ?? 0
      if (depth !== 8 || channels === 0 || interlace !== 0) throw new Error('serve un PNG RGB o RGBA a 8 bit, non interlacciato')
    } else if (type === 'IDAT') {
      idat.push(data)
    }
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(width * height * 4)
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? row[i - channels] : 0
      const up = previous[i]
      const upLeft = i >= channels ? previous[i - channels] : 0
      const paeth = () => {
        const p = left + up - upLeft
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)]
        return a <= b && a <= c ? left : b <= c ? up : upLeft
      }
      const add = [0, left, up, (left + up) >> 1, paeth()][filter]
      if (add === undefined) throw new Error(`filtro PNG sconosciuto: ${filter}`)
      row[i] = (row[i] + add) & 0xff
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      pixels[o] = row[x * channels]
      pixels[o + 1] = row[x * channels + 1]
      pixels[o + 2] = row[x * channels + 2]
      pixels[o + 3] = channels === 4 ? row[x * channels + 3] : 255
    }
    previous = row
  }
  return { width, height, pixels }
}

/**
 * Riduzione con la media dei pixel di ogni riquadro: nitida per fattori interi come 512 → 32.
 * I colori sono pesati per l'alfa, così i pixel trasparenti non scuriscono i bordi.
 */
function resize({ width, height, pixels }, size) {
  const out = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [x0, x1] = [Math.floor((x * width) / size), Math.floor(((x + 1) * width) / size)]
      const [y0, y1] = [Math.floor((y * height) / size), Math.floor(((y + 1) * height) / size)]
      const sum = [0, 0, 0, 0]
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const p = (sy * width + sx) * 4
          const alpha = pixels[p + 3]
          for (let c = 0; c < 3; c++) sum[c] += pixels[p + c] * alpha
          sum[3] += alpha
        }
      }
      const o = (y * size + x) * 4
      for (let c = 0; c < 3; c++) out[o + c] = sum[3] === 0 ? 0 : Math.round(sum[c] / sum[3])
      out[o + 3] = Math.round(sum[3] / ((x1 - x0) * (y1 - y0)))
    }
  }
  return out
}

function encodePng(size, rgba) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit per canale
  header[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

/** Bitmap a 32 bit per un ICO: intestazione con altezza doppia, righe dal basso in BGRA, maschera vuota. */
function encodeBmp(size, rgba) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // colore più maschera
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4
      const to = ((size - 1 - y) * size + x) * 4
      pixels[to] = rgba[from + 2]
      pixels[to + 1] = rgba[from + 1]
      pixels[to + 2] = rgba[from]
      pixels[to + 3] = rgba[from + 3]
    }
  }
  // La maschera AND (1 bit per pixel, righe allineate a 32 bit) resta a zero: decide il canale alfa.
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size)
  return Buffer.concat([header, pixels, mask])
}

/** ICO: intestazione, una voce di 16 byte per immagine, poi le immagini. 0 vuol dire 256. */
function encodeIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + 16 * images.length
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16)
    entry[0] = size === 256 ? 0 : size
    entry[1] = size === 256 ? 0 : size
    entry.writeUInt16LE(1, 4) // piani
    entry.writeUInt16LE(32, 6) // bit per pixel
    entry.writeUInt32LE(data.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += data.length
    return entry
  })
  return Buffer.concat([header, ...entries, ...images.map(i => i.data)])
}

const image = decodePng(readFileSync(SOURCE))
const ico = encodeIco(
  SIZES.map(size => {
    const rgba = resize(image, size)
    return { size, data: size === 256 ? encodePng(size, rgba) : encodeBmp(size, rgba) }
  }),
)
mkdirSync(dirname(TARGET), { recursive: true })
writeFileSync(TARGET, ico)
console.log(`icona scritta: ${TARGET} (${SIZES.join(', ')} px, ${ico.length} byte)`)
