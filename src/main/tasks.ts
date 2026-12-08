import crypto from 'node:crypto'
import type {
  DownloadTask,
  ProgressInfo,
  TaskKind,
  TaskSnapshot,
  TaskState
} from '../shared/types'
import { mainLog } from './logger'

/**
 * One service for every long-running operation the launcher runs: game
 * launches, Java downloads, content installs, mod scans and mod updates.
 *
 * Rules that keep the bar honest:
 * - `finish()` always runs (callers use try/finally), so nothing stays spinning.
 * - percent never goes down while a task runs.
 * - events are throttled to ~10/s, and the last state is always flushed.
 * - a cancelled task stops reporting; its controller is aborted.
 */

interface InternalTask extends TaskSnapshot {
  logs: string[]
  controller: AbortController
  lastEmit: number
  emitTimer: NodeJS.Timeout | null
  /** Last progress event; used to detect a task that stopped reporting. */
  lastUpdateAt: number
  /** Marked by the watchdog, so a late success can still finish it. */
  stalled?: boolean
  /** Operation-specific restart, registered by the caller that can replay it. */
  retry?: () => Promise<void>
}

const MAX_TASKS = 60
const MAX_LOG_LINES = 400
const EMIT_MS = 100
/**
 * A pipeline reports several phases (loader, game files, mods) through the same
 * key. Reusing the card for a short window keeps one operation to one card;
 * without this every phase pushed a duplicate "Preparing Instance".
 */
const REUSE_MS = 90 * 1000
/** No progress for this long while active means something is stuck. */
const STALL_MS = 60 * 1000

class TaskService {
  private tasks = new Map<string, InternalTask>()
  private external = new Map<string, string>()
  private sink: ((tasks: TaskSnapshot[]) => void) | null = null
  private timer: NodeJS.Timeout | null = null

  setSink(sink: ((tasks: TaskSnapshot[]) => void) | null): void {
    this.sink = sink
  }

  list(): TaskSnapshot[] {
    return [...this.tasks.values()]
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((task) => this.snapshot(task))
  }

  get(id: string): TaskSnapshot | undefined {
    const task = this.tasks.get(id)
    return task ? this.snapshot(task) : undefined
  }

  /** Lets a long operation stop between two files when the card is cancelled. */
  signal(id: string): AbortSignal | undefined {
    return this.tasks.get(id)?.controller.signal
  }

  create(input: {
    title: string
    kind?: TaskKind
    detail?: string
    instanceId?: string
    cancelable?: boolean
    total?: number
    steps?: number
    retry?: () => Promise<void>
  }): string {
    const id = crypto.randomUUID()
    const task: InternalTask = {
      id,
      kind: input.kind ?? 'other',
      title: input.title,
      detail: input.detail,
      state: 'running',
      total: input.total,
      current: input.total ? 0 : undefined,
      steps: input.steps,
      step: input.steps ? 1 : undefined,
      cancelable: input.cancelable ?? false,
      instanceId: input.instanceId,
      startedAt: Date.now(),
      retry: input.retry,
      logs: [],
      controller: new AbortController(),
      lastEmit: 0,
      emitTimer: null,
      lastUpdateAt: Date.now()
    }
    this.tasks.set(id, task)
    this.trim()
    mainLog.info(`Task started: ${input.title}${input.instanceId ? ` (instance ${input.instanceId})` : ''}`)
    this.emit(true)
    return id
  }

  /** Creates or reuses a task for a caller that only has a stable external id. */
  ensure(externalId: string, input: Parameters<TaskService['create']>[0]): string {
    const existing = this.external.get(externalId)
    if (existing && this.tasks.has(existing)) return existing
    const id = this.create(input)
    this.external.set(externalId, id)
    return id
  }

  update(id: string, patch: Partial<TaskSnapshot>): void {
    const task = this.tasks.get(id)
    if (!task) return
    if (task.state === 'done' || task.state === 'cancelled' || task.state === 'interrupted') return
    // A stalled task that reports again was only slow: back to running instead
    // of staying red while the operation keeps working.
    if ((task.state === 'stalled' || (task.stalled && task.state === 'error')) && patch.state !== 'error') {
      task.state = 'running'
      task.stalled = false
      task.error = undefined
      task.endedAt = undefined
    }
    task.lastUpdateAt = Date.now()
    if (patch.percent !== undefined && Number.isFinite(patch.percent)) {
      const next = Math.max(0, Math.min(100, Math.round(patch.percent)))
      // 100 belongs to `done` alone, and `done` never reaches update(). A task
      // whose downloads are complete reports 99 while it finalizes.
      const cap = 99
      patch.percent =
        task.stalled || task.state === 'error'
          ? Math.min(cap, next)
          : Math.min(cap, Math.max(task.percent ?? 0, next))
    }
    Object.assign(task, patch)
    const active = task.state === 'running' || task.state === 'finalizing'
    if (active && task.percent !== undefined && task.percent < 100) {
      const elapsed = Date.now() - task.startedAt
      task.etaSeconds =
        task.percent > 1 ? Math.max(1, Math.round(((elapsed / task.percent) * (100 - task.percent)) / 1000)) : undefined
    } else if (active) {
      task.etaSeconds = undefined
    }
    this.emit(false, id)
  }

  /**
   * The work is finished; only bookkeeping is left (indexing, manifest, move).
   * The bar stops at 99 until `finish()` actually commits the result.
   */
  finalize(id: string, detail = 'Finalizing…'): void {
    const task = this.tasks.get(id)
    if (!task) return
    if (task.state !== 'queued' && task.state !== 'running' && task.state !== 'stalled') return
    task.state = 'finalizing'
    task.stalled = false
    task.detail = detail
    task.error = undefined
    task.percent = Math.min(99, task.percent ?? 99)
    task.speed = 0
    task.etaSeconds = undefined
    task.lastUpdateAt = Date.now()
    this.emit(true)
  }

  progress(
    id: string,
    info: { current?: number; total?: number; detail?: string; percent?: number; step?: number }
  ): void {
    const task = this.tasks.get(id)
    if (!task) return
    const total = info.total ?? task.total
    const current = info.current ?? task.current
    const percent =
      info.percent !== undefined
        ? info.percent
        : total && total > 0 && current !== undefined
          ? (current / total) * 100
          : undefined
    this.update(id, {
      current,
      total,
      detail: info.detail ?? task.detail,
      percent,
      step: info.step ?? task.step
    })
  }

  appendLog(id: string, line: string): void {
    const task = this.tasks.get(id)
    if (!task) return
    const clean = line.trim()
    if (!clean) return
    task.logs.push(`${new Date().toISOString()} ${clean}`)
    if (task.logs.length > MAX_LOG_LINES) task.logs.splice(0, task.logs.length - MAX_LOG_LINES)
  }

  log(id: string): string {
    const task = this.tasks.get(id)
    if (!task) return 'This task is no longer available.'
    return [
      `# ${task.title}`,
      `state: ${task.state}${task.percent !== undefined ? ` (${task.percent}%)` : ''}`,
      task.instanceId ? `instance: ${task.instanceId}` : '',
      task.detail ?? '',
      '',
      ...task.logs
    ]
      .filter(Boolean)
      .join('\n')
  }

  finish(id: string, detail?: string, failed = false): void {
    const task = this.tasks.get(id)
    if (!task) return
    if (task.emitTimer) {
      clearTimeout(task.emitTimer)
      task.emitTimer = null
    }
    // A task the watchdog gave up on is still allowed to finish: the operation
    // often completes right after a long silent download, and the row used to
    // stay red (and below 100 %) even though everything ended fine.
    if (task.state === 'cancelled' || task.state === 'done' || task.state === 'interrupted') return
    if (task.state === 'error' && !(task.stalled && !failed)) return
    task.state = failed ? 'error' : 'done'
    task.stalled = false
    task.detail = detail ?? task.detail
    task.endedAt = Date.now()
    task.lastUpdateAt = task.endedAt
    task.etaSeconds = undefined
    task.speed = 0
    if (!failed) {
      // \u00c9xito: la barra llega al final aunque el \u00faltimo evento se perdiera.
      task.percent = 100
      if (task.total) task.current = task.total
    } else {
      task.error = detail ?? 'The task failed'
      if (task.logs.length === 0) task.logs.push(task.error)
    }
    mainLog.info(`Task ${task.state}: ${task.title}${detail ? ` \u2014 ${detail}` : ''}`)
    this.emit(true)
  }

  cancel(id: string): boolean {
    const task = this.tasks.get(id)
    if (!task || !task.cancelable) return false
    if (task.state !== 'running' && task.state !== 'finalizing' && task.state !== 'stalled') return false
    task.state = 'cancelled'
    task.detail = 'Cancelled'
    task.endedAt = Date.now()
    task.lastUpdateAt = task.endedAt
    task.etaSeconds = undefined
    task.controller.abort()
    mainLog.info(`Task cancelled: ${task.title}`)
    this.emit(true)
    return true
  }

  /**
   * Removes every task that is not actively working. A stalled task is cleared
   * too: its controller is aborted so the operation cannot come back later.
   */
  clear(): void {
    for (const [id, task] of this.tasks) {
      if (task.state === 'running' || task.state === 'finalizing' || task.state === 'queued') continue
      if (task.state === 'stalled') task.controller.abort()
      this.tasks.delete(id)
      for (const [key, value] of this.external) if (value === id) this.external.delete(key)
    }
    this.emit(true)
  }

  /**
   * A crash or a closed window leaves tasks running with nobody reporting.
   * Mark them as interrupted once, at startup.
   */
  clearOrphans(): void {
    let changed = false
    for (const task of this.tasks.values()) {
      if (task.state !== 'running' && task.state !== 'queued' && task.state !== 'finalizing') continue
      task.state = 'interrupted'
      task.error = 'Interrupted: the launcher closed before this task finished.'
      task.detail = task.error
      task.endedAt = Date.now()
      task.speed = 0
      task.etaSeconds = undefined
      changed = true
    }
    if (changed) {
      mainLog.warn('Marked orphan tasks from a previous session as interrupted')
      this.emit(true)
    }
  }

  /**
   * Mirrors the download manager into tasks without replacing it: the manager
   * keeps retries and its own queue, tasks only present a unified view.
   *
   * Content transfers (mods, packs) are folded into the instance operation that
   * started them instead of adding one card per file: the Downloads page still
   * lists every transfer with its own progress.
   */
  syncDownloads(downloads: DownloadTask[]): void {
    for (const download of downloads) {
      if (download.kind === 'mod' || download.kind === 'asset') continue
      const externalId = `download:${download.id}`
      const existing = this.external.get(externalId)
      const active = download.state === 'queued' || download.state === 'downloading'
      if (!active && !existing) continue
      const id =
        existing ??
        this.create({
          title: download.label,
          kind: 'download',
          detail: download.detail,
          cancelable: true,
          total: download.total || undefined
        })
      this.external.set(externalId, id)
      if (active) {
        this.update(id, {
          detail: download.detail ?? 'Downloading...',
          percent: download.total ? (download.received / download.total) * 100 : undefined,
          current: download.received,
          total: download.total || undefined,
          received: download.received,
          size: download.total || undefined,
          speed: download.speed,
          cancelable: true
        })
      } else if (download.state === 'done') {
        this.finish(id, 'Download complete')
      } else if (download.state === 'error') {
        this.finish(id, download.error ?? 'Download failed', true)
      } else if (download.state === 'cancelled') {
        const task = this.tasks.get(id)
        if (task && task.state === 'running') {
          task.state = 'cancelled'
          task.detail = 'Cancelled'
          task.endedAt = Date.now()
          this.emit(true)
        }
      }
    }
  }

  /**
   * Legacy `ProgressInfo` from the instance, Java and content pipelines. One
   * task per instance and stage family, finished by `done: true`.
   */
  trackProgress(
    seed: { key: string; title: string; kind: TaskKind; instanceId?: string; total?: number },
    info: ProgressInfo
  ): void {
    const existing = this.external.get(seed.key)
    const previous = existing ? this.tasks.get(existing) : undefined
    // A finished task that is part of the same operation (a new phase) is
    // reopened instead of spawning a second card with the same title.
    const reusable =
      previous &&
      (previous.state === 'running' ||
        previous.state === 'finalizing' ||
        previous.state === 'stalled' ||
        ((previous.state === 'done' ||
          previous.state === 'error' ||
          previous.state === 'cancelled' ||
          previous.state === 'interrupted') &&
          Date.now() - (previous.endedAt ?? previous.startedAt) < REUSE_MS))

    if (info.done) {
      if (existing && previous?.state === 'running') this.finish(existing, info.detail, info.failed)
      return
    }

    let id: string
    if (existing && reusable) {
      id = existing
      if (previous!.state !== 'running') {
        // New phase of the same operation: start from zero again.
        previous!.state = 'running'
        previous!.endedAt = undefined
        previous!.error = undefined
        previous!.percent = undefined
        previous!.etaSeconds = undefined
        previous!.startedAt = Date.now()
        previous!.lastUpdateAt = Date.now()
        previous!.controller = new AbortController()
        mainLog.info(`Task phase: ${seed.title}${info.detail ? ` — ${info.detail}` : ''}`)
        this.emit(true)
      }
    } else {
      id = this.create({
        title: seed.title,
        kind: seed.kind,
        instanceId: seed.instanceId,
        detail: info.detail,
        cancelable: false,
        total: info.total || seed.total
      })
    }
    this.external.set(seed.key, id)
    this.appendLog(id, `${info.stage}: ${info.detail ?? ''}`)
    this.progress(id, {
      current: info.current,
      total: info.total,
      detail: info.detail
    })
    // The last phase before `done`: the bar holds at 99 while the pipeline
    // indexes, writes the manifest or moves files.
    if (info.stage === 'finalizing') this.finalize(id, info.detail ?? 'Finalizing…')
  }

  /**
   * A download or install that silently stopped reporting would keep the
   * spinner forever. Mark it as an error with a readable reason once, so the
   * bar can be dismissed and the log explains what happened.
   */
  sweepStalled(now = Date.now(), thresholdMs = STALL_MS): number {
    let changed = 0
    for (const task of this.tasks.values()) {
      if (task.state !== 'running' && task.state !== 'finalizing') continue
      // A game can take minutes to reach the menu; its own launch timeout owns it.
      if (task.kind === 'launch') continue
      if (now - task.lastUpdateAt < thresholdMs) continue
      task.state = 'stalled'
      task.stalled = true
      task.detail = `Taking longer than usual — no progress for ${Math.round(thresholdMs / 1000)} s.`
      task.error = undefined
      task.endedAt = undefined
      task.etaSeconds = undefined
      task.speed = 0
      task.logs.push(`${new Date().toISOString()} watchdog: ${task.detail}`)
      changed += 1
      mainLog.warn(`Task stalled: ${task.title} (${task.id})`)
    }
    if (changed) this.emit(true)
    return changed
  }

  /**
   * Starts a terminal task again through the callback the caller registered.
   * The old card closes and the replay reports on its own task, so two bars
   * can never describe the same work.
   */
  retry(id: string): boolean {
    const task = this.tasks.get(id)
    if (!task?.retry) return false
    if (task.state === 'running' || task.state === 'finalizing' || task.state === 'queued') return false
    const run = task.retry
    task.logs.push(`${new Date().toISOString()} retry requested`)
    this.finish(id, 'Retrying…')
    void run().catch((error: unknown) =>
      mainLog.warn(`Task retry failed: ${error instanceof Error ? error.message : String(error)}`)
    )
    return true
  }

  /** Finishes every running task of one instance, used by destructive flows. */
  finishInstance(instanceId: string, detail?: string, failed = false): void {
    for (const task of this.tasks.values()) {
      if (task.instanceId !== instanceId) continue
      if (task.state !== 'running' && task.state !== 'finalizing' && task.state !== 'stalled') continue
      this.finish(task.id, detail, failed)
    }
  }

  private snapshot(task: InternalTask): TaskSnapshot {
    const {
      logs: _logs,
      controller: _controller,
      lastEmit: _lastEmit,
      emitTimer: _timer,
      lastUpdateAt: _lastUpdateAt,
      ...rest
    } = task
    return { ...rest, canRetry: Boolean(task.retry) }
  }

  /** Background check for tasks that stopped reporting without finishing. */
  startWatchdog(): void {
    if (this.watchdog) return
    this.watchdog = setInterval(() => {
      try {
        this.sweepStalled()
      } catch (error) {
        mainLog.warn('Task watchdog failed', error)
      }
    }, 15 * 1000)
    this.watchdog.unref?.()
  }

  private watchdog: NodeJS.Timeout | null = null

  private trim(): void {
    if (this.tasks.size <= MAX_TASKS) return
    const finished = [...this.tasks.values()]
      .filter((task) => task.state !== 'running')
      .sort((a, b) => (a.endedAt ?? a.startedAt) - (b.endedAt ?? b.startedAt))
    for (const task of finished.slice(0, this.tasks.size - MAX_TASKS)) {
      this.tasks.delete(task.id)
    }
  }

  private emit(immediate: boolean, _id?: string): void {
    if (immediate) {
      if (this.timer) {
        clearTimeout(this.timer)
        this.timer = null
      }
      this.flush()
      return
    }
    if (this.timer) return
    const wait = Math.max(0, EMIT_MS - (Date.now() - (this.lastEmitAt ?? 0)))
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, wait)
  }

  private lastEmitAt = 0

  private flush(): void {
    this.lastEmitAt = Date.now()
    try {
      this.sink?.(this.list())
    } catch (error) {
      // A broken renderer must not break the operation that is reporting.
      mainLog.warn('Task sink failed', error)
    }
  }
}

export const tasks = new TaskService()
export type { TaskState }
