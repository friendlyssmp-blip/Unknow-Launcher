import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { nativeImage } from 'electron'
import { cacheDir } from '../paths'
import { mainLog } from '../logger'

/**
 * Mod icons arrive from a jar in whatever size the author shipped: 32 px or
 * 1024 px, PNG, GIF or WebP. They are decoded once, shrunk to a small square
 * and written to the cache, so the table never paints a 350 KB PNG at 34 px
 * and an animated icon can never keep a repaint loop alive.
 */

/** Longest edge of a cached icon; the table shows it at 34 px. */
const MAX_EDGE = 128

export function storeIcon(bytes: Buffer): string | undefined {
  try {
    const image = nativeImage.createFromBuffer(bytes, { scaleFactor: 1 })
    if (image.isEmpty()) {
      mainLog.warn('Skipped an icon that did not decode as an image')
      return undefined
    }
    const size = image.getSize()
    const longest = Math.max(size.width, size.height)
    const resized =
      longest > MAX_EDGE
        ? image.resize(
            size.width >= size.height ? { width: MAX_EDGE, quality: 'good' } : { height: MAX_EDGE, quality: 'good' }
          )
        : image
    const png = resized.toPNG()
    if (!png.length) return undefined
    const folder = path.join(cacheDir(), 'mod-icons')
    const hash = crypto.createHash('sha1').update(png).digest('hex').slice(0, 24)
    const target = path.join(folder, `${hash}.png`)
    if (!fs.existsSync(target)) {
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(target, png)
    }
    return `unknow://media/${encodeURIComponent(target)}`
  } catch (error) {
    mainLog.warn('Could not cache a mod icon', error)
    return undefined
  }
}
