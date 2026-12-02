import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import {
  BACKUPS_DIR,
  DATA_DIR,
  LOGS_DIR,
  RUNTIMES_DIR,
  cacheDir,
  instancesDir
} from './paths'
import { instanceFolder, listInstances } from './instances'
import { mainLog } from './logger'
import { storageCacheStore } from './store'
import { cloudWarningFor, humanFileError, summarizeStorage } from '../shared/storageModel'
import type {
  StorageCategoryId,
  StorageCleanResult,
  StorageEntry,
  StorageProgress,
  StorageScan
} from '../shared/types'

/** Same folder the delete flow uses; kept in sync with instances.ts. */
const TRASH_FOLDER = '.unknow-trash'

interface Target {
  id: string
  category: StorageCategoryId
  label: string
  path: string
  instanceId?: string
  cleanable?: boolean
  detail?: string
  shallow?: boolean
}

type StorageEvent = (progress: StorageProgress) => void

const PHASE_LABELS: Record<StorageProgress['phase'], string> = {
  instances: 'Scanning instances',
  shared: 'Measuring shared game files',
  runtimes: 'Measuring Java runtimes',
  caches: 'Measuring caches',
  backups: 'Measuring backups',
  logs: 'Measuring logs',
  trash: 'Measuring trash',
  done: 'Done'
}

function toPhase(category: StorageCategoryId | undefined): StorageProgress['phase'] {
  switch (category) {
    case 'shared':
    case 'runtimes':
    case 'caches':
    case 'backups':
    case 'logs':
    case 'trash':
      return category
    default:
      return 'instances'
  }
}

let progressSink: StorageEvent | null = null
let activeWorker: Worker | null = null
/** Set while the user cancels, so the scan reports a cancel, not a crash. */
let cancelledScan = false

export function setStorageEvents(sink: StorageEvent | null): void {
  progressSink = sink
}

function emit(progress: StorageProgress): void {
  progressSink?.(progress)
}

function workerPath(): string | null {
  const candidates = [path.join(__dirname, 'storage', 'worker.js'), path.join(__dirname, 'worker.js')]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null
}

function exists(target: string): boolean {
  try {
    return fs.existsSync(target)
  } catch {
    return false
  }
}

/** Directories are only ever emptied when they belong to a known root. */
function isInside(parent: string, child: string): boolean {
  // Resolved links are compared too: a folder replaced by a junction would
  // otherwise pass the check and be emptied outside the launcher.
  const real = (target: string): string => {
    try {
      return fs.realpathSync.native(target)
    } catch {
      return path.resolve(target)
    }
  }
  const relative = path.relative(real(parent), real(child))
  // The folder itself is allowed here: the cache root is emptied in place.
  return !relative.startsWith('..') && !path.isAbsolute(relative)
}

function buildTargets(issues: string[]): Target[] {
  const targets: Target[] = []

  try {
    for (const instance of listInstances()) {
      const folder = instanceFolder(instance.id)
      targets.push({
        id: `instance:${instance.id}`,
        category: 'instances',
        label: instance.name,
        path: folder,
        instanceId: instance.id,
        detail: 'Mods, worlds, resource packs and screenshots of this instance.'
      })
      const trash = path.join(folder, TRASH_FOLDER)
      if (exists(trash)) {
        targets.push({
          id: `trash:${instance.id}`,
          category: 'trash',
          label: `Deleted files · ${instance.name}`,
          path: trash,
          instanceId: instance.id,
          cleanable: true,
          detail: 'Files removed inside this instance. They cannot be restored after cleaning.'
        })
      }
    }
  } catch (error) {
    issues.push(`Instances could not be listed: ${error instanceof Error ? error.message : 'unknown error'}`)
  }

  const shared = path.join(DATA_DIR, 'minecraft')
  if (exists(shared)) {
    targets.push({
      id: 'shared',
      category: 'shared',
      label: 'Shared game files',
      path: shared,
      detail: 'Game versions, libraries and assets shared by every instance.'
    })
  }

  try {
    for (const entry of fs.readdirSync(RUNTIMES_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const runtime = path.join(RUNTIMES_DIR, entry.name)
      targets.push({
        id: `runtime:${entry.name}`,
        category: 'runtimes',
        label: `Java ${entry.name}`,
        path: runtime,
        detail: 'Managed Java runtime. Removed only when you delete it here.'
      })
    }
  } catch (error) {
    issues.push(`Java runtimes could not be read: ${error instanceof Error ? error.message : 'unknown error'}`)
  }

  targets.push({
    id: 'cache',
    category: 'caches',
    label: 'Launcher cache',
    path: cacheDir(),
    cleanable: true,
    detail: 'Manifests, news and temporary downloads. Safe to clear; the launcher downloads them again.'
  })

  if (exists(BACKUPS_DIR)) {
    targets.push({
      id: 'backups',
      category: 'backups',
      label: 'World and mod backups',
      path: BACKUPS_DIR,
      detail: 'Backups created from the world list and before mod changes.'
    })
  }

  if (exists(LOGS_DIR)) {
    targets.push({
      id: 'logs',
      category: 'logs',
      label: 'Logs',
      path: LOGS_DIR,
      cleanable: true,
      detail: 'Launcher logs. Clearing them removes the history used to diagnose a crash.'
    })
  }

  // Everything else that sits at the data root: settings, skins, news cache…
  const measured = new Set(['minecraft', 'java', 'cache', 'backups', 'logs', 'instances'])
  try {
    for (const entry of fs.readdirSync(DATA_DIR, { withFileTypes: true })) {
      if (measured.has(entry.name)) continue
      const full = path.join(DATA_DIR, entry.name)
      if (entry.isDirectory()) {
        targets.push({
          id: `app:${entry.name}`,
          category: 'app',
          label: entry.name,
          path: full,
          detail: 'Launcher data for this folder.'
        })
      } else if (entry.isFile()) {
        let bytes = 0
        try {
          bytes = fs.statSync(full).size
        } catch {
          // A locked or removed file is skipped instead of ending the listing.
          continue
        }
        targets.push({
          id: `app-file:${entry.name}`,
          category: 'app',
          label: entry.name,
          path: full,
          shallow: true,
          detail: `${bytes} bytes at the data root.`
        })
      }
    }
  } catch (error) {
    issues.push(`The data folder could not be listed: ${error instanceof Error ? error.message : 'unknown error'}`)
  }

  return targets
}

function runWorker(targets: Target[], issues: string[]): Promise<StorageEntry[]> {
  return new Promise((resolve, reject) => {
    const file = workerPath()
    if (!file) {
      reject(new Error('The storage worker is missing from this build.'))
      return
    }
    const byId = new Map(targets.map((target) => [target.id, target]))
    const entries: StorageEntry[] = []
    // Progress is reported per phase ("Scanning instances 3/12"), not as one
    // long list of every folder.
    const phaseTotals = new Map<string, number>()
    for (const target of targets) {
      phaseTotals.set(target.category, (phaseTotals.get(target.category) ?? 0) + 1)
    }
    const phaseSeen = new Map<string, number>()
    const worker = new Worker(file)
    activeWorker = worker
    let settled = false

    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      activeWorker = null
      void worker.terminate()
      if (error) reject(error)
      else resolve(entries)
    }

    worker.on('message', (message: { type?: string; entry?: StorageEntry; message?: string; id?: string; label?: string; current?: number; total?: number }) => {
      if (!message || typeof message !== 'object') return
      if (message.type === 'entry' && message.entry) {
        const target = byId.get(message.entry.id)
        entries.push({
          ...message.entry,
          cleanable: Boolean(target?.cleanable),
          detail: target?.detail
        })
        return
      }
      if (message.type === 'issue' && message.message) {
        issues.push(message.message)
        return
      }
      if (message.type === 'progress') {
        const target = message.id ? byId.get(message.id) : undefined
        const phase = toPhase(target?.category)
        const current = (phaseSeen.get(phase) ?? 0) + 1
        phaseSeen.set(phase, current)
        emit({
          phase,
          label: PHASE_LABELS[phase],
          current,
          total: phaseTotals.get(target?.category ?? 'instances') ?? 1
        })
        return
      }
      if (message.type === 'done') finish()
    })
    worker.on('error', (error) => finish(error))
    worker.on('exit', (code) => {
      if (!settled && code !== 0) finish(new Error('The storage scan stopped unexpectedly.'))
      else if (!settled) finish()
    })

    worker.postMessage({ type: 'scan', targets })
  })
}

async function freeSpace(): Promise<number | null> {
  try {
    const stats = await fs.promises.statfs(DATA_DIR)
    return Number(stats.bavail) * Number(stats.bsize)
  } catch {
    return null
  }
}

export function lastStorageScan(): StorageScan | null {
  return storageCacheStore.get()
}

/** Measures every folder the launcher owns. Never blocks the UI thread. */
export async function scanStorage(): Promise<StorageScan> {
  if (activeWorker) throw new Error('A storage scan is already running.')
  cancelledScan = false
  const started = Date.now()
  const issues: string[] = []
  emit({ phase: 'instances', label: 'Preparing the scan', current: 0, total: 0 })
  const targets = buildTargets(issues)
  emit({ phase: 'instances', label: PHASE_LABELS.instances, current: 0, total: targets.length })
  let entries: StorageEntry[]
  try {
    entries = await runWorker(targets, issues)
  } catch (error) {
    if (cancelledScan) throw new Error('The scan was cancelled.')
    throw error
  } finally {
    cancelledScan = false
  }
  emit({ phase: 'done', label: 'Done', current: targets.length, total: targets.length })

  const totals = summarizeStorage(entries)
  const locations = [
    { label: 'Data', path: DATA_DIR },
    { label: 'Instances', path: instancesDir() },
    { label: 'Cache', path: cacheDir() },
    { label: 'Logs', path: LOGS_DIR },
    { label: 'Backups', path: BACKUPS_DIR },
    { label: 'Runtimes', path: RUNTIMES_DIR }
  ].map((location) => ({ ...location, exists: exists(location.path) }))

  const scan: StorageScan = {
    scannedAt: Date.now(),
    durationMs: Date.now() - started,
    totalBytes: totals.totalBytes,
    freeBytes: await freeSpace(),
    entries: entries.sort((a, b) => b.bytes - a.bytes),
    categories: totals.categories,
    cleanableBytes: totals.cleanableBytes,
    issues,
    locations,
    cloudWarning: cloudWarningFor(locations.map((location) => location.path))
  }
  storageCacheStore.set(scan)
  mainLog.info(
    `Storage scan finished in ${scan.durationMs} ms: ${entries.length} folders, ${Math.round(scan.totalBytes / 1024 / 1024)} MB`
  )
  return scan
}

export function cancelStorageScan(): void {
  if (!activeWorker) return
  cancelledScan = true
  const worker = activeWorker
  activeWorker = null
  void worker.terminate()
  mainLog.warn('The storage scan was cancelled by the user')
  emit({ phase: 'done', label: 'Cancelled', current: 0, total: 0 })
}

/** Real bytes a path holds; 0 when it is already gone. */
async function measure(target: string): Promise<number> {
  try {
    const stat = await fs.promises.lstat(target)
    if (!stat.isDirectory()) return stat.size
    const names = await fs.promises.readdir(target)
    let total = 0
    for (const name of names) total += await measure(path.join(target, name))
    return total
  } catch {
    return 0
  }
}

/**
 * Empties one folder and reports what really left the disk. A locked file is
 * counted as a failure instead of being added to the freed total.
 */
async function removeContents(dir: string): Promise<{ removed: number; bytes: number }> {
  const names = await fs.promises.readdir(dir)
  let removed = 0
  let bytes = 0
  for (const name of names) {
    const target = path.join(dir, name)
    const size = await measure(target)
    try {
      await fs.promises.rm(target, { recursive: true, force: true })
      removed += 1
      bytes += size
    } catch {
      // A locked file is reported by the caller, not thrown mid-cleanup.
    }
  }
  return { removed, bytes }
}

/** The only folders a clean-up row may ever empty, by id. */
function cleanRootFor(entry: StorageEntry): string | null {
  if (entry.id === 'cache') return cacheDir()
  if (entry.id === 'logs') return LOGS_DIR
  if (entry.id.startsWith('trash:')) {
    const instanceId = entry.id.slice('trash:'.length)
    if (!instanceId) return null
    return path.join(instanceFolder(instanceId), TRASH_FOLDER)
  }
  return null
}

/** Empties the folders behind the selected clean-up rows. */
export async function cleanStorage(ids: string[]): Promise<StorageCleanResult> {
  const scan = lastStorageScan()
  if (!scan) throw new Error('Scan the disk once before cleaning anything.')
  const selected = scan.entries.filter((entry) => ids.includes(entry.id) && entry.cleanable)
  const result: StorageCleanResult = { freedBytes: 0, removed: 0, failed: [] }
  const cleaned = new Set<string>()

  for (const entry of selected) {
    // The id decides the folder, not the cached path: DATA_DIR used to be an
    // accepted root, so a stale or tampered row could empty the whole data
    // folder (settings, accounts, every instance).
    const root = cleanRootFor(entry)
    if (!root || !isInside(root, entry.path)) {
      result.failed.push({
        label: entry.label,
        reason: 'This folder is not one the launcher is allowed to clean.'
      })
      continue
    }
    try {
      const { removed, bytes } = await removeContents(entry.path)
      result.removed += removed
      result.freedBytes += bytes
      // Only count the row as cleaned when the folder really is empty.
      const empty = (await fs.promises.readdir(entry.path).catch(() => ['?'])).length === 0
      if (empty) cleaned.add(entry.id)
      else if (!removed) result.failed.push({ label: entry.label, reason: 'Every file inside is in use.' })
      else {
        result.failed.push({
          label: entry.label,
          reason: 'Some files inside are still in use by another program.'
        })
      }
    } catch (error) {
      result.failed.push({ label: entry.label, reason: humanFileError(error) })
    }
  }

  // The cached scan must forget the rows that were emptied, otherwise cleaning
  // twice reported the same megabytes as freed a second time.
  if (cleaned.size) {
    const entries = scan.entries.filter((entry) => !cleaned.has(entry.id))
    const totals = summarizeStorage(entries)
    storageCacheStore.set({
      ...scan,
      entries,
      totalBytes: totals.totalBytes,
      categories: totals.categories,
      cleanableBytes: totals.cleanableBytes
    })
  }

  mainLog.info(`Clean up removed ${result.removed} items, freeing ${Math.round(result.freedBytes / 1024 / 1024)} MB`)
  return result
}
