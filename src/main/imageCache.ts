import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cacheDir } from './paths'
import { mainLog } from './logger'
import { JsonStore } from './store'

/**
 * Remote images (provider logos, banners, screenshots) are fetched here, in the
 * main process, and served to the renderer through `unknow://img/<key>`.
 *
 * Why: the renderer used to load them straight from the CDN, where a single
 * slow or 404 answer left a broken image with no retry, no cache and no way to
 * log it. Now every URL has a disk copy, a fallback candidate (thumbnail →
 * original), a retry with backoff and a negative cache that expires, so a
 * failed load is retried later instead of being permanent.
 */

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

/** A failure is retried after this long instead of being cached forever. */
const RETRY_AFTER_MS = 90 * 1000
/** Images bigger than this are never cached. */
const MAX_BYTES = 12 * 1024 * 1024
const USER_AGENT =
  'UnknowLauncher/0.1.0 (Minecraft launcher; +https://github.com/friendlyssmp-blip/Unknow-Launcher)'

interface ImageEntry {
  /** Candidate URLs in order; the first one that answers wins. */
  urls: string[]
  at: number
  file?: string
  failAt?: number
  error?: string
}

const store = new JsonStore<Record<string, ImageEntry>>(
  path.join(cacheDir(), 'images.json'),
  () => ({})
)

const inflight = new Map<string, Promise<string | null>>()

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
 * The fallback candidates are tried in order while serving it.
 */
export function imageUrl(url: string | undefined, fallback?: string): string | undefined {
  if (!url) return fallback ? imageUrl(fallback) : undefined
  if (url.startsWith('unknow://') || url.startsWith('data:') || url.startsWith('/media/'))
    return url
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
  return `unknow://img/${key}`
}

function localFile(entry: ImageEntry): string | null {
  if (!entry.file) return null
  return fs.existsSync(entry.file) ? entry.file : null
}

/**
 * Serves one cached image, downloading it on first use. Resolves to the file
 * path, or null when every candidate URL failed.
 */
export function loadImage(key: string): Promise<string | null> {
  const all = store.get()
  const entry = all[key]
  if (!entry) return Promise.resolve(null)
  const cached = localFile(entry)
  if (cached) return Promise.resolve(cached)
  if (entry.failAt && Date.now() - entry.failAt < RETRY_AFTER_MS) return Promise.resolve(null)
  const running = inflight.get(key)
  if (running) return running

  const request = (async (): Promise<string | null> => {
    const attempts: string[] = []
    for (const url of entry.urls) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.8' },
            signal: AbortSignal.timeout(15000)
          })
          if (!response.ok) {
            attempts.push(`${url} → HTTP ${response.status}`)
            // 4xx except 429 will not improve on a retry: try the next URL.
            if (response.status < 500 && response.status !== 429) break
            await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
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
              error: undefined,
              failAt: undefined
            }
          })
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
  })().finally(() => inflight.delete(key))
  inflight.set(key, request)
  return request
}

/** Warms the cache for the images a page is about to show. */
export function prefetchImages(urls: (string | undefined)[], limit = 6): void {
  const keys = [
    ...new Set(
      urls
        .filter((url): url is string => Boolean(url))
        .map((url) => url.replace(/^unknow:\/\/img\//, ''))
        .filter((key) => /^[0-9a-f]{24}$/.test(key))
    )
  ].slice(0, 60)
  if (!keys.length) return
  let cursor = 0
  const next = (): void => {
    if (cursor >= keys.length) return
    const key = keys[cursor++]
    void loadImage(key).finally(next)
  }
  for (let index = 0; index < Math.min(limit, keys.length); index += 1) next()
}

/**
 * The file behind an `unknow://img/<key>` URL, if it is already on disk.
 * Used to give an instance a permanent copy of the modpack logo instead of a
 * cache key that a cleared cache would turn into a broken image.
 */
export async function cachedImageFile(url: string | undefined): Promise<string | null> {
  if (!url?.startsWith('unknow://img/')) return null
  const key = url.slice('unknow://img/'.length)
  if (!/^[0-9a-f]{24}$/.test(key)) return null
  return loadImage(key)
}

export function clearImageCache(): void {
  for (const entry of Object.values(store.get())) {
    if (entry.file) fs.rmSync(entry.file, { force: true })
  }
  store.set({})
  mainLog.info('Image cache cleared')
}
