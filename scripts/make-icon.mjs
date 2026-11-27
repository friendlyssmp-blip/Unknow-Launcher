// Generates build/icon.png without any image dependencies.
// Renders a rounded dark tile with an orange cube mark at 512x512.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const SIZE = 512
const SS = 3 // supersampling
const data = Buffer.alloc(SIZE * SIZE * 4)

function crc32(buffer) {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < buffer.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buffer[i]) & 0xff]
  return (crc ^ -1) >>> 0
}

function chunk(type, payload) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(payload.length, 0)
  const name = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, payload])), 0)
  return Buffer.concat([length, name, payload, crc])
}

function roundedRect(x, y, left, top, right, bottom, radius) {
  const cx = Math.min(Math.max(x, left + radius), right - radius)
  const cy = Math.min(Math.max(y, top + radius), bottom - radius)
  const dx = x - cx
  const dy = y - cy
  if (x >= left && x <= right && y >= top && y <= bottom) {
    if ((x < left + radius || x > right - radius) && (y < top + radius || y > bottom - radius)) {
      return dx * dx + dy * dy <= radius * radius ? 1 : 0
    }
    return 1
  }
  return 0
}

function face(cx, cy, ax, ay, bx, by, px, py) {
  // Barycentric test for triangle (a, b, p) in 2D
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
  const d2 = (cx - bx) * (ay - by) - (ax - bx) * (cy - by)
  const d3 = (px - ax) * (by - ay) - (bx - ax) * (py - ay)
  return d1 * d2 >= 0 && d3 * d2 >= 0 ? 1 : 0
}

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const px = x + (sx + 0.5) / SS
        const py = y + (sy + 0.5) / SS
        let sr = 0
        let sg = 0
        let sb = 0
        let sa = 0

        // dark rounded tile
        if (roundedRect(px, py, 8, 8, 504, 504, 116)) {
          const shade = 16 + Math.round(8 * (1 - py / SIZE))
          sr = shade
          sg = shade
          sb = shade
          sa = 255
        }

        // subtle inner border
        const border = roundedRect(px, py, 8, 8, 504, 504, 116) && !roundedRect(px, py, 15, 15, 497, 497, 110)
        if (border) {
          sr = 46
          sg = 46
          sb = 46
          sa = 255
        }

        // orange rounded square
        if (roundedRect(px, py, 96, 96, 416, 416, 88)) {
          const t = Math.min(1, Math.max(0, (px + py - 192) / 448))
          sr = Math.round(255 - 34 * t)
          sg = Math.round(134 - 41 * t)
          sb = Math.round(72 - 36 * t)
          sa = 255
          // top highlight
          if (roundedRect(px, py, 96, 96, 416, 416, 88) && py < 150) {
            sr = Math.min(255, sr + 16)
            sg = Math.min(255, sg + 16)
            sb = Math.min(255, sb + 12)
          }
        }

        // white "U" glyph built from rounded bars
        const leftBar = roundedRect(px, py, 164, 152, 214, 330, 25)
        const rightBar = roundedRect(px, py, 298, 152, 348, 330, 25)
        const bottomBar = roundedRect(px, py, 164, 280, 348, 334, 27)
        const notch = roundedRect(px, py, 214, 154, 298, 280, 0)
        if ((leftBar || rightBar || bottomBar) && !notch) {
          sr = 250
          sg = 250
          sb = 250
          sa = 255
        }

        r += sr
        g += sg
        b += sb
        a += sa
      }
    }
    const samples = SS * SS
    const offset = (y * SIZE + x) * 4
    data[offset] = Math.round(r / samples)
    data[offset + 1] = Math.round(g / samples)
    data[offset + 2] = Math.round(b / samples)
    data[offset + 3] = Math.round(a / samples)
  }
}

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0
  data.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4)
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8
ihdr[9] = 6
ihdr[10] = 0
ihdr[11] = 0
ihdr[12] = 0

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])

const target = path.resolve('build', 'icon.png')
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, png)
console.log(`Wrote ${target} (${png.length} bytes)`)
