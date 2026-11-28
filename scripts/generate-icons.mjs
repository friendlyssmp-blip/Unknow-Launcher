// Builds every app icon from logos/app_logo.png: multi-size .ico, .icns, PNGs,
// the renderer mark and the GitHub social preview. No native tooling needed.
// Usage: node scripts/generate-icons.mjs
import fs from 'node:fs'
import path from 'node:path'
import { blit, canvas, decode, encode, fit, resize, square } from './lib/png.mjs'

const root = path.resolve(import.meta.dirname, '..')
const read = (file) => decode(fs.readFileSync(path.join(root, file)))
const write = (file, buffer) => {
  const target = path.join(root, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, buffer)
  console.log(`  ${file} (${(buffer.length / 1024).toFixed(1)} KB)`)
}

const logo = square(read('logos/app_logo.png'))
const wordmark = read('logos/unknow_launcher.png')
const SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
const pngs = new Map(SIZES.map((size) => [size, encode(size, size, resize(logo, size).data)]))

console.log('PNG sizes')
for (const size of SIZES) {
  if (size === 1024) write('build/icon.png', pngs.get(size))
  else write(`build/icons/${size}x${size}.png`, pngs.get(size))
}
write('src/renderer/src/assets/brand/icon.png', pngs.get(256))
write('docs/app-icon.png', pngs.get(512))

/** ICO with 32-bit BMP entries and PNG for 256 (Windows reads both). */
function icoBuffer(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  const directory = Buffer.alloc(16 * entries.length)
  let offset = header.length + directory.length
  const blobs = []
  entries.forEach((entry, index) => {
    const at = index * 16
    directory[at] = entry.size >= 256 ? 0 : entry.size
    directory[at + 1] = entry.size >= 256 ? 0 : entry.size
    directory[at + 2] = 0
    directory[at + 3] = 0
    directory.writeUInt16LE(1, at + 4)
    directory.writeUInt16LE(32, at + 6)
    directory.writeUInt32LE(entry.data.length, at + 8)
    directory.writeUInt32LE(offset, at + 12)
    offset += entry.data.length
    blobs.push(entry.data)
  })
  return Buffer.concat([header, directory, ...blobs])
}

function bmpEntry(image) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(image.width, 4)
  header.writeInt32LE(image.height * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(0, 16)
  const maskRow = Math.ceil(image.width / 32) * 4
  header.writeUInt32LE(image.width * image.height * 4 + maskRow * image.height, 20)
  const pixels = Buffer.alloc(image.width * image.height * 4)
  for (let y = 0; y < image.height; y++) {
    const sourceRow = image.height - 1 - y
    for (let x = 0; x < image.width; x++) {
      const s = (sourceRow * image.width + x) * 4
      const t = (y * image.width + x) * 4
      pixels[t] = image.data[s + 2]
      pixels[t + 1] = image.data[s + 1]
      pixels[t + 2] = image.data[s]
      pixels[t + 3] = image.data[s + 3]
    }
  }
  const mask = Buffer.alloc(maskRow * image.height)
  return Buffer.concat([header, pixels, mask])
}

const icoSizes = [16, 32, 48, 64, 128, 256]
write(
  'build/icon.ico',
  icoBuffer(
    icoSizes.map((size) => ({
      size,
      data: size === 256 ? pngs.get(256) : bmpEntry(resize(logo, size))
    }))
  )
)

/** ICNS with PNG members, the layout macOS uses for modern icons. */
function icnsBuffer(members) {
  const chunks = members.map((member) => {
    const header = Buffer.alloc(8)
    header.write(member.type, 0, 'ascii')
    header.writeUInt32BE(8 + member.data.length, 4)
    return Buffer.concat([header, member.data])
  })
  const body = Buffer.concat(chunks)
  const header = Buffer.alloc(8)
  header.write('icns', 0, 'ascii')
  header.writeUInt32BE(8 + body.length, 4)
  return Buffer.concat([header, body])
}

write(
  'build/icon.icns',
  icnsBuffer([
    { type: 'icp4', data: pngs.get(16) },
    { type: 'icp5', data: pngs.get(32) },
    { type: 'ic12', data: pngs.get(64) },
    { type: 'ic07', data: pngs.get(128) },
    { type: 'ic08', data: pngs.get(256) },
    { type: 'ic09', data: pngs.get(512) },
    { type: 'ic10', data: pngs.get(1024) }
  ])
)

// GitHub social preview: 1280x640, dark background, wordmark + mark.
console.log('Social preview')
const social = canvas(1280, 640, [18, 15, 14])
const mark = fit(logo, 260, 260 * (logo.height / logo.width))
blit(social, resize({ width: mark.width, height: mark.height, data: mark.data }, 260), 510, 60)
const word = fit(wordmark, 900, Math.round(900 * (wordmark.height / wordmark.width)))
blit(social, word, 190, 380)
write('docs/social-preview.png', encode(social.width, social.height, social.data))
