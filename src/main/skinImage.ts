import zlib from 'node:zlib'

/**
 * Minecraft only accepts a 64x64 RGBA PNG. Skins picked by users can be the
 * legacy 64x32 layout or HD sheets, so everything is decoded, converted and
 * re-encoded here before it is saved or uploaded. No native dependency: PNG
 * decoding is zlib + the five standard scanline filters.
 */

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

export const SKIN_SIZE = 64
export const MAX_SKIN_BYTES = 24 * 1024

export interface DecodedPng {
  width: number
  height: number
  /** RGBA, 8 bits per channel. */
  data: Buffer
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function channelsFor(colorType: number): number {
  switch (colorType) {
    case 0:
    case 3:
      return 1
    case 2:
      return 3
    case 4:
      return 2
    case 6:
      return 4
    default:
      throw new Error(`Unsupported PNG color type ${colorType}.`)
  }
}

export function decodePng(buffer: Buffer): DecodedPng {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('That file is not a PNG image.')
  }
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 8
  let colorType = 6
  let interlace = 0
  let palette: Buffer | null = null
  let transparency: Buffer | null = null
  const idat: Buffer[] = []
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const start = offset + 8
    const end = start + length
    if (end > buffer.length) throw new Error('That PNG file is truncated.')
    const chunk = buffer.subarray(start, end)
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      bitDepth = chunk[8]
      colorType = chunk[9]
      interlace = chunk[12]
    } else if (type === 'PLTE') {
      palette = chunk
    } else if (type === 'tRNS') {
      transparency = chunk
    } else if (type === 'IDAT') {
      idat.push(chunk)
    } else if (type === 'IEND') {
      break
    }
    offset = end + 4
  }
  if (!width || !height) throw new Error('That PNG file has no image data.')
  if (bitDepth !== 8) throw new Error('Skin PNGs must use 8-bit color.')
  if (interlace !== 0) throw new Error('Interlaced PNGs are not supported. Re-save the image.')
  if (!idat.length) throw new Error('That PNG file has no image data.')

  const channels = channelsFor(colorType)
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * channels
  if (raw.length < (stride + 1) * height) throw new Error('That PNG file is incomplete.')

  const pixels = Buffer.alloc(stride * height)
  let input = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[input++]
    const rowStart = y * stride
    for (let x = 0; x < stride; x++) {
      const value = raw[input + x]
      const left = x >= channels ? pixels[rowStart + x - channels] : 0
      const up = y > 0 ? pixels[rowStart - stride + x] : 0
      const upLeft = y > 0 && x >= channels ? pixels[rowStart - stride + x - channels] : 0
      let next: number
      switch (filter) {
        case 0:
          next = value
          break
        case 1:
          next = value + left
          break
        case 2:
          next = value + up
          break
        case 3:
          next = value + ((left + up) >> 1)
          break
        case 4:
          next = value + paeth(left, up, upLeft)
          break
        default:
          throw new Error('That PNG uses an unknown filter.')
      }
      pixels[rowStart + x] = next & 0xff
    }
    input += stride
  }

  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const source = y * stride + x * channels
      const target = (y * width + x) * 4
      if (colorType === 6) {
        data[target] = pixels[source]
        data[target + 1] = pixels[source + 1]
        data[target + 2] = pixels[source + 2]
        data[target + 3] = pixels[source + 3]
      } else if (colorType === 2) {
        data[target] = pixels[source]
        data[target + 1] = pixels[source + 1]
        data[target + 2] = pixels[source + 2]
        data[target + 3] = 255
      } else if (colorType === 3) {
        if (!palette) throw new Error('That PNG is missing its color palette.')
        const index = pixels[source] * 3
        data[target] = palette[index] ?? 0
        data[target + 1] = palette[index + 1] ?? 0
        data[target + 2] = palette[index + 2] ?? 0
        data[target + 3] = transparency && pixels[source] < transparency.length ? transparency[pixels[source]] : 255
      } else if (colorType === 4) {
        const gray = pixels[source]
        data[target] = gray
        data[target + 1] = gray
        data[target + 2] = gray
        data[target + 3] = pixels[source + 1]
      } else {
        const gray = pixels[source]
        data[target] = gray
        data[target + 1] = gray
        data[target + 2] = gray
        data[target + 3] = 255
      }
    }
  }
  return { width, height, data }
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = -1
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

export function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function copyRegion(
  source: Buffer,
  sourceWidth: number,
  from: [number, number, number, number],
  target: Buffer,
  targetWidth: number,
  to: [number, number]
): void {
  const [sx, sy, w, h] = from
  const [tx, ty] = to
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = ((sy + y) * sourceWidth + sx + x) * 4
      const t = ((ty + y) * targetWidth + tx + x) * 4
      source.copy(target, t, s, s + 4)
    }
  }
}

/**
 * Legacy 64x32 skins lack the left leg/arm. The usual conversion mirrors the
 * right limbs into the new regions so the result is a valid 64x64 texture.
 */
function expandLegacySkin(source: Buffer): Buffer {
  const target = Buffer.alloc(SKIN_SIZE * SKIN_SIZE * 4)
  // Copy the legacy sheet into the top half, then mirror the limbs.
  copyRegion(source, 64, [0, 0, 64, 32], target, 64, [0, 0])
  copyRegion(source, 64, [4, 16, 4, 4], target, 64, [20, 48])
  copyRegion(source, 64, [8, 16, 4, 4], target, 64, [24, 48])
  copyRegion(source, 64, [0, 20, 4, 12], target, 64, [24, 52])
  copyRegion(source, 64, [4, 20, 4, 12], target, 64, [20, 52])
  copyRegion(source, 64, [8, 20, 4, 12], target, 64, [16, 52])
  copyRegion(source, 64, [12, 20, 4, 12], target, 64, [28, 52])
  copyRegion(source, 64, [44, 16, 4, 4], target, 64, [36, 48])
  copyRegion(source, 64, [48, 16, 4, 4], target, 64, [40, 48])
  copyRegion(source, 64, [40, 20, 4, 12], target, 64, [40, 52])
  copyRegion(source, 64, [44, 20, 4, 12], target, 64, [36, 52])
  copyRegion(source, 64, [48, 20, 4, 12], target, 64, [32, 52])
  copyRegion(source, 64, [52, 20, 4, 12], target, 64, [44, 52])
  return target
}

/** Nearest neighbor keeps pixel art crisp; no smoothing anywhere. */
function resample(image: DecodedPng, size: number): Buffer {
  const target = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    const sy = Math.min(image.height - 1, Math.floor((y * image.height) / size))
    for (let x = 0; x < size; x++) {
      const sx = Math.min(image.width - 1, Math.floor((x * image.width) / size))
      const s = (sy * image.width + sx) * 4
      const t = (y * size + x) * 4
      image.data.copy(target, t, s, s + 4)
    }
  }
  return target
}

export interface NormalizedSkin {
  buffer: Buffer
  width: number
  height: number
  /** Set when the source had to be converted (legacy, HD or non-RGBA). */
  note?: string
}

/**
 * Turns any supported skin PNG into the 64x64 RGBA file Minecraft accepts.
 * Throws a user-facing message when the file cannot be a skin at all.
 */
export function normalizeSkinPng(buffer: Buffer): NormalizedSkin {
  const image = decodePng(buffer)
  const square = image.width === image.height
  let rgba: Buffer
  let note: string | undefined
  if (image.width === 64 && image.height === 32) {
    rgba = expandLegacySkin(image.data)
    note = 'Converted the legacy 64x32 layout to 64x64.'
  } else if (image.width === 64 && image.height === 64) {
    rgba = image.data
  } else if (square && image.width >= 16) {
    rgba = resample(image, SKIN_SIZE)
    note = `Resized the ${image.width}x${image.height} texture to 64x64.`
  } else {
    throw new Error(
      `Skins must be square or the legacy 64x32 layout. This file is ${image.width}x${image.height}.`
    )
  }
  const encoded = encodePng(SKIN_SIZE, SKIN_SIZE, rgba)
  if (encoded.length > MAX_SKIN_BYTES) {
    throw new Error(
      `The converted skin is ${Math.round(encoded.length / 1024)} KB, over Minecraft's 24 KB limit. Try a simpler image.`
    )
  }
  return { buffer: encoded, width: SKIN_SIZE, height: SKIN_SIZE, note }
}

export function normalizeSkinDataUrl(dataUrl: string): NormalizedSkin & { dataUrl: string } {
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl.trim())
  if (!match || match[1].toLowerCase() !== 'png') {
    throw new Error('Skins must be PNG images.')
  }
  const normalized = normalizeSkinPng(Buffer.from(match[2], 'base64'))
  return { ...normalized, dataUrl: `data:image/png;base64,${normalized.buffer.toString('base64')}` }
}
