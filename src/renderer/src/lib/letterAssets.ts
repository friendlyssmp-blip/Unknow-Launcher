import aUrl from '../../../../logos/a.png'
import cUrl from '../../../../logos/c.png'
import eUrl from '../../../../logos/e.png'
import hUrl from '../../../../logos/h.png'
import kUrl from '../../../../logos/k.png'
import lUrl from '../../../../logos/l.png'
import nUrl from '../../../../logos/n.png'
import oUrl from '../../../../logos/o.png'
import rUrl from '../../../../logos/r.png'
import uUrl from '../../../../logos/app_logo.png'
import wUrl from '../../../../logos/w.png'
import manifest from '../assets/brand/letters.json'

/**
 * Loads the individual letter PNGs once and turns them into clean cut-outs.
 *
 * The source renders carry a dark maroon plate behind the gold glyphs. Painting
 * that plate over the starfield would show a rectangle, so every letter is
 * keyed by luminance: the near-black plate becomes transparent, the gold body
 * and its darker extrusion stay, and the result is cropped to its ink. The
 * manifest keeps the native width and height, used until this finishes or if a
 * letter cannot be processed.
 */
export interface LetterAsset {
  letter: string
  url: string
  width: number
  height: number
  failed: boolean
}

const SOURCES: Record<string, string> = {
  A: aUrl,
  C: cUrl,
  E: eUrl,
  H: hUrl,
  K: kUrl,
  L: lUrl,
  N: nUrl,
  O: oUrl,
  R: rUrl,
  U: uUrl,
  W: wUrl
}

const MANIFEST_HEIGHT = manifest.height
export const LETTER_METRICS = Object.fromEntries(
  Object.entries(manifest.letters).map(([letter, entry]) => [letter, { width: entry.width, height: entry.height }])
)
export const LETTER_KERNING: Record<string, number> = manifest.kerning
export const LETTER_WORD_GAP = manifest.wordGap
export const LETTER_BASELINE = MANIFEST_HEIGHT

let cache: Promise<LetterAsset[]> | null = null

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Could not load ${url}`))
    image.src = url
  })
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** Removes the dark plate, crops the glyph and returns a PNG object URL. */
function cutOut(image: HTMLImageElement): Promise<{ url: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    try {
      const width = image.naturalWidth
      const height = image.naturalHeight
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('No 2D context for letter processing')
      ctx.drawImage(image, 0, 0)
      const frame = ctx.getImageData(0, 0, width, height)
      const data = frame.data

      let left = width
      let top = height
      let right = -1
      let bottom = -1
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4
          if (data[offset + 3] === 0) continue
          const luma = 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2]
          // The plate sits around luma 20, the gold body above 120.
          const alpha = Math.round(clamp01((luma - 34) / 46) * data[offset + 3])
          data[offset + 3] = alpha
          if (alpha > 10) {
            if (x < left) left = x
            if (x > right) right = x
            if (y < top) top = y
            if (y > bottom) bottom = y
          }
        }
      }
      if (right < left || bottom < top) throw new Error('Letter has no visible pixels')
      ctx.putImageData(frame, 0, 0)

      const pad = 3
      const cropLeft = Math.max(0, left - pad)
      const cropTop = Math.max(0, top - pad)
      const cropWidth = Math.min(width, right + pad + 1) - cropLeft
      const cropHeight = Math.min(height, bottom + pad + 1) - cropTop
      const cropped = document.createElement('canvas')
      cropped.width = cropWidth
      cropped.height = cropHeight
      const croppedCtx = cropped.getContext('2d')
      if (!croppedCtx) throw new Error('No 2D context for the letter crop')
      croppedCtx.drawImage(canvas, cropLeft, cropTop, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight)
      cropped.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Could not encode a letter'))
          return
        }
        resolve({ url: URL.createObjectURL(blob), width: cropWidth, height: cropHeight })
      }, 'image/png')
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

/** Processes every unique letter once; the promise is shared by all callers. */
export function prepareLetters(): Promise<LetterAsset[]> {
  if (cache) return cache
  cache = (async () => {
    const assets: LetterAsset[] = []
    for (const [letter, entry] of Object.entries(manifest.letters)) {
      const source = SOURCES[letter]
      const declared = { width: entry.width, height: entry.height }
      if (!source) {
        console.warn(`[intro] No PNG for ${letter}; using the text fallback`)
        assets.push({ letter, url: '', ...declared, failed: true })
        continue
      }
      try {
        const image = await loadImage(source)
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('Empty letter image')
        const cut = await cutOut(image)
        assets.push({ letter, url: cut.url, width: cut.width, height: cut.height, failed: false })
      } catch (error) {
        // The raw PNG is still usable, so this is not treated as a missing
        // letter; only the plate removal failed and the text fallback is not
        // needed.
        console.warn(`[intro] Could not clean the ${letter} letter; using the original PNG`, error)
        assets.push({ letter, url: source, ...declared, failed: false })
      }
      // Let the intro paint while the remaining letters are processed.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const failed = assets.filter((asset) => asset.failed).map((asset) => asset.letter)
    if (failed.length) console.warn(`[intro] Letters using a fallback: ${failed.join(', ')}`)
    return assets
  })()
  return cache
}

export function assetMap(assets: LetterAsset[]): Map<string, LetterAsset> {
  return new Map(assets.map((asset) => [asset.letter, asset]))
}
