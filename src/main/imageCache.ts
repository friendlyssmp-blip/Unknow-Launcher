import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { nativeImage } from 'electron'
import { cacheDir } from './paths'
import { mainLog } from './logger'
import { JsonStore } from './store'
import { imageDimensions } from './images'
import { thumbnailBuffer } from './imageThumb'
import { BANNER_WIDTH, ICON_WIDTH, imgKey, thumbnailWidth, withWidth } from '../shared/imageUrl'

/**
 * The one icon service of the launcher.
 *
 * Provider logos, banners and screenshots are fetched here, in the main process,
 * and served to the renderer through `unknow://img/<key>?w=128`. The renderer
 * never talks to a CDN, so a CSP rule, a Referer header or an expired cookie can
 * no longer turn a logo into a broken picture, and the same failure is never
 * repeated for every row of a list.
 *
 * What a request costs:
 * - the picture is downloaded once, validated, stored on disk and kept;
 * - every slot asks for the size it draws, and the service builds a 128 px or
 *   512 px variant next to the original, so the renderer decodes a thumbnail
 *   instead of a 400 px logo (this is what makes long lists scroll);
 * - the file path is remembered in a small LRU, so a repeated row skips both the
 *   disk check and the IPC round trip of another resolve;
 * - at most six downloads run at once, with retries, backoff and a timeout;
 * - a failure is remembered for 90 s, never forever, and a missing picture
 *   resolves to `null` so the renderer paints its letter avatar instead;
 * - a cached picture is revalidated after a week when the host gave an ETag, and
 *   a 304 keeps the exact file that is already on disk.
 */

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

/** A failure is retried after this long instead of being cached forever. */
const RETRY_AFTER_MS = 90 * 1000
/** Images bigger than this are never cached. */
const MAX_BYTES = 12 * 1024 * 1024
/** Six pictures at once, however many rows ask for one. */
const MAX_PARALLEL = 6
/** A cached picture is revalidated after a week, when the host allowed it. */
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000
/** Resolved paths kept in memory: a page of results plus the next one. */
const MEMORY_MAX = 400
const USER_AGENT =
  'UnknowLauncher/0.1.0 (Minecraft launcher; +https://github.com/friendlyssmp-blip/Unknow-Launcher)'

interface ImageEntry {
  /** Candidate URLs in order; the first one that answers wins. */
  urls: string[]
  at: number
  file?: string
  failAt?: number
  error?: string
  /** Revalidation tokens, so a refresh costs a 304 instead of a download. */
  etag?: string
  lastModified?: string
}

const store = new JsonStore<Record<string, ImageEntry>>(
  path.join(cacheDir(), 'images.json'),
  () => ({})
)

const inflight = new Map<string, Promise<string | null>>()
/** key@width → file, touched on read so the oldest entry leaves first. */
const variants = new Map<string, string>()

let active = 0
const waiting: (() => void)[] = []

async function acquire(): Promise<void> {
  if (active < MAX_PARALLEL) {
    active += 1
    return
  }
  await new Promise<void>((resolve) => waiting.push(resolve))
  active += 1
}

function release(): void {
  active = Math.max(0, active - 1)
  waiting.shift()?.()
}

function keyFor(url: string): string {
  return crypto.createHash('sha1').update(url).digest('hex').slice(0, 24)
}

function folder(): string {
  const dir = path.join(cacheDir(), 'images')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function extensionFor(url: string, contentType: string | null): string {
  const fromType = (contentType ?? '').split('/')[1]?.split(';')[0]?.toLowerCase()
  if (fromType && IMAGE_EXTENSIONS.has(fromType)) return fromType
  let fromUrl = ''
  try {
    fromUrl = path.extname(new URL(url).pathname).slice(1).toLowerCase()
  } catch {
    // A malformed URL still has a content type or falls back to PNG.
    fromUrl = ''
  }
  return IMAGE_EXTENSIONS.has(fromUrl) ? fromUrl : 'png'
}

function isImage(buffer: Buffer): boolean {
  if (buffer.length < 16) return false
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return true
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return true
  const head = buffer.toString('ascii', 0, 6)
  if (head === 'GIF87a' || head === 'GIF89a') return true
  return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
}

/**
 * Registers a remote image and returns the local URL the renderer should use.
 * `width` asks for a thumbnail of that width (the service never upscales).
 */
export function imageUrl(
  url: string | undefined,
  fallback?: string,
  width?: number
): string | undefined {
  if (!url) return fallback ? imageUrl(fallback, undefined, width) : undefined
  if (url.startsWith('unknow://') || url.startsWith('data:') || url.startsWith('/media/')) {
    return withWidth(url, width)
  }
  const key = keyFor(url)
  const existing = store.get()[key]
  const urls = [url, ...(fallback && fallback !== url ? [fallback] : [])]
  if (!existing) {
    store.update((all) => {
      all[key] = { urls, at: Date.now() }
    })
  } else if (urls.some((entry) => !existing.urls.includes(entry))) {
    store.update((all) => {
      const current = all[key] ?? existing
      all[key] = { ...current, urls: [...new Set([...current.urls, ...urls])] }
    })
  }
  return withWidth(`unknow://img/${key}`, width)
}

/** A project icon: decoded at 128 px for a 34-96 px slot. */
export function iconImage(url: string | undefined, fallback?: string): string | undefined {
  return imageUrl(url, fallback, ICON_WIDTH)
}

/** A wide card image: a banner, a gallery shot or a screenshot. */
export function bannerImage(url: string | undefined, fallback?: string): string | undefined {
  return imageUrl(url, fallback, BANNER_WIDTH)
}

function localFile(entry: ImageEntry): string | null {
  if (!entry.file) return null
  return fs.existsSync(entry.file) ? entry.file : null
}

/** PNG and JPEG in-process; anything else is handled by `thumbnailBuffer`. */
function nativeResize(buffer: Buffer, width: number): Buffer | null {
  const image = nativeImage.createFromBuffer(buffer)
  if (image.isEmpty()) return null
  return image.resize({ width, quality: 'good' }).toPNG()
}

/**
 * The file behind one request: the original, or a thumbnail of the requested
 * width. The size comes from the header, so WebP and GIF are resized too; an
 * animated picture only loses its motion when the slot is icon-sized.
 */
async function variantFor(key: string, file: string, width: number): Promise<string> {
  if (!width) return file
  const cacheKey = `${key}@${width}`
  const known = variants.get(cacheKey)
  if (known && fs.existsSync(known)) {
    // Touch: the map is the LRU order.
    variants.delete(cacheKey)
    variants.set(cacheKey, known)
    return known
  }
  const target = path.join(folder(), `${key}@${width}.png`)
  try {
    if (!fs.existsSync(target)) {
      const buffer = fs.readFileSync(file)
      const wanted = thumbnailWidth(imageDimensions(buffer).width, width)
      if (!wanted) return file
      const thumb = await thumbnailBuffer(buffer, wanted, nativeResize)
      if (!thumb) return file
      const partial = `${target}.part`
      fs.writeFileSync(partial, thumb)
      fs.renameSync(partial, target)
    }
    variants.set(cacheKey, target)
    if (variants.size > MEMORY_MAX) {
      const oldest = variants.keys().next().value
      if (oldest) variants.delete(oldest)
    }
    return target
  } catch (error) {
    // A thumbnail is an optimisation: the original is always a valid answer.
    mainLog.warn(`Could not build a ${width}px thumbnail for ${key}`, error)
    return file
  }
}

/** Downloads one image, with retries, backoff and a conditional refresh. */
function download(
  key: string,
  entry: ImageEntry,
  staleFile: string | null
): Promise<string | null> {
  if (entry.failAt && Date.now() - entry.failAt < RETRY_AFTER_MS) return Promise.resolve(null)
  const running = inflight.get(key)
  if (running) return running

  const request = (async (): Promise<string | null> => {
    await acquire()
    try {
      const attempts: string[] = []
      for (const url of entry.urls) {
        // Two retries after the first try, each after a short wait.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const headers: Record<string, string> = {
              'User-Agent': USER_AGENT,
              Accept: 'image/*,*/*;q=0.8'
            }
            if (staleFile && (entry.etag || entry.lastModified)) {
              if (entry.etag) headers['If-None-Match'] = entry.etag
              if (entry.lastModified) headers['If-Modified-Since'] = entry.lastModified
            }
            const response = await fetch(url, {
              headers,
              signal: AbortSignal.timeout(15000)
            })
            if (response.status === 304 && staleFile) {
              // Still the same picture: keep the file, move its date forward.
              store.update((current) => {
                current[key] = { ...(current[key] ?? entry), at: Date.now() }
              })
              return staleFile
            }
            if (!response.ok) {
              attempts.push(`${url} → HTTP ${response.status}`)
              // 4xx except 429 will not improve on a retry: try the next URL.
              if (response.status < 500 && response.status !== 429) break
              await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
              continue
            }
            const buffer = Buffer.from(await response.arrayBuffer())
            if (!buffer.length || buffer.length > MAX_BYTES || !isImage(buffer)) {
              attempts.push(`${url} → not an image (${buffer.length} bytes)`)
              break
            }
            const target = path.join(
              folder(),
              `${key}.${extensionFor(url, response.headers.get('content-type'))}`
            )
            // Written next to its final name first: a crash mid-write used to
            // leave a truncated image that was then served as a broken picture.
            const partial = `${target}.part`
            fs.writeFileSync(partial, buffer)
            fs.renameSync(partial, target)
            store.update((current) => {
              current[key] = {
                ...(current[key] ?? entry),
                file: target,
                at: Date.now(),
                etag: response.headers.get('etag') ?? undefined,
                lastModified: response.headers.get('last-modified') ?? undefined,
                error: undefined,
                failAt: undefined
              }
            })
            variants.delete(`${key}@${ICON_WIDTH}`)
            variants.delete(`${key}@${BANNER_WIDTH}`)
            mainLog.info(`Cached image ${key} from ${new URL(url).host}`)
            return target
          } catch (error) {
            attempts.push(`${url} → ${error instanceof Error ? error.message : 'network error'}`)
            await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
          }
        }
      }
      store.update((current) => {
        current[key] = {
          ...(current[key] ?? entry),
          failAt: Date.now(),
          error: attempts.slice(0, 3).join('; ')
        }
      })
      mainLog.warn(`Image ${key} could not be loaded (${attempts.slice(0, 3).join('; ')})`)
      return null
    } finally {
      release()
    }
  })().finally(() => inflight.delete(key))
  inflight.set(key, request)
  return request
}

/**
 * Serves one cached image, downloading it on first use. Resolves to the file
 * path, or null when every candidate URL failed.
 */
export async function loadImage(key: string, width = 0): Promise<string | null> {
  const entry = store.get()[key]
  if (!entry) return null
  const cached = localFile(entry)
  const stale = cached && entry.etag ? Date.now() - entry.at > REFRESH_AFTER_MS : false
  if (cached && !stale) return await variantFor(key, cached, width)
  const file = await download(key, entry, cached)
  return file ? await variantFor(key, file, width) : null
}

/** Warms the cache for the images a page is about to show. */
export function prefetchImages(urls: (string | undefined)[], limit = 6): void {
  const keys = [
    ...new Set(urls.map((url) => imgKey(url)).filter((key): key is string => Boolean(key)))
  ].slice(0, 60)
  if (!keys.length) return
  let cursor = 0
  const next = (): void => {
    if (cursor >= keys.length) return
    const key = keys[cursor++]
    void loadImage(key, ICON_WIDTH).finally(next)
  }
  for (let index = 0; index < Math.min(limit, keys.length); index += 1) next()
}

/**
 * The file behind an `unknow://img/<key>` URL, if it is already on disk.
 * Used to give an instance a permanent copy of the modpack logo instead of a
 * cache key that a cleared cache would turn into a broken image.
 */
export async function cachedImageFile(url: string | undefined): Promise<string | null> {
  const key = imgKey(url)
  if (!key) return null
  return loadImage(key)
}

export function clearImageCache(): void {
  const dir = folder()
  for (const [key, entry] of Object.entries(store.get())) {
    if (entry.file) fs.rmSync(entry.file, { force: true })
    // Every thumbnail of the entry shares its key prefix.
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(key)) fs.rmSync(path.join(dir, name), { force: true })
    }
  }
  variants.clear()
  store.set({})
  mainLog.info('Image cache cleared')
}
