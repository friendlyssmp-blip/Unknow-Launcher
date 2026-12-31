import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { DownloadTask } from '../shared/types'
import { ensureDir } from './paths'
import { mainLog } from './logger'
import { settingsStore } from './store'
import { PlayFailureError, asPlayFailure, buildFailure } from '../shared/playFailure'

export const PARALLEL_MIN = 1
export const PARALLEL_MAX = 8
export const PARALLEL_DEFAULT = 4
/** Hosts only allow a couple of connections each; more just queues anyway. */
export const PER_HOST_LIMIT = 2

/** Keeps the stored value inside the supported range. */
export function clampParallel(value: unknown): number {
  const numeric = Math.round(Number(value))
  if (!Number.isFinite(numeric)) return PARALLEL_DEFAULT
  return Math.min(PARALLEL_MAX, Math.max(PARALLEL_MIN, numeric))
}

let sink: ((tasks: DownloadTask[]) => void) | null = null
export function setDownloadSink(fn: (tasks: DownloadTask[]) => void): void {
  sink = fn
}

class DownloadManager {
  private tasks = new Map<string, DownloadTask>()
  private controllers = new Map<string, AbortController>()
  private retries = new Map<string, () => Promise<void>>()
  /** Content transfers currently holding a slot. */
  private active = 0
  private waiters: (() => void)[] = []
  /** Active transfers per host, so one provider is never hammered. */
  private hosts = new Map<string, number>()
  private hostWaiters = new Map<string, (() => void)[]>()

  /** Content downloads allowed at once; game files keep their own pools. */
  limit(): number {
    return clampParallel(settingsStore.get().parallelDownloads)
  }

  activeCount(): number {
    return this.active
  }

  /**
   * Waits for a slot. Every successful call must be followed by release().
   * Host is optional so older callers keep the previous behaviour.
   */
  async acquire(host?: string): Promise<void> {
    if (this.active >= this.limit()) {
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    } else {
      this.active += 1
    }
    if (!host) return
    const current = this.hosts.get(host) ?? 0
    if (current >= PER_HOST_LIMIT) {
      await new Promise<void>((resolve) => {
        const list = this.hostWaiters.get(host) ?? []
        list.push(resolve)
        this.hostWaiters.set(host, list)
      })
    }
    this.hosts.set(host, (this.hosts.get(host) ?? 0) + 1)
  }

  release(host?: string): void {
    this.active = Math.max(0, this.active - 1)
    if (host) {
      const current = Math.max(0, (this.hosts.get(host) ?? 1) - 1)
      if (current === 0) this.hosts.delete(host)
      else this.hosts.set(host, current)
      const waiting = this.hostWaiters.get(host)
      if (waiting?.length) {
        const next = waiting.shift()!
        if (!waiting.length) this.hostWaiters.delete(host)
        next()
      }
    }
    this.pump()
  }

  /** Starts queued transfers when the limit grows. */
  pump(): void {
    const limit = this.limit()
    while (this.active < limit && this.waiters.length) {
      const next = this.waiters.shift()
      if (!next) return
      this.active += 1
      next()
    }
    this.emit()
  }

  list(): DownloadTask[] {
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  create(label: string, detail?: string, kind: DownloadTask['kind'] = 'other', iconUrl?: string): string {
    const id = crypto.randomUUID()
    this.tasks.set(id, {
      id,
      label,
      detail,
      kind,
      iconUrl,
      state: 'queued',
      total: 0,
      received: 0,
      speed: 0,
      createdAt: Date.now()
    })
    if (this.tasks.size > 100) {
      const oldest = this.list().slice(80)
      oldest.forEach((task) => this.tasks.delete(task.id))
    }
    this.emit()
    return id
  }

  get(id: string): DownloadTask | undefined {
    return this.tasks.get(id)
  }

  update(id: string, patch: Partial<DownloadTask>): void {
    const task = this.tasks.get(id)
    if (!task) return
    // An attempt that failed after the user cancelled it must not turn the
    // cancelled row back into an error.
    if (task.state === 'cancelled' && patch.state === 'error') return
    Object.assign(task, patch)
    this.emit()
  }

  controller(id: string): AbortController {
    let controller = this.controllers.get(id)
    if (!controller) {
      controller = new AbortController()
      this.controllers.set(id, controller)
    }
    return controller
  }

  cancel(id: string): void {
    this.controllers.get(id)?.abort()
    this.update(id, { state: 'cancelled' })
    this.controllers.delete(id)
  }

  complete(id: string): void {
    this.update(id, { state: 'done', received: this.tasks.get(id)?.total ?? 0, speed: 0 })
    this.controllers.delete(id)
    this.retries.delete(id)
  }

  fail(id: string, error: string): void {
    this.update(id, { state: 'error', error, speed: 0 })
    this.controllers.delete(id)
  }

  clear(): void {
    for (const task of this.list()) {
      if (task.state === 'downloading' || task.state === 'queued') this.cancel(task.id)
    }
    this.tasks.clear()
    this.retries.clear()
    this.emit()
  }

  clearFinished(): void {
    for (const task of this.list()) {
      if (task.state === 'done' || task.state === 'error' || task.state === 'cancelled') {
        this.tasks.delete(task.id)
        this.retries.delete(task.id)
      }
    }
    this.emit()
  }

  /** Keeps the last attempt so a failed row can be retried without losing its metadata. */
  registerRetry(id: string, run: () => Promise<void>): void {
    this.retries.set(id, run)
  }

  canRetry(id: string): boolean {
    return this.retries.has(id)
  }

  async retry(id: string): Promise<void> {
    const run = this.retries.get(id)
    if (!run) throw new Error('This download can no longer be retried.')
    this.update(id, { state: 'queued', error: undefined, received: 0, speed: 0 })
    await run()
  }

  private emit(): void {
    sink?.(this.list())
  }
}

export const downloads = new DownloadManager()

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': 'UnknowLauncher/0.1 (Minecraft launcher; +https://github.com/friendlyssmp-blip/Unknow-Launcher)'
}

/** `Retry-After` as milliseconds, or null when the header is absent/invalid. */
function retryAfterMs(response: Response): number | null {
  const raw = response.headers.get('retry-after')?.trim()
  if (!raw) return null
  const seconds = Number(raw)
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000))
  const date = Date.parse(raw)
  if (Number.isNaN(date)) return null
  return Math.max(0, date - Date.now())
}

/**
 * 5xx, 408 and 429 are worth another attempt. 429 carries `Retry-After` and
 * used to be returned to the caller at once, which made a rate-limited
 * provider look like a permanent failure.
 */
function retryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429
}

type RequestBody = NonNullable<RequestInit['body']>
export type RetryBody = RequestInit['body'] | (() => RequestBody)
/** Same as RequestInit, but the body may be a factory for a retried request. */
export type RetryInit = Omit<RequestInit, 'body'> & { body?: RetryBody }

export async function fetchWithRetry(
  url: string,
  init: RetryInit = {},
  retries = 3,
  timeoutMs = 30000
): Promise<Response> {
  // A multipart body is built again for every attempt: reusing the same
  // FormData would send an empty body the second time.
  const factory = typeof init.body === 'function' ? (init.body as () => RequestBody) : null
  const base: RequestInit = factory ? { ...init, body: undefined } : (init as RequestInit)
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController()
    // The timeout used to be ignored whenever the caller passed a signal, so
    // a hung request never ended. Both are linked to one controller.
    const onAbort = (): void => controller.abort()
    if (init.signal) {
      if (init.signal.aborted) controller.abort()
      else init.signal.addEventListener('abort', onAbort, { once: true })
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, {
        ...base,
        body: factory ? factory() : base.body,
        headers: { ...DEFAULT_HEADERS, ...(init.headers as Record<string, string> | undefined) },
        signal: controller.signal
      })
      if (retryableStatus(response.status) && attempt < retries) {
        const wait =
          response.status === 429
            ? Math.min(15000, retryAfterMs(response) ?? 1000 * (attempt + 1))
            : 400 * (attempt + 1)
        // Release the body before waiting, otherwise the socket stays busy.
        void response.body?.cancel().catch(() => undefined)
        if (response.status === 429) {
          mainLog.warn(`${new URL(url).host} is rate limiting requests; waiting ${wait} ms`)
        }
        await new Promise((resolve) => setTimeout(resolve, wait))
        continue
      }
      return response
    } catch (error) {
      lastError = error
      // A cancel is final: retrying it delayed the UI and kept the request
      // running after the user asked for it to stop.
      if (init.signal?.aborted) throw new Error('Request cancelled')
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)))
    } finally {
      clearTimeout(timer)
      init.signal?.removeEventListener('abort', onAbort)
    }
  }
  throw asPlayFailure(lastError ?? new Error('Network request failed'), url)
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  retries = 3,
  timeoutMs = 30000
): Promise<T> {
  const response = await fetchWithRetry(url, init, retries, timeoutMs)
  if (!response.ok) {
    // The structured failure names the step and the host: a 403 from a school
    // proxy and a 404 from a retired build are different problems.
    throw new PlayFailureError(
      buildFailure({ message: `HTTP ${response.status}`, url, status: response.status })
    )
  }
  return (await response.json()) as T
}

export async function verifySha1(file: string, expected: string): Promise<boolean> {
  return new Promise((resolve) => {
    const hash = crypto.createHash('sha1')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', () => resolve(false))
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase() === expected.toLowerCase()))
  })
}

export async function sha1File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export interface DownloadOptions {
  sha1?: string
  size?: number
  label?: string
  detail?: string
  kind?: DownloadTask['kind']
  iconUrl?: string
  taskId?: string
  signal?: AbortSignal
  onProgress?: (received: number, total: number) => void
  headers?: Record<string, string>
}

/** One download per destination path, shared by every caller and instance. */
const inFlight = new Map<string, Promise<void>>()

const LOCKED_FILE_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Renames over a locked destination with five growing waits (200 ms to 3.2 s). */
async function renameIntoPlace(from: string, to: string, url: string): Promise<void> {
  let last: NodeJS.ErrnoException | null = null
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (error) {
      last = error as NodeJS.ErrnoException
      if (!last.code || !LOCKED_FILE_CODES.has(last.code)) throw last
      if (attempt < 4) {
        const delay = 200 * 2 ** attempt
        mainLog.warn(
          `Could not replace ${path.basename(to)} (${last.code}); retry ${attempt + 1} of 4 in ${delay} ms`
        )
        await wait(delay)
      }
    }
  }
  const name = path.basename(to)
  const message = `Could not replace ${name} because another program is using it. Close Minecraft or Java and try again.`
  mainLog.warn(`${message} (${last?.code ?? 'locked'})`)
  throw new PlayFailureError(buildFailure({ message, url, code: 'disk' }))
}

export function downloadToFile(url: string, dest: string, options: DownloadOptions = {}): Promise<void> {
  const key = path.resolve(dest).toLowerCase()
  const running = inFlight.get(key)
  if (running) {
    mainLog.info(`Download of ${path.basename(dest)} is already running; sharing it`)
    return running
  }
  const promise = runDownloadToFile(url, dest, options).finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key)
  })
  inFlight.set(key, promise)
  return promise
}

async function runDownloadToFile(url: string, dest: string, options: DownloadOptions = {}): Promise<void> {
  ensureDir(path.dirname(dest))
  const tmpPath = `${dest}.part`
  if (fs.existsSync(dest)) {
    // A correct destination wins over a partial file left by an old attempt.
    if (!options.sha1 || (await verifySha1(dest, options.sha1))) {
      if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true })
      const size = options.size ?? fs.statSync(dest).size
      options.onProgress?.(size, size)
      if (options.taskId) downloads.complete(options.taskId)
      return
    }
  }
  if (options.sha1 && fs.existsSync(tmpPath) && (await verifySha1(tmpPath, options.sha1))) {
    // The previous run downloaded the full file but could not rename it.
    await renameIntoPlace(tmpPath, dest, url)
    const size = options.size ?? fs.statSync(dest).size
    options.onProgress?.(size, size)
    if (options.taskId) downloads.complete(options.taskId)
    return
  }

  const taskId =
    options.taskId ??
    downloads.create(options.label ?? path.basename(dest), options.detail, options.kind ?? 'other', options.iconUrl)
  downloads.registerRetry(taskId, () => downloadToFile(url, dest, { ...options, taskId }))

  // Game files, libraries and runtimes keep their existing pools; content
  // (mods, packs, resource packs) shares one queue capped by the setting.
  const kind = options.kind ?? 'other'
  const queued = kind !== 'game' && kind !== 'library' && kind !== 'java'
  let host: string | undefined
  if (queued) {
    try {
      host = new URL(url).host
    } catch {
      host = undefined
    }
    await downloads.acquire(host)
  }
  try {
    await transferToFile(url, dest, options, taskId)
  } finally {
    if (queued) downloads.release(host)
  }
}

async function transferToFile(
  url: string,
  dest: string,
  options: DownloadOptions,
  taskId: string
): Promise<void> {
  // A task cancelled while it was waiting for a slot must not touch the disk.
  if (downloads.get(taskId)?.state === 'cancelled') throw new Error('Download cancelled')
  downloads.update(taskId, { state: 'downloading', total: options.size ?? 0 })

  const controller = downloads.controller(taskId)
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true })
  }

  const tmp = `${dest}.part`
  let received = 0
  let resumeFrom = 0
  if (fs.existsSync(tmp)) {
    const size = fs.statSync(tmp).size
    // A `.part` that already holds the whole file belongs to an older
    // attempt; appending to it would corrupt this one.
    resumeFrom = options.size && size >= options.size ? 0 : size
    if (!resumeFrom) fs.rmSync(tmp, { force: true })
  }

  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (resumeFrom > 0) headers.Range = `bytes=${resumeFrom}-`

  let response: Response
  try {
    response = await fetchWithRetry(url, { headers, signal: controller.signal }, 2, 60000)
    if (response.status === 416 && resumeFrom > 0) {
      // The server cannot continue from this offset any more (the file changed
      // or the .part belongs to another build). Start over from zero instead
      // of failing with a bare 416.
      void response.body?.cancel().catch(() => undefined)
      fs.rmSync(tmp, { force: true })
      resumeFrom = 0
      delete headers.Range
      response = await fetchWithRetry(url, { headers, signal: controller.signal }, 2, 60000)
    }
  } catch (error) {
    const failure = asPlayFailure(error, url)
    downloads.fail(taskId, failure.message)
    throw failure
  }

  if (!response.ok && response.status !== 206) {
    const failure = new PlayFailureError(
      buildFailure({ message: `HTTP ${response.status}`, url, status: response.status })
    )
    downloads.fail(taskId, failure.message)
    throw failure
  }

  const isPartial = response.status === 206
  if (!isPartial) resumeFrom = 0
  received = resumeFrom
  const contentLength = Number(response.headers.get('content-length') ?? 0)
  const total = options.size || resumeFrom + contentLength
  downloads.update(taskId, { total, received })

  const writeStream = fs.createWriteStream(tmp, { flags: resumeFrom > 0 ? 'a' : 'w' })
  const reader = response.body?.getReader()
  if (!reader) {
    downloads.fail(taskId, 'Empty response body')
    throw new Error('Empty response body')
  }

  let lastEmit = Date.now()
  let lastReceived = received
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        // Without this, a fast connection buffers the whole file in memory.
        if (!writeStream.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => writeStream.once('drain', resolve))
        }
        received += value.byteLength
        if (Date.now() - lastEmit > 200) {
          const speed = ((received - lastReceived) * 1000) / Math.max(1, Date.now() - lastEmit)
          downloads.update(taskId, { received, speed })
          options.onProgress?.(received, total)
          lastEmit = Date.now()
          lastReceived = received
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()))
    })
    // Wait for the file handle to close before the rename: on Windows a file
    // that is still open can not be moved, which was the EPERM on .part files.
    if (!writeStream.closed) {
      await new Promise<void>((resolve) => writeStream.once('close', resolve))
    }
  } catch (error) {
    writeStream.destroy()
    if (controller.signal.aborted) {
      downloads.update(taskId, { state: 'cancelled' })
      throw new Error('Download cancelled')
    }
    downloads.fail(taskId, error instanceof Error ? error.message : 'Download interrupted')
    throw error
  }

  if (options.size && received !== options.size) {
    // A proxy or antivirus that truncates a body used to leave a short file
    // that only failed much later, inside the JVM.
    fs.rmSync(tmp, { force: true })
    const failure = new PlayFailureError(
      buildFailure({ message: 'Download stopped early', url, code: 'size' })
    )
    downloads.fail(taskId, failure.message)
    throw failure
  }

  if (options.sha1) {
    const ok = await verifySha1(tmp, options.sha1)
    if (!ok) {
      fs.rmSync(tmp, { force: true })
      const failure = new PlayFailureError(
        buildFailure({ message: 'SHA1 verification failed', url, code: 'hash' })
      )
      downloads.fail(taskId, failure.message)
      throw failure
    }
  }

  if (options.sha1 && fs.existsSync(dest) && (await verifySha1(dest, options.sha1))) {
    // Another instance finished the same file while this one was downloading.
    fs.rmSync(tmp, { force: true })
    downloads.complete(taskId)
    return
  }
  await renameIntoPlace(tmp, dest, url)
  downloads.complete(taskId)
  mainLog.info(`Downloaded ${path.basename(dest)}`)
}

export async function downloadToBuffer(url: string, init: RequestInit = {}): Promise<Buffer> {
  const response = await fetchWithRetry(url, init)
  if (!response.ok) {
    throw new PlayFailureError(buildFailure({ message: `HTTP ${response.status}`, url, status: response.status }))
  }
  return Buffer.from(await response.arrayBuffer())
}

export async function pool<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
  signal?: AbortSignal
): Promise<void> {
  let cursor = 0
  let stopped = false
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      // A cancelled batch and a batch with a failed item both stop pulling
      // new work: the remaining downloads used to keep running after the
      // caller had already given up (or the user pressed Cancel).
      if (stopped) return
      if (signal?.aborted) {
        stopped = true
        throw new Error('Operation cancelled')
      }
      const index = cursor++
      if (index >= items.length) return
      try {
        await worker(items[index], index)
      } catch (error) {
        stopped = true
        throw error
      }
    }
  })
  await Promise.all(workers)
}
