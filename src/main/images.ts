import fs from 'node:fs'
import path from 'node:path'

/**
 * Image slots (instance icon, instance banner, group banner) accept PNG, JPEG,
 * animated GIF and animated WebP. The system icon stays static PNG so Windows
 * never animates the taskbar button.
 */

/**
 * Width and height read from the header alone. The icon service uses it to know
 * whether a thumbnail is worth building, for every format, without decoding the
 * picture in the main process.
 */
export function imageDimensions(buffer: Buffer): { width: number; height: number } {
  try {
    return readSize(buffer)
  } catch {
    return { width: 0, height: 0 }
  }
}

export type ImageFormat = 'png' | 'jpg' | 'gif' | 'webp'

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024
export const ANIMATED_FORMATS: ImageFormat[] = ['gif', 'webp']

export interface ImageInfo {
  format: ImageFormat
  width: number
  height: number
  animated: boolean
  bytes: number
}

function readSize(buffer: Buffer): { width: number; height: number } {
  const signature = buffer.subarray(0, 8).toString('hex')
  if (signature === '89504e470d0a1a0a') {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  const head = buffer.toString('ascii', 0, 6)
  if (head === 'GIF87a' || head === 'GIF89a') {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) }
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buffer.toString('ascii', 12, 16)
    if (kind === 'VP8X') {
      return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) }
    }
    if (kind === 'VP8 ') {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff }
    }
    if (kind === 'VP8L') {
      const bits = buffer.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
  }
  if (signature.startsWith('ffd8')) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++
        continue
      }
      const marker = buffer[offset + 1]
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) }
      }
      const length = buffer.readUInt16BE(offset + 2)
      if (length <= 0) break
      offset += 2 + length
    }
  }
  return { width: 0, height: 0 }
}

function detectFormat(buffer: Buffer): ImageFormat | null {
  if (buffer.length < 16) return null
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'jpg'
  const head = buffer.toString('ascii', 0, 6)
  if (head === 'GIF87a' || head === 'GIF89a') return 'gif'
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  return null
}

/** Validates format, size and (when available) dimensions before copying. */
export function inspectImageFile(file: string, options: { allowAnimated?: boolean } = {}): ImageInfo {
  const allowAnimated = options.allowAnimated !== false
  const stat = fs.statSync(file)
  if (!stat.isFile()) throw new Error('That path is not a file.')
  if (stat.size > MAX_IMAGE_BYTES) {
    throw new Error('That image is larger than 12 MB. Pick a smaller one.')
  }
  const buffer = fs.readFileSync(file)
  const format = detectFormat(buffer)
  if (!format) throw new Error('Use a PNG, JPG, GIF or WebP image.')
  if (!allowAnimated && ANIMATED_FORMATS.includes(format)) {
    throw new Error('Animated images are not allowed for this slot. Use a PNG or JPG.')
  }
  let width = 0
  let height = 0
  try {
    const size = readSize(buffer)
    width = size.width
    height = size.height
  } catch {
    // A truncated header still names a usable image; the dimensions are optional.
  }
  return { format, width, height, animated: ANIMATED_FORMATS.includes(format), bytes: stat.size }
}

/** Copies the image next to the target's base name, dropping old versions. */
export function importImage(
  sourcePath: string,
  targetBase: string,
  options?: { allowAnimated?: boolean }
): string {
  const info = inspectImageFile(sourcePath, options)
  const extension = info.format === 'jpg' ? 'jpg' : info.format
  const target = `${targetBase}.${extension}`
  fs.mkdirSync(path.dirname(target), { recursive: true })
  // The copy lands next to the target and is renamed into place, so a failed
  // copy no longer deletes the icon the instance already had.
  const temp = `${target}.${process.pid}.tmp`
  try {
    fs.copyFileSync(sourcePath, temp)
    try {
      fs.renameSync(temp, target)
    } catch (error) {
      const code = (error as { code?: string }).code
      if (!code || !['EPERM', 'EACCES', 'EBUSY', 'EEXIST'].includes(code)) throw error
      // Windows keeps a handle on the old image for a moment.
      fs.rmSync(target, { force: true })
      fs.renameSync(temp, target)
    }
  } catch (error) {
    try {
      fs.rmSync(temp, { force: true })
    } catch {
      // Nothing else to clean up.
    }
    const code = (error as { code?: string }).code
    if (code === 'ENOSPC') throw new Error('The disk is full, so the image could not be saved.')
    if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') {
      throw new Error('Windows is using that file. Close the instance folder and try again.')
    }
    throw new Error('That image could not be saved. Pick another file.')
  }
  for (const stale of ['png', 'jpg', 'jpeg', 'gif', 'webp']) {
    const candidate = `${targetBase}.${stale}`
    if (candidate !== target) fs.rmSync(candidate, { force: true })
  }
  return target
}

export function removeImages(targetBase: string): void {
  for (const extension of ['png', 'jpg', 'jpeg', 'gif', 'webp']) {
    fs.rmSync(`${targetBase}.${extension}`, { force: true })
  }
}

/** Media URL for a stored image path, reusing the launcher protocol. */
export function imageMediaUrl(file: string | undefined): string | undefined {
  if (!file) return undefined
  return `/media/${encodeURIComponent(path.resolve(file))}`
}
