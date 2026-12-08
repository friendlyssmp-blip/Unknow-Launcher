import zlib from 'node:zlib'

/** Minimal PNG decode/encode used by the icon generator (8-bit, non-interlaced). */

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

export function decode(buffer) {
  let offset = 8
  let width = 0
  let height = 0
  let colorType = 6
  let palette = null
  let alpha = null
  const idat = []
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[12] !== 0) throw new Error('Only 8-bit non-interlaced PNGs are supported')
      colorType = data[9]
    } else if (type === 'PLTE') palette = data
    else if (type === 'tRNS') alpha = data
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    offset += length + 12
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 1
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(stride * height)
  let input = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[input++]
    const row = y * stride
    for (let x = 0; x < stride; x++) {
      const value = raw[input + x]
      const left = x >= channels ? pixels[row + x - channels] : 0
      const up = y > 0 ? pixels[row - stride + x] : 0
      const upLeft = y > 0 && x >= channels ? pixels[row - stride + x - channels] : 0
      let next = value
      if (filter === 1) next += left
      else if (filter === 2) next += up
      else if (filter === 3) next += (left + up) >> 1
      else if (filter === 4) next += paeth(left, up, upLeft)
      pixels[row + x] = next & 0xff
    }
    input += stride
  }
  const rgba = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const s = i * channels
    const t = i * 4
    if (colorType === 6) {
      rgba[t] = pixels[s]
      rgba[t + 1] = pixels[s + 1]
      rgba[t + 2] = pixels[s + 2]
      rgba[t + 3] = pixels[s + 3]
    } else if (colorType === 2) {
      rgba[t] = pixels[s]
      rgba[t + 1] = pixels[s + 1]
      rgba[t + 2] = pixels[s + 2]
      rgba[t + 3] = 255
    } else if (colorType === 3) {
      const index = pixels[s] * 3
      rgba[t] = palette[index]
      rgba[t + 1] = palette[index + 1]
      rgba[t + 2] = palette[index + 2]
      rgba[t + 3] = alpha && pixels[s] < alpha.length ? alpha[pixels[s]] : 255
    } else if (colorType === 4) {
      rgba[t] = pixels[s]
      rgba[t + 1] = pixels[s]
      rgba[t + 2] = pixels[s]
      rgba[t + 3] = pixels[s + 1]
    } else {
      rgba[t] = pixels[s]
      rgba[t + 1] = pixels[s]
      rgba[t + 2] = pixels[s]
      rgba[t + 3] = 255
    }
  }
  return { width, height, data: rgba }
}

const CRC = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer) {
  let crc = -1
  for (const byte of buffer) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

export function encode(width, height, rgba) {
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
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** Nearest neighbor: the logo is pixel art, so no smoothing. */
export function resize(image, size) {
  const target = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    const sy = Math.min(image.height - 1, Math.floor((y * image.height) / size))
    for (let x = 0; x < size; x++) {
      const sx = Math.min(image.width - 1, Math.floor((x * image.width) / size))
      const s = (sy * image.width + sx) * 4
      image.data.copy(target, (y * size + x) * 4, s, s + 4)
    }
  }
  return { width: size, height: size, data: target }
}

/** Pads a portrait logo onto a square canvas filled with its corner color. */
export function square(image) {
  const size = Math.max(image.width, image.height)
  const target = Buffer.alloc(size * size * 4)
  // Corners of the source are transparent, so sample an opaque pixel near the
  // middle-left edge instead of trusting pixel (0, 0).
  let background = [30, 10, 8, 255]
  for (let x = 0; x < image.width && background[3] === 255; x++) {
    const at = (Math.floor(image.height / 2) * image.width + x) * 4
    if (image.data[at + 3] > 200) {
      background = [image.data[at], image.data[at + 1], image.data[at + 2], 255]
      break
    }
  }
  for (let i = 0; i < size * size; i++) {
    target[i * 4] = background[0]
    target[i * 4 + 1] = background[1]
    target[i * 4 + 2] = background[2]
    target[i * 4 + 3] = 255
  }
  const offsetX = Math.floor((size - image.width) / 2)
  const offsetY = Math.floor((size - image.height) / 2)
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const s = (y * image.width + x) * 4
      if (image.data[s + 3] === 0) continue
      const t = ((y + offsetY) * size + x + offsetX) * 4
      target[t] = image.data[s]
      target[t + 1] = image.data[s + 1]
      target[t + 2] = image.data[s + 2]
      target[t + 3] = image.data[s + 3]
    }
  }
  return { width: size, height: size, data: target }
}

export function canvas(width, height, color) {
  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = color[0]
    data[i * 4 + 1] = color[1]
    data[i * 4 + 2] = color[2]
    data[i * 4 + 3] = 255
  }
  return { width, height, data }
}

export function blit(target, source, left, top, opacity = 1) {
  for (let y = 0; y < source.height; y++) {
    const ty = top + y
    if (ty < 0 || ty >= target.height) continue
    for (let x = 0; x < source.width; x++) {
      const tx = left + x
      if (tx < 0 || tx >= target.width) continue
      const s = (y * source.width + x) * 4
      const alpha = (source.data[s + 3] / 255) * opacity
      if (alpha <= 0) continue
      const t = (ty * target.width + tx) * 4
      target.data[t] = Math.round(source.data[s] * alpha + target.data[t] * (1 - alpha))
      target.data[t + 1] = Math.round(source.data[s + 1] * alpha + target.data[t + 1] * (1 - alpha))
      target.data[t + 2] = Math.round(source.data[s + 2] * alpha + target.data[t + 2] * (1 - alpha))
      target.data[t + 3] = 255
    }
  }
  return target
}

/**
 * High-quality resize: each target pixel averages the source pixels under it
 * (area filter, alpha-weighted), so a 919 px logo scaled to 16 px stays sharp
 * instead of dropping whole rows like nearest-neighbour does. Every brand
 * image goes through this; the old pixel-art path is gone.
 */
export function resample(image, width, height) {
  if (width === image.width && height === image.height) return image
  const target = Buffer.alloc(width * height * 4)
  const scaleX = image.width / width
  const scaleY = image.height / height
  for (let y = 0; y < height; y++) {
    const top = y * scaleY
    const bottom = Math.min(image.height, (y + 1) * scaleY)
    for (let x = 0; x < width; x++) {
      const left = x * scaleX
      const right = Math.min(image.width, (x + 1) * scaleX)
      let r = 0
      let g = 0
      let b = 0
      let alphaWeight = 0
      let coverage = 0
      for (let sy = Math.floor(top); sy < Math.max(Math.floor(top) + 1, Math.ceil(bottom)); sy++) {
        if (sy >= image.height) break
        const overlapY = Math.min(bottom, sy + 1) - Math.max(top, sy)
        if (overlapY <= 0) continue
        for (let sx = Math.floor(left); sx < Math.max(Math.floor(left) + 1, Math.ceil(right)); sx++) {
          if (sx >= image.width) break
          const overlapX = Math.min(right, sx + 1) - Math.max(left, sx)
          if (overlapX <= 0) continue
          const area = overlapX * overlapY
          const s = (sy * image.width + sx) * 4
          const alpha = image.data[s + 3] / 255
          r += image.data[s] * alpha * area
          g += image.data[s + 1] * alpha * area
          b += image.data[s + 2] * alpha * area
          alphaWeight += alpha * area
          coverage += area
        }
      }
      const t = (y * width + x) * 4
      if (alphaWeight > 0) {
        target[t] = Math.round(r / alphaWeight)
        target[t + 1] = Math.round(g / alphaWeight)
        target[t + 2] = Math.round(b / alphaWeight)
      }
      target[t + 3] = coverage > 0 ? Math.round((alphaWeight / coverage) * 255) : 0
    }
  }
  return { width, height, data: target }
}

/** Bounding box of every pixel `isInk` accepts, or the whole image. */
export function bounds(image, isInk) {
  let left = image.width
  let top = image.height
  let right = -1
  let bottom = -1
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const s = (y * image.width + x) * 4
      if (!isInk(image.data, s)) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < left || bottom < top) return { left: 0, top: 0, width: image.width, height: image.height }
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}

/** Copies a rectangle out of an image. */
export function crop(image, rect) {
  const data = Buffer.alloc(rect.width * rect.height * 4)
  for (let y = 0; y < rect.height; y++) {
    const s = ((y + rect.top) * image.width + (rect.left + 0)) * 4
    image.data.copy(data, y * rect.width * 4, s, s + rect.width * 4)
  }
  return { width: rect.width, height: rect.height, data }
}

/** Scales an image without preserving aspect ratio (used for the wordmark). */
export function fit(image, width, height) {
  const target = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.floor((y * image.height) / height))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.floor((x * image.width) / width))
      const s = (sy * image.width + sx) * 4
      image.data.copy(target, (y * width + x) * 4, s, s + 4)
    }
  }
  return { width, height, data: target }
}
