import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { nativeImage } from 'electron'
import { cacheDir, ensureDir } from './paths'
import { mainLog } from './logger'
import type { ThemePalette } from '../shared/types'

/**
 * Reads the background image at 48x48 in the main process (Chromium decodes it
 * natively, so a GIF or a huge PNG never blocks the renderer), then picks the
 * dominant colour and a partner colour with a small colour histogram. The
 * result is cached on disk by content hash, so an unchanged image is read once.
 */


const CACHE_DIR = (): string => path.join(cacheDir(), 'theme')

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function hex(r: number, g: number, b: number): string {
  const part = (value: number): string => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hue = ((h % 1) + 1) % 1
  if (s === 0) {
    const gray = l * 255
    return { r: gray, g: gray, b: gray }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (t: number): number => {
    let value = t
    if (value < 0) value += 1
    if (value > 1) value -= 1
    if (value < 1 / 6) return p + (q - p) * 6 * value
    if (value < 1 / 2) return q
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
    return p
  }
  return { r: channel(hue + 1 / 3) * 255, g: channel(hue) * 255, b: channel(hue - 1 / 3) * 255 }
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return { h, s, l }
}

function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (value: number): number => {
    const c = clamp(value, 0, 255) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** Buckets the 48x48 thumbnail into 4 bits per channel and scores the buckets. */
function pickColours(bitmap: Buffer): { accent: string; secondary: string; darkness: number } | null {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
  let total = 0
  for (let index = 0; index + 3 < bitmap.length; index += 4) {
    // Electron hands out BGRA, not RGBA.
    const b = bitmap[index]
    const g = bitmap[index + 1]
    const r = bitmap[index + 2]
    const a = bitmap[index + 3]
    if (a < 32) continue
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bucket = buckets.get(key)
    if (bucket) {
      bucket.count += 1
      bucket.r += r
      bucket.g += g
      bucket.b += b
    } else {
      buckets.set(key, { count: 1, r, g, b })
    }
    total += 1
  }
  if (!total) return null

  const scored = [...buckets.values()]
    .map((bucket) => {
      const r = bucket.r / bucket.count
      const g = bucket.g / bucket.count
      const b = bucket.b / bucket.count
      const { s, l } = rgbToHsl(r, g, b)
      // A useful accent is saturated and mid-light: a black sky or a white
      // wall would otherwise win and every theme would look the same.
      const weight = bucket.count / total
      const score = weight * (0.25 + s) * (1 - Math.abs(l - 0.55))
      return { r, g, b, s, l, score }
    })
    .sort((a, b) => b.score - a.score)

  const best = scored[0]
  if (!best) return null
  const { h, s, l } = rgbToHsl(best.r, best.g, best.b)
  const accentRgb = hslToRgb(h, clamp(s, 0.45, 0.95), clamp(l, 0.45, 0.66))
  const accent = hex(accentRgb.r, accentRgb.g, accentRgb.b)
  const partnerRgb = hslToRgb(h + 0.06, clamp(s, 0.4, 0.9), clamp(l + 0.08, 0.45, 0.72))
  const partner = hex(partnerRgb.r, partnerRgb.g, partnerRgb.b)

  // Average brightness decides how much the image has to be dimmed.
  let luminance = 0
  let counted = 0
  for (let index = 0; index + 3 < bitmap.length; index += 4) {
    if (bitmap[index + 3] < 32) continue
    luminance += relativeLuminance(bitmap[index + 2], bitmap[index + 1], bitmap[index])
    counted += 1
  }
  const average = counted ? luminance / counted : 0.2
  return { accent, secondary: partner, darkness: clamp(1 - average, 0, 1) }
}

function cacheFile(file: string): string {
  let stat: fs.Stats | null = null
  try {
    stat = fs.statSync(file)
  } catch {
    stat = null
  }
  const key = crypto
    .createHash('sha1')
    .update(`${file}:${stat?.size ?? 0}:${Math.round(stat?.mtimeMs ?? 0)}`)
    .digest('hex')
    .slice(0, 16)
  return path.join(CACHE_DIR(), `${key}.json`)
}

export async function paletteFromImage(file: string | null): Promise<ThemePalette | null> {
  if (!file) return null
  if (!fs.existsSync(file)) return null
  const cached = cacheFile(file)
  try {
    const raw = fs.readFileSync(cached, 'utf-8')
    const parsed = JSON.parse(raw) as ThemePalette
    if (parsed && typeof parsed.accent === 'string') return parsed
  } catch {
    // No cache entry yet.
  }

  try {
    const image = await nativeImage.createThumbnailFromPath(file, { width: 48, height: 48 })
    if (image.isEmpty()) return null
    const size = image.getSize()
    if (!size.width || !size.height) return null
    const picked = pickColours(image.toBitmap())
    if (!picked) return null
    const palette: ThemePalette = {
      accent: picked.accent,
      secondary: picked.secondary,
      // A darker image asks for a lighter veil and the other way round.
      veil: picked.darkness > 0.55 ? '#EAF0FF' : '#04060D',
      darkness: picked.darkness,
      dim: clamp(0.35 + picked.darkness * 0.35, 0.35, 0.7),
      blur: 14,
      from: 'image'
    }
    try {
      ensureDir(path.dirname(cached))
      fs.writeFileSync(cached, JSON.stringify(palette), 'utf-8')
    } catch (error) {
      mainLog.warn('The palette cache could not be written', error)
    }
    return palette
  } catch (error) {
    mainLog.warn(`Could not read a palette from ${path.basename(file)}`, error)
    return null
  }
}
