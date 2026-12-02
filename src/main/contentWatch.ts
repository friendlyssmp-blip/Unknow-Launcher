import fs from 'node:fs'
import path from 'node:path'
import { diffSnapshots, isDiffEmpty, isIgnoredName } from '../shared/contentDiff'
import type { FileSnapshot } from '../shared/contentDiff'
import type { ContentType, ScreenshotDiffEvent } from '../shared/types'
import { mainLog } from './logger'

/**
 * Central file watcher for every instance folder.
 *
 * One service watches the folders of all instances (staggered on startup,
 * prioritising the instance the user is looking at) and reports one batched
 * diff per content type. Folders that do not exist yet are watched through
 * their parent, so `shaderpacks/` starts being detected the moment the game or
 * the user creates it.
 *
 * The service never decides what the list shows: it only reports what changed
 * and lets the instance module reconcile its index, so the counter, the health
 * bar and the rows all read the same inventory.
 */

export type DiffSource = 'watcher' | 'rescan' | 'backup'

export interface DiskDiffEvent {
  instanceId: string
  type: ContentType
  added: string[]
  removed: string[]
  modified: string[]
  renamed: { from: string; to: string }[]
  source: DiffSource
}

type Sink = (event: DiskDiffEvent) => void

let sink: Sink = () => undefined

/** Screenshots are not content: their tab listens to its own event. */
let screenshotSink: (event: ScreenshotDiffEvent) => void = () => undefined

export function setContentWatchSink(next: Sink): void {
  sink = next
}

export function setScreenshotWatchSink(next: (event: ScreenshotDiffEvent) => void): void {
  screenshotSink = next
}

interface FolderSpec {
  folder: string
  /** Absent for folders that are not content, such as screenshots. */
  type?: ContentType
  pattern: RegExp
  /** Worlds only track top-level folders, never the files inside them. */
  dirsOnly?: boolean
}

const FOLDERS: FolderSpec[] = [
  { folder: 'mods', type: 'mod', pattern: /\.jar(\.disabled)?$/i },
  { folder: 'resourcepacks', type: 'resourcepack', pattern: /\.zip(\.disabled)?$/i },
  { folder: 'shaderpacks', type: 'shader', pattern: /\.zip(\.disabled)?$/i },
  { folder: 'datapacks', type: 'datapack', pattern: /\.zip(\.disabled)?$/i },
  { folder: 'saves', type: 'world', pattern: /^.+$/, dirsOnly: true }
]

/** The Screenshots tab follows the folder too, without a Refresh. */
const SCREENSHOTS: FolderSpec = { folder: 'screenshots', pattern: /\.(png|jpe?g)$/i }
const ALL_FOLDERS: FolderSpec[] = [...FOLDERS, SCREENSHOTS]

/** Copies are bursty: 30 files must produce one list update, not thirty. */
const DEBOUNCE_MS = 350
/** A file written this recently may still be growing, so it waits. */
const SETTLE_MS = 800
const SETTLE_RETRY_MS = 250
const MAX_SETTLE_RETRIES = 20
const START_STAGGER_MS = 600
/** Files whose size and date are read together while a folder is scanned. */
const STAT_BATCH = 64

interface WatchState {
  instanceId: string
  root: string
  /** Absolute folder path → its own fs watcher (only for folders that exist). */
  handles: Map<string, fs.FSWatcher>
  snapshots: Map<string, FileSnapshot>
  timer: NodeJS.Timeout | null
  backup: NodeJS.Timeout | null
  /** The scan that owns the snapshots right now, if any. */
  scanning: Promise<number> | null
  retries: number
  closed: boolean
}

const watches = new Map<string, WatchState>()
const startQueue: string[] = []

/**
 * Operations that rewrite the folder (a replacement, a cleanup) pause the
 * watcher: without this, the old file leaving and the new one arriving were
 * reported as two unrelated changes and the list flashed a missing mod.
 */
const paused = new Map<string, number>()

export function pauseContentWatch(instanceId: string): void {
  paused.set(instanceId, (paused.get(instanceId) ?? 0) + 1)
}

export function resumeContentWatch(instanceId: string): void {
  const count = (paused.get(instanceId) ?? 0) - 1
  if (count > 0) {
    paused.set(instanceId, count)
    return
  }
  paused.delete(instanceId)
  // One scan after the pause, so a whole replacement is a single diff.
  const state = watches.get(instanceId)
  if (state) schedule(state, 0)
}

function isPaused(instanceId: string): boolean {
  return (paused.get(instanceId) ?? 0) > 0
}
let focusId: string | null = null
let backupSeconds = 0

/* ------------------------------- snapshots ------------------------------- */

/** Entries a folder snapshot cares about: no temp files, right type only. */
function folderEntries(entries: fs.Dirent[], spec: FolderSpec): fs.Dirent[] {
  return entries.filter((entry) => {
    if (isIgnoredName(entry.name) || !spec.pattern.test(entry.name)) return false
    return spec.dirsOnly ? entry.isDirectory() : entry.isFile()
  })
}

/**
 * Reads one folder into a name → stamp snapshot. Hidden files, download
 * leftovers and the launcher trash are skipped; a missing folder is simply
 * empty (the parent watcher will notice when it appears).
 *
 * This form runs once, when the watcher starts, before any handle is attached.
 * Everything on a timer uses `snapshotFolderAsync`.
 */
export function snapshotFolder(dir: string, spec: FolderSpec): FileSnapshot {
  const snapshot: FileSnapshot = {}
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      mainLog.warn(`Could not read ${dir} for the content watcher`, error)
    }
    return snapshot
  }
  for (const entry of folderEntries(entries, spec)) {
    if (spec.dirsOnly) {
      snapshot[entry.name] = { size: 0, mtimeMs: 0 }
      continue
    }
    try {
      const stat = fs.statSync(path.join(dir, entry.name))
      snapshot[entry.name] = { size: stat.size, mtimeMs: stat.mtimeMs }
    } catch {
      // Locked or deleted between readdir and stat: it appears next scan.
    }
  }
  return snapshot
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

/**
 * Same snapshot, read through the thread pool. The backup scan and every
 * watcher event go through here: a folder with hundreds of mods used to block
 * the main process for the whole read, which is what made the idle launcher
 * stutter.
 */
async function snapshotFolderAsync(dir: string, spec: FolderSpec): Promise<FileSnapshot> {
  const snapshot: FileSnapshot = {}
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      mainLog.warn(`Could not read ${dir} for the content watcher`, error)
    }
    return snapshot
  }
  const wanted = folderEntries(entries, spec)
  if (spec.dirsOnly) {
    for (const entry of wanted) snapshot[entry.name] = { size: 0, mtimeMs: 0 }
    return snapshot
  }
  for (let index = 0; index < wanted.length; index += STAT_BATCH) {
    const batch = wanted.slice(index, index + STAT_BATCH)
    const stats = await Promise.all(
      batch.map((entry) => fs.promises.stat(path.join(dir, entry.name)).catch(() => null))
    )
    stats.forEach((stat, position) => {
      // A file locked or deleted between readdir and stat appears next scan.
      if (stat) snapshot[batch[position].name] = { size: stat.size, mtimeMs: stat.mtimeMs }
    })
    await yieldToEventLoop()
  }
  return snapshot
}

/* -------------------------------- watching -------------------------------- */

function schedule(state: WatchState, delay = DEBOUNCE_MS): void {
  if (state.closed) return
  if (isPaused(state.instanceId)) return
  if (state.timer) clearTimeout(state.timer)
  state.timer = setTimeout(() => {
    state.timer = null
    void scan(state, 'watcher')
  }, delay)
  state.timer.unref?.()
}

function watchFolder(state: WatchState, dir: string): void {
  if (state.closed || state.handles.has(dir)) return
  try {
    const handle = fs.watch(dir, { persistent: false }, () => schedule(state))
    handle.on('error', (error) => {
      mainLog.warn(`Content watcher stopped watching ${dir}`, error)
      try {
        handle.close()
      } catch {
        // already closed
      }
      state.handles.delete(dir)
    })
    state.handles.set(dir, handle)
  } catch (error) {
    // The folder may vanish between the exists check and fs.watch.
    mainLog.warn(`Could not watch ${dir} for content changes`, error)
  }
}

/** Attaches the watcher to the root and to every folder that exists now. */
function attachFolders(state: WatchState): void {
  if (state.closed) return
  if (fs.existsSync(state.root)) watchFolder(state, state.root)
  for (const spec of ALL_FOLDERS) {
    const dir = path.join(state.root, spec.folder)
    if (fs.existsSync(dir)) watchFolder(state, dir)
  }
}

/* ---------------------------------- scans --------------------------------- */

function freshWrite(diff: ReturnType<typeof diffSnapshots>, next: FileSnapshot): boolean {
  const now = Date.now()
  for (const name of [...diff.added, ...diff.modified]) {
    const stamp = next[name]
    if (!stamp || !stamp.size) continue
    if (now - stamp.mtimeMs < SETTLE_MS) return true
  }
  return false
}

/**
 * Compares every folder with its last snapshot and emits one event per type.
 * Called by the debounce, the backup timer and the forced Refresh.
 *
 * One scan at a time, but never dropped: reading the folders is asynchronous
 * now, so a watcher event can land while another scan is running. That event is
 * queued behind it instead of being swallowed, which is what keeps a file that
 * was still being copied from disappearing until the next backup scan.
 */
function scan(state: WatchState, source: DiffSource): Promise<number> {
  if (state.closed) return Promise.resolve(0)
  const run = (): Promise<number> => (state.closed ? Promise.resolve(0) : runScan(state, source))
  const next = state.scanning ? state.scanning.then(run, run) : run()
  state.scanning = next
  void next
    .catch(() => undefined)
    .then(() => {
      if (state.scanning === next) state.scanning = null
    })
  return next
}

async function runScan(state: WatchState, source: DiffSource): Promise<number> {
  if (state.closed) return 0
  const pending: { spec: FolderSpec; next: FileSnapshot; diff: ReturnType<typeof diffSnapshots> }[] = []
  let settling = false

  for (const spec of ALL_FOLDERS) {
    if (state.closed) return 0
    const dir = path.join(state.root, spec.folder)
    const next = await snapshotFolderAsync(dir, spec)
    const previous = state.snapshots.get(spec.folder) ?? {}
    const diff = diffSnapshots(previous, next)
    if (freshWrite(diff, next)) settling = true
    pending.push({ spec, next, diff })
    await yieldToEventLoop()
  }

  // A copy in progress: keep the old snapshot and look again shortly, so a
  // half-written jar is never read or listed.
  if (settling && state.retries < MAX_SETTLE_RETRIES) {
    state.retries += 1
    schedule(state, SETTLE_RETRY_MS)
    return 0
  }
  state.retries = 0

  // Folders created after the watcher started get their own handle now.
  attachFolders(state)

  let changes = 0
  for (const entry of pending) {
    state.snapshots.set(entry.spec.folder, entry.next)
    if (isDiffEmpty(entry.diff)) continue
    changes += entry.diff.added.length + entry.diff.removed.length + entry.diff.modified.length + entry.diff.renamed.length
    const label = entry.spec.folder
    mainLog.info(
      `Content ${source} in ${label} (${state.instanceId}): +${entry.diff.added.length} -${entry.diff.removed.length} ~${entry.diff.modified.length} →${entry.diff.renamed.length}`
    )
    try {
      if (entry.spec.type) {
        sink({
          instanceId: state.instanceId,
          type: entry.spec.type,
          added: entry.diff.added,
          removed: entry.diff.removed,
          modified: entry.diff.modified,
          renamed: entry.diff.renamed,
          source
        })
      } else {
        screenshotSink({
          instanceId: state.instanceId,
          added: entry.diff.added,
          removed: entry.diff.removed,
          modified: entry.diff.modified,
          at: Date.now()
        })
      }
    } catch (error) {
      mainLog.warn(`Could not report a change in ${label}`, error)
    }
  }
  return changes
}

/* ----------------------------------- API ---------------------------------- */

function refreshBackupTimer(state: WatchState): void {
  if (state.backup) {
    clearInterval(state.backup)
    state.backup = null
  }
  if (state.instanceId !== focusId || backupSeconds <= 0) return
  state.backup = setInterval(() => void scan(state, 'backup'), backupSeconds * 1000)
  state.backup.unref?.()
}

/** Starts (or returns) the watcher for one instance. Safe to call twice. */
export function startContentWatch(instanceId: string, root: string): void {
  const existing = watches.get(instanceId)
  if (existing) {
    if (existing.root === root) return
    stopContentWatch(instanceId)
  }
  const state: WatchState = {
    instanceId,
    root,
    handles: new Map(),
    snapshots: new Map(),
    timer: null,
    backup: null,
    scanning: null,
    retries: 0,
    closed: false
  }
  // The first snapshot is what the folder looked like before we started, so
  // only later changes are reported.
  for (const spec of ALL_FOLDERS) {
    state.snapshots.set(spec.folder, snapshotFolder(path.join(root, spec.folder), spec))
  }
  watches.set(instanceId, state)
  attachFolders(state)
  refreshBackupTimer(state)
  mainLog.info(`Watching content folders of ${instanceId} (${root})`)
}

/** Stops the watcher and closes every handle (deleting an instance needs this). */
export function stopContentWatch(instanceId: string): void {
  const state = watches.get(instanceId)
  if (!state) return
  state.closed = true
  if (state.timer) clearTimeout(state.timer)
  if (state.backup) clearInterval(state.backup)
  for (const handle of state.handles.values()) {
    try {
      handle.close()
    } catch {
      // already closed
    }
  }
  state.handles.clear()
  watches.delete(instanceId)
  mainLog.info(`Stopped watching ${instanceId}`)
}

export function stopAllContentWatches(): void {
  for (const id of [...watches.keys()]) stopContentWatch(id)
  if (queueTimer) clearTimeout(queueTimer)
  queueTimer = null
  startQueue.length = 0
}

export function isContentWatchActive(instanceId: string): boolean {
  return watches.has(instanceId)
}

/**
 * The instance the user is looking at gets the extra backup scan; the others
 * stay watched at low cost so their counters are already right when opened.
 */
export function focusContentWatch(instanceId: string | null): void {
  focusId = instanceId
  for (const state of watches.values()) refreshBackupTimer(state)
  if (instanceId && !watches.has(instanceId)) {
    const entry = queuedRoots.get(instanceId)
    if (entry) startQueued(instanceId)
  }
}

/** 0 disables the backup scan. */
export function setBackupScanSeconds(seconds: number): void {
  backupSeconds = Number.isFinite(seconds) ? Math.max(0, Math.min(600, Math.round(seconds))) : 0
  for (const state of watches.values()) refreshBackupTimer(state)
}

/**
 * Starts the remaining instances one by one. Watching 60 instances at once
 * would open hundreds of handles in the same tick, which Windows does not like.
 */
export function queueContentWatches(entries: { instanceId: string; root: string }[]): void {
  for (const entry of entries) {
    queuedRoots.set(entry.instanceId, entry.root)
    if (!watches.has(entry.instanceId) && !startQueue.includes(entry.instanceId)) {
      startQueue.push(entry.instanceId)
    }
  }
  scheduleNextStart(0)
}

const queuedRoots = new Map<string, string>()
let queueTimer: NodeJS.Timeout | null = null

/**
 * One stagger chain for the whole queue, consumed as it advances. Calling this
 * again (every settings save starts the watchers once more) used to restart a
 * second full chain from the first entry and leave the old one running.
 */
function scheduleNextStart(delay: number): void {
  if (queueTimer || !startQueue.length) return
  queueTimer = setTimeout(() => {
    queueTimer = null
    const id = startQueue.shift()
    if (id && !watches.has(id)) startQueued(id)
    scheduleNextStart(START_STAGGER_MS)
  }, delay)
  queueTimer.unref?.()
}

function startQueued(instanceId: string): void {
  const root = queuedRoots.get(instanceId)
  if (!root) return
  try {
    startContentWatch(instanceId, root)
  } catch (error) {
    mainLog.warn(`Could not start the content watcher for ${instanceId}`, error)
  }
}

/**
 * Forced full rescan behind the Refresh button: ignores the debounce and logs
 * any difference the watcher had missed, which is how watcher failures get
 * visible in launcher.log.
 */
export async function rescanContentWatch(instanceId: string): Promise<number> {
  const state = watches.get(instanceId)
  if (!state) return 0
  const changes = await scan(state, 'rescan')
  if (changes > 0) {
    mainLog.warn(`Refresh found ${changes} change(s) the watcher had not reported in ${instanceId}`)
  } else {
    mainLog.info(`Refresh in ${instanceId}: folders already up to date`)
  }
  return changes
}

/** Test helper: how many instances are being watched right now. */
export function watchedContentCount(): number {
  return watches.size
}
