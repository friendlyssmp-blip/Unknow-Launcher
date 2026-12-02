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
  /** Marked as failed by the watchdog, so a late success can still finish it. */
  stalled?: boolean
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
/** No progress for this long while "running" means something is stuck. */
const STALL_MS = 150 * 1000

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
    if (!task || task.state === 'done' || task.state === 'cancelled') return
    // The watchdog marks a silent task as failed; real progress afterwards
    // proves it is alive, so the row goes back to running instead of staying
    // red while the operation keeps working.
    if (task.stalled && task.state === 'error' && patch.state !== 'error') {
      task.state = 'running'
      task.stalled = false
      task.error = undefined
      task.endedAt = undefined
    }
    task.lastUpdateAt = Date.now()
    if (patch.percent !== undefined && Number.isFinite(patch.percent)) {
      const next = Math.max(0, Math.min(100, Math.round(patch.percent)))
      // Monotonic while running: a late event must not move the bar backwards.
      patch.percent = task.state === 'error' ? next : Math.max(task.percent ?? 0, next)
    }
    Object.assign(task, patch)
    if (task.state === 'running' && task.percent !== undefined && task.percent < 100) {
      const elapsed = Date.now() - task.startedAt
      task.etaSeconds =
        task.percent > 1 ? Math.max(1, Math.round(((elapsed / task.percent) * (100 - task.percent)) / 1000)) : undefined
    } else if (task.state === 'running') {
      task.etaSeconds = undefined
    }
    this.emit(false, id)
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
    if (task.state === 'cancelled' || task.state === 'done') return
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
    if (!task || task.state !== 'running' || !task.cancelable) return false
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

  clear(): void {
    for (const [id, task] of this.tasks) {
      if (task.state === 'running') continue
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
      if (task.state !== 'running' && task.state !== 'queued') continue
      task.state = 'error'
      task.error = 'The launcher closed before this task finished.'
      task.detail = task.error
      task.endedAt = Date.now()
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
        ((previous.state === 'done' || previous.state === 'error' || previous.state === 'cancelled') &&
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
  }

  /**
   * A download or install that silently stopped reporting would keep the
   * spinner forever. Mark it as an error with a readable reason once, so the
   * bar can be dismissed and the log explains what happened.
   */
  sweepStalled(now = Date.now(), thresholdMs = STALL_MS): number {
    let changed = 0
    for (const task of this.tasks.values()) {
      if (task.state !== 'running') continue
      if (task.kind === 'launch') continue
      if (now - task.lastUpdateAt < thresholdMs) continue
      task.state = 'error'
      task.stalled = true
      task.error = `No progress for ${Math.round(thresholdMs / 1000)} s. Check the log or retry.`
      task.detail = task.error
      task.endedAt = now
      task.etaSeconds = undefined
      task.speed = 0
      task.logs.push(`${new Date().toISOString()} watchdog: ${task.error}`)
      changed += 1
      mainLog.warn(`Task stalled: ${task.title} (${task.id})`)
    }
    if (changed) this.emit(true)
    return changed
  }

  /** Finishes every running task of one instance, used by destructive flows. */
  finishInstance(instanceId: string, detail?: string, failed = false): void {
    for (const task of this.tasks.values()) {
      if (task.state !== 'running' || task.instanceId !== instanceId) continue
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
    return { ...rest }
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
