import { BrowserWindow } from 'electron'
import { mainLog } from './logger'
import { imageFormat, isAnimatedImage, mimeFor } from '../shared/imageFormat'

/**
 * Turning one downloaded picture into the size a slot draws.
 *
 * Two decoders, cheapest first:
 * - `nativeImage`, in-process, for PNG and JPEG;
 * - a hidden, disposable window that asks Chromium for the rest (WebP, GIF,
 *   AVIF). Creating a renderer is not free, so it is built on demand and
 *   destroyed a few seconds after the last picture, yet it is created at most
 *   once per batch of thumbnails.
 *
 * An animated picture is only flattened when the slot is an icon (128 px): at
 * that size motion is invisible and a still first frame costs nothing, while a
 * large banner keeps its animation and its original bytes.
 */

/** Chromium's decoder is a renderer round trip: only small pictures go through it. */
const MAX_CHROMIUM_BYTES = 4 * 1024 * 1024
/** A still frame is acceptable up to the icon size and no further. */
const MAX_FLATTEN_WIDTH = 256

let decoder: BrowserWindow | null = null
let idleTimer: NodeJS.Timeout | null = null
let opening: Promise<BrowserWindow | null> | null = null

function scheduleDispose(): void {
  if (idleTimer) clearTimeout(idleTimer)
  // Long enough to cover a page of results, short enough to give the memory back.
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (decoder && !decoder.isDestroyed()) decoder.destroy()
    decoder = null
  }, 5000)
  idleTimer.unref?.()
}

async function decoderWindow(): Promise<BrowserWindow | null> {
  if (decoder && !decoder.isDestroyed()) return decoder
  if (opening) return opening
  opening = (async () => {
    try {
      const win = new BrowserWindow({
        show: false,
        width: 40,
        height: 40,
        skipTaskbar: true,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false
        }
      })
      win.setMenuBarVisibility(false)
      await win.loadURL('about:blank')
      decoder = win
      return win
    } catch (error) {
      mainLog.warn('Could not open the image decoder window', error)
      return null
    } finally {
      opening = null
    }
  })()
  return opening
}

/** Closes the hidden decoder; called when the launcher quits. */
export function disposeImageDecoder(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  if (decoder && !decoder.isDestroyed()) decoder.destroy()
  decoder = null
}

const RASTERIZE = `(async (source, width) => {
  const image = new Image()
  image.src = source
  try {
    await image.decode()
  } catch {
    return null
  }
  const natural = image.naturalWidth || image.width
  if (!natural) return null
  const scale = Math.min(1, width / natural)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(natural * scale))
  canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
})`

/**
 * Resizes one picture to `width` and returns PNG bytes, or null when the slot
 * should keep the original file (animated banner, too big, decoder refused).
 */
export async function thumbnailBuffer(
  buffer: Buffer,
  width: number,
  native: (buffer: Buffer, width: number) => Buffer | null
): Promise<Buffer | null> {
  const format = imageFormat(buffer)
  if (format === 'unknown') return null
  const animated = isAnimatedImage(buffer)
  if (animated && width > MAX_FLATTEN_WIDTH) return null

  if (format === 'png' || format === 'jpeg') {
    const resized = native(buffer, width)
    if (resized) return resized
  }
  if (buffer.length > MAX_CHROMIUM_BYTES) return null

  const win = await decoderWindow()
  if (!win) return null
  try {
    const dataUrl = `data:${mimeFor(format)};base64,${buffer.toString('base64')}`
    const result = (await win.webContents.executeJavaScript(
      `${RASTERIZE}(${JSON.stringify(dataUrl)}, ${Math.round(width)})`
    )) as string | null
    if (!result || !result.startsWith('data:image/png;base64,')) return null
    return Buffer.from(result.slice('data:image/png;base64,'.length), 'base64')
  } catch (error) {
    mainLog.warn(`Could not rasterize a ${format} picture at ${width} px`, error)
    return null
  } finally {
    scheduleDispose()
  }
}

export { MAX_FLATTEN_WIDTH }
