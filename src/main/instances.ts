import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { exec } from 'node:child_process'
import AdmZip from 'adm-zip'
import { app, nativeImage } from 'electron'
import {
  BACKUPS_DIR,
  LOGS_DIR,
  cacheDir,
  ensureDir,
  instanceDir,
  instancesDir,
  safeJoin
} from './paths'
import { contentStore, getActiveAccount, instancesStore, settingsStore } from './store'
import { FABRIC_API_LOCKED_MESSAGE, isFabricApiIdentity, isFabricFamily } from '../shared/fabricApi'
import { downloadToFile, pool, sha1File } from './net'
import {
  fabricFlavorFor,
  installLoader,
  loaderDisplayName,
  loaderMatrix,
  listLoaderVersions,
  noLoaderBuildsMessage
} from './loaders'
import { suggestedLoaders } from '../shared/loaderMatrix'
import type { FabricFlavor } from '../shared/types'
import {
  adoptRunningGame,
  buildLaunchCommand,
  forgetRunningGame,
  isPidAlive,
  launchInstance,
  recordedRunningGames,
  requiredJavaMajor,
  resolveVersion,
  runningProcesses,
  verifyInstanceFiles
} from './minecraft'
import { ensureJava } from './java'
import { PlayFailureError } from '../shared/playFailure'
import { recordPlayFailure } from './diagnostics'
import { ensureValidMinecraftSession, verifyPlayAccount } from './auth'
import { identifyInstalledContent as identifyImportedContent } from './contentIdentity'
import { satisfiesRange } from './modtools/versions'
import { removeRetiredCapesMod } from './retiredMods'
import { fileNameLabel } from '../shared/contentName'
import {
  findCompatibleFile,
  getContentFile,
  getContentFiles,
  getProject,
  searchContent
} from './providers'
import { mainLog } from './logger'
import {
  closeAgentSession,
  liveCapabilities,
  liveLoadMod,
  openAgentSession,
  reloadResourcesLive
} from './agent'
import { analyzeContentFile } from './modAnalysis'
import { parseJar } from './modtools/jar'
import {
  mergeProviderIds,
  planDuplicateRemoval,
  type DuplicatePlan,
  type ModIdentityEntry
} from '../shared/modIdentity'
import { resolveProviderIds } from './modtools/identify'
import {
  focusContentWatch,
  isContentWatchActive,
  queueContentWatches,
  rescanContentWatch,
  setBackupScanSeconds,
  setContentWatchSink,
  startContentWatch,
  stopAllContentWatches,
  stopContentWatch
} from './contentWatch'
import type { DiskDiffEvent } from './contentWatch'
import { createGroup, listGroups } from './groups'
import { importImage } from './images'
import { humanFileError } from '../shared/storageModel'
import type {
  ContentChangeEvent,
  ContentDiffEvent,
  ContentFile,
  ContentType,
  ExportCodeOptions,
  ExportCodeResult,
  ExportFileFormat,
  ExportFileOptions,
  ExportFileResult,
  ExportPackInfo,
  ExportPlan,
  ExportPlanItem,
  ExportPlanSection,
  ExportSelection,
  ImportPreview,
  ImportProgress,
  ImportResult,
  Instance,
  InstanceCreateInput,
  InstanceDeleteInfo,
  InstanceDeleteResult,
  InstancePatch,
  InstalledContent,
  JavaProgress,
  Loader,
  LogLine,
  PlayEvent,
  ProgressInfo,
  ScreenshotInfo,
  WorldInfo
} from '../shared/types'
import { DEFAULT_SETTINGS } from '../shared/defaults'
import { compareMcVersions } from '../shared/mcVersion'
import { contentLabel, requiresRestart, restartSensitiveKeys } from '../shared/contentTypes'
import { removedRowKeys } from '../shared/contentDiff'
import {
  INSTANCE_CODE_KIND,
  INSTANCE_CODE_SCHEMA,
  LONG_CODE_PREFIX,
  MAX_CODE_FILE_BYTES,
  MAX_CODE_FILES,
  MAX_CODE_FILES_BYTES,
  MAX_LONG_CODE_CHARS,
  WARN_LONG_CODE_CHARS,
  codeExpired,
  decodeShortCode,
  formatShortCode,
  normalizeShortCode,
  redactSecrets,
  safeCodePath,
  summarizeInstanceCode,
  utf8Length,
  validateInstanceCode
} from '../shared/instanceCode'
import type { InstanceCode, InstanceCodeFile, InstanceCodeMod } from '../shared/instanceCode'
import { decodeInstanceCode, encodeInstanceCode } from './instanceCodec'
import { readGist } from './github'
import { cachedImageFile } from './imageCache'
import { createShareCode, readShareCode } from './shareCode'
import { extractArchive } from './safeZip'
import { tasks } from './tasks'

type EventSink = (event: PlayEvent) => void
type LogSink = (event: { instanceId: string; line: LogLine }) => void
type ProgressSink = (info: ProgressInfo & { instanceId?: string }) => void
type ContentSink = (event: ContentChangeEvent) => void
type ContentDiffSink = (event: ContentDiffEvent) => void

let playSink: EventSink = () => undefined
let logSink: LogSink = () => undefined
let progressSink: ProgressSink = () => undefined
let contentSink: ContentSink = () => undefined
let contentDiffSink: ContentDiffSink = () => undefined

/* ------------------------------- imports -------------------------------- */

/**
 * One import at a time. The dialog and the task card get the same reports, and
 * the staging folders are deleted together if anything fails.
 */
export type ImportReporter = (
  progress: Omit<ImportProgress, 'title'> & { title?: string }
) => void

/** Reading, creating, loader, downloads, verification. "Done" is a state. */
const IMPORT_STEPS = 5

interface StagedImport {
  controller: AbortController
  taskId: string
  /** Instances built under `.staging/<id>`, waiting for the final rename. */
  staged: { id: string; folder: string }[]
  title: string
}

let activeImport: StagedImport | null = null
let importSink: ((progress: ImportProgress) => void) | null = null

export function setImportProgressSink(sink: ((progress: ImportProgress) => void) | null): void {
  importSink = sink
}

/** Cancel button in the dialog and in the task card land here. */
export function cancelImport(): boolean {
  if (!activeImport || activeImport.controller.signal.aborted) return false
  activeImport.controller.abort()
  return true
}

class ImportAborted extends Error {
  constructor() {
    super('Import cancelled')
    this.name = 'ImportAborted'
  }
}

function importCancelled(): boolean {
  return activeImport?.controller.signal.aborted ?? false
}

/** Checked between files, so Cancel stops the work instead of the UI only. */
function assertImportActive(): void {
  if (importCancelled()) throw new ImportAborted()
}

/**
 * Averages the bytes of every file in flight into a readable transfer speed.
 * Sampling every half second keeps the text stable instead of flickering.
 */
function createTransferMeter(): { add: (id: string, received: number) => void; speed: () => number | undefined } {
  const seen = new Map<string, number>()
  let lastSample = Date.now()
  let lastBytes = 0
  let speed: number | undefined
  return {
    add(id, received) {
      const previous = seen.get(id) ?? 0
      if (received > previous) seen.set(id, received)
      const now = Date.now()
      if (now - lastSample < 500) return
      let bytes = 0
      for (const value of seen.values()) bytes += value
      const delta = bytes - lastBytes
      speed = delta > 0 ? Math.round((delta * 1000) / (now - lastSample)) : undefined
      lastBytes = bytes
      lastSample = now
    },
    speed: () => speed
  }
}

/** Short, human sentences only: no stack traces, no raw errno codes. */
function importErrorMessage(error: unknown, cancelled: boolean): string {
  if (cancelled || error instanceof ImportAborted) return 'Import cancelled. Nothing was kept.'
  const raw = error instanceof Error ? error.message : String(error)
  if (/ENOSPC|no space left|not enough space/i.test(raw))
    return 'There is not enough space on disk. Free some space and try again.'
  if (/EPERM|EACCES|permission denied|operation not permitted/i.test(raw))
    return 'Windows blocked a file. Close the game or anything using this folder and try again.'
  if (/EBUSY|resource busy|is locked|being used by another process/i.test(raw))
    return 'A file is still open. Close the game and try again.'
  if (/ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|fetch failed|network|socket hang up/i.test(raw))
    return 'The download servers could not be reached. Check your connection and retry.'
  if (/sha-?1|checksum|hash mismatch/i.test(raw))
    return 'A downloaded file did not match its SHA-1. Retry to download it again.'
  // The importer writes user-facing sentences already; this only strips stacks.
  const clean = raw.replace(/\s+at\s+[\s\S]*$/, '').trim()
  return clean ? clean.slice(0, 300) : 'The import could not be completed.'
}

/** Runs one import with a task, live reports, cancellation and staging cleanup. */
async function runImport<T>(
  title: string,
  work: (report: ImportReporter) => Promise<T>,
  retry?: () => Promise<void>
): Promise<T> {
  if (activeImport) throw new Error('Another import is already running. Wait for it to finish.')
  const controller = new AbortController()
  const taskId = tasks.create({
    title: `Importing ${title}`,
    kind: 'modpack',
    detail: 'Reading the pack',
    steps: IMPORT_STEPS,
    cancelable: true,
    retry
  })
  // Cancel from the task card aborts the same signal as the dialog.
  tasks.signal(taskId)?.addEventListener('abort', () => controller.abort(), { once: true })
  const session: StagedImport = { controller, taskId, staged: [], title }
  activeImport = session
  const startedAt = Date.now()
  let lastKey = ''
  let lastSent = 0

  const report: ImportReporter = (progress) => {
    if (progress.title) session.title = progress.title
    const percent =
      progress.percent ??
      (progress.total && progress.current !== undefined
        ? (progress.current / progress.total) * 100
        : undefined)
    const final = progress.done === true
    const key = `${progress.stage}:${progress.step}`
    const now = Date.now()
    // Ten reports per second are enough for a progress bar; a new step and the
    // final state are always sent immediately.
    if (final || key !== lastKey || now - lastSent >= 120) {
      lastKey = key
      lastSent = now
      try {
        importSink?.({ ...progress, percent, title: session.title })
      } catch (error) {
        mainLog.warn('Could not report the import progress', error)
      }
    }
    try {
      tasks.update(taskId, {
        title: `Importing ${session.title}`,
        detail: progress.detail,
        step: progress.step,
        steps: progress.steps,
        current: progress.current,
        total: progress.total,
        percent,
        speed: progress.speed
      })
    } catch (error) {
      mainLog.warn('Could not update the import task', error)
    }
  }

  try {
    report({ stage: 'reading', step: 1, steps: IMPORT_STEPS, detail: 'Reading the pack' })
    const result = await work(report)
    assertImportActive()
    tasks.finalize(taskId, 'Moving the instance into place')
    report({
      stage: 'finishing',
      step: IMPORT_STEPS,
      steps: IMPORT_STEPS,
      detail: 'Moving the instance into place',
      percent: 100
    })
    let last: Instance | undefined
    for (const entry of session.staged) last = finalizeStagedInstance(entry.id, entry.folder) ?? last
    session.staged = []
    const message = `Imported ${last?.name ?? session.title}`
    report({ stage: 'finishing', step: IMPORT_STEPS, steps: IMPORT_STEPS, detail: 'Done', percent: 100, done: true, message })
    tasks.finish(taskId, message)
    mainLog.info(`Import finished in ${Math.round((Date.now() - startedAt) / 1000)}s: ${message}`)
    return result
  } catch (error) {
    const cancelled = importCancelled()
    for (const entry of session.staged) discardStagedInstance(entry.id)
    session.staged = []
    const message = importErrorMessage(error, cancelled)
    report({
      stage: 'finishing',
      step: IMPORT_STEPS,
      steps: IMPORT_STEPS,
      detail: message,
      percent: 100,
      done: true,
      failed: !cancelled,
      cancelled,
      message
    })
    if (cancelled) tasks.cancel(taskId)
    else tasks.finish(taskId, message, true)
    mainLog.warn(`Import stopped after ${Math.round((Date.now() - startedAt) / 1000)}s: ${message}`)
    throw new Error(message)
  } finally {
    activeImport = null
  }
}

export function setInstanceEvents(sinks: {
  play?: EventSink
  log?: LogSink
  progress?: ProgressSink
  content?: ContentSink
  diff?: ContentDiffSink
}): void {
  if (sinks.play) playSink = sinks.play
  if (sinks.log) logSink = sinks.log
  if (sinks.progress) progressSink = sinks.progress
  if (sinks.content) contentSink = sinks.content
  if (sinks.diff) contentDiffSink = sinks.diff
}

const startTimes = new Map<string, number>()
const logBuffers = new Map<string, LogLine[]>()

const CONTENT_FOLDERS: Record<string, string> = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
  datapack: 'datapacks'
}

function defaultSettings(): Instance['settings'] {
  const settings = settingsStore.get()
  return {
    minRamMb: settings.ramMinMb,
    maxRamMb: settings.ramMaxMb,
    jvmArgs: settings.defaultJvmArgs,
    resolutionWidth: settings.resolutionWidth,
    resolutionHeight: settings.resolutionHeight,
    fullscreen: settings.fullscreen,
    env: {},
    preLaunch: '',
    postExit: '',
    autoJoin: undefined
  }
}

/** Instances between Play and a live process; keeps refresh from flashing Play. */
const launchingInstances = new Set<string>()
/** Games stopped by the launcher itself; their exit code is not a crash. */
const stoppingInstances = new Set<string>()

export function listInstances(): Instance[] {
  return instancesStore.get().map((instance) => ({
    ...instance,
    status: runningProcesses.has(instance.id)
      ? 'running'
      : launchingInstances.has(instance.id)
        ? 'preparing'
        : 'idle'
  }))
}

function finishRun(id: string, instance: Instance, status: 'idle' | 'exited'): void {
  const started = startTimes.get(id)
  startTimes.delete(id)
  launchingInstances.delete(id)
  runningProcesses.delete(id)
  // The next launch reads every mod again, so nothing is pending any more.
  clearPendingRestart(id)
  // The watcher stays alive: the content list follows the folder even with the
  // game closed, it is only released when the instance is deleted or the app quits.
  closeAgentSession(id)
  forgetRunningGame(id)
  // The process that had the retired capes jar open is gone: finish the cleanup
  // the launcher could not do at start.
  removeRetiredCapesMod()
  const elapsed = started ? Date.now() - started : 0
  persist({ ...instance, status, playtimeMs: instance.playtimeMs + elapsed })
  playSink({ instanceId: id, status })
}

/**
 * Reconciles the UI with reality: adopts games that survived a launcher restart
 * and clears instances whose process is gone (closed, crashed or killed).
 */
export function reconcileRunningGames(): Instance[] {
  const runningStatuses: Instance['status'][] = ['running', 'launching', 'preparing', 'downloading']
  for (const entry of recordedRunningGames()) {
    const instance = getInstance(entry.instanceId)
    if (!instance) {
      forgetRunningGame(entry.instanceId)
      continue
    }
    const tracked = runningProcesses.get(entry.instanceId)
    if (tracked) {
      if (tracked.alive()) {
        startContentWatcher(entry.instanceId)
        continue
      }
      finishRun(entry.instanceId, instance, 'exited')
      continue
    }
    if (isPidAlive(entry.pid)) {
      adoptRunningGame(entry.instanceId, entry.pid)
      startContentWatcher(entry.instanceId)
      if (instance.status !== 'running') persist({ ...instance, status: 'running' })
      continue
    }
    forgetRunningGame(entry.instanceId)
    if (runningStatuses.includes(instance.status)) finishRun(entry.instanceId, instance, 'idle')
  }
  return listInstances()
}

let runningMonitor: NodeJS.Timeout | null = null

/** Polls adopted games so closing Minecraft outside the launcher still updates the UI. */
export function startRunningMonitor(): void {
  if (runningMonitor) return
  runningMonitor = setInterval(() => reconcileRunningGames(), 4000)
  runningMonitor.unref?.()
}

/* --------------------------- changes while running --------------------------- */

interface PendingRestartState {
  since: number
  keys: string[]
}

function pendingFile(id: string): string {
  return path.join(instanceRoot(id), 'pending-restart.json')
}

function readPendingRestart(id: string): PendingRestartState {
  try {
    const file = pendingFile(id)
    if (!fs.existsSync(file)) return { since: 0, keys: [] }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<PendingRestartState>
    return { since: parsed.since ?? 0, keys: Array.isArray(parsed.keys) ? parsed.keys : [] }
  } catch {
    return { since: 0, keys: [] }
  }
}

function writePendingRestart(id: string, state: PendingRestartState): void {
  try {
    ensureDir(instanceRoot(id))
    fs.writeFileSync(pendingFile(id), JSON.stringify(state, null, 2))
  } catch (error) {
    mainLog.warn('Could not save the pending restart list', error)
  }
}

function isGameRunning(id: string): boolean {
  const game = runningProcesses.get(id)
  return Boolean(game?.alive())
}

/** Content files changed since the current game process started. */
export function pendingRestartCount(id: string): number {
  const state = readPendingRestart(id)
  const items = contentFor(id)
  // Only mods need a restart. Old manifests may still list packs from earlier
  // builds, so they are dropped here instead of counting towards the banner.
  const allowed = restartSensitiveKeys(items, state.keys)
  if (allowed.length !== state.keys.length) {
    writePendingRestart(id, { since: allowed.length ? state.since : 0, keys: allowed })
    mainLog.info(
      `Cleared ${state.keys.length - allowed.length} non-mod pending restart flag(s) in instance ${id}`
    )
  }
  return allowed.length
}

function markPendingRestart(id: string, keys: string[], message?: string): void {
  // With the game closed there is nothing to reload: the next Play picks the files up.
  if (!keys.length || !isGameRunning(id)) return
  // Resource packs, shaders, data packs and worlds load without restarting.
  const modKeys = restartSensitiveKeys(contentFor(id), keys)
  if (!modKeys.length) {
    mainLog.info(`No restart needed for ${keys.length} installed file(s) in instance ${id}`)
    return
  }
  const state = readPendingRestart(id)
  const merged = new Set([...state.keys, ...modKeys])
  writePendingRestart(id, { since: state.since || Date.now(), keys: [...merged] })
  contentSink({ instanceId: id, pending: merged.size, message })
}

function clearPendingRestart(id: string): void {
  const state = readPendingRestart(id)
  if (!state.keys.length) return
  writePendingRestart(id, { since: 0, keys: [] })
  contentSink({ instanceId: id, pending: 0 })
}

/* What the live agent attached to the current process; cleared on next start. */

function liveFile(id: string): string {
  return path.join(instanceRoot(id), 'live-loaded.json')
}

function readLiveLoaded(id: string): string[] {
  try {
    const file = liveFile(id)
    if (!fs.existsSync(file)) return []
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : []
  } catch {
    return []
  }
}

function writeLiveLoaded(id: string, keys: string[]): void {
  try {
    ensureDir(instanceRoot(id))
    fs.writeFileSync(liveFile(id), JSON.stringify(keys, null, 2))
  } catch (error) {
    mainLog.warn('Could not save the live-loaded list', error)
  }
}

function markLiveLoaded(id: string, keys: string[]): void {
  if (!keys.length) return
  const merged = new Set([...readLiveLoaded(id), ...keys])
  writeLiveLoaded(id, [...merged])
  contentSink({ instanceId: id, pending: readPendingRestart(id).keys.length })
}

function clearLiveLoaded(id: string): void {
  if (!readLiveLoaded(id).length) return
  writeLiveLoaded(id, [])
}

/* ------------------------------ disk watching ------------------------------ */

/** One short line for the UI, e.g. "Detected 3 new mods". */
function describeDiskChange(type: ContentType, count: number): string | undefined {
  if (!count) return undefined
  const label = contentLabel(type)
  const plural = label.endsWith('s') ? label : `${label}s`
  return `Detected ${count} new ${count === 1 ? label : plural}`
}

/**
 * Drops rows whose file no longer exists. The watcher reports the removal, but
 * the index must also survive a missed event (a rename done while the launcher
 * was closed), so the existence check is the source of truth.
 */
function pruneMissingContent(instance: Instance, type: ContentType, names: string[]): void {
  const folder = CONTENT_FOLDERS[type]
  if (!folder) return
  const root = instanceRoot(instance.id)
  const candidates = new Set(names)
  const items = contentFor(instance.id)
  const missing = items.filter((entry) => {
    if (entry.type !== type) return false
    if (candidates.size && !candidates.has(entry.fileName)) return false
    const full = path.join(root, folder, entry.fileName)
    // An enabled file can live on disk as x.jar or x.jar.disabled.
    return (
      !fs.existsSync(full) &&
      !fs.existsSync(`${full}.disabled`) &&
      !fs.existsSync(full.replace(/.disabled$/i, ''))
    )
  })
  if (!missing.length) return
  const keys = new Set(missing.map((entry) => entry.key))
  saveContent(
    instance.id,
    items.filter((entry) => !keys.has(entry.key))
  )
  mainLog.info(
    `${instance.name}: removed ${missing.length} vanished ${type} row(s) from the content list`
  )
}

/**
 * A rename on disk (including `.jar` ↔ `.jar.disabled`) keeps the row it
 * already had: matching by the old file name prevents the folder scan from
 * adding a second placeholder next to the real entry.
 */
function renameContentRows(
  instance: Instance,
  type: ContentType,
  pairs: { from: string; to: string }[]
): void {
  const folder = CONTENT_FOLDERS[type]
  if (!folder || !pairs.length) return
  const items = [...contentFor(instance.id)]
  const root = instanceRoot(instance.id)
  let changed = false
  for (const pair of pairs) {
    const index = items.findIndex((entry) => entry.type === type && entry.fileName === pair.from)
    if (index < 0) continue
    let sizeBytes: number | undefined
    let modifiedAt: number | undefined
    try {
      const stat = fs.statSync(path.join(root, folder, pair.to))
      sizeBytes = stat.size
      modifiedAt = stat.mtimeMs
    } catch {
      // The new name is reported again if it really vanished.
    }
    items[index] = {
      ...items[index],
      fileName: pair.to,
      relPath: path.join(folder, pair.to),
      enabled: !pair.to.toLowerCase().endsWith('.disabled'),
      sizeBytes,
      modifiedAt
    }
    changed = true
    mainLog.info(`${instance.name}: ${pair.from} → ${pair.to} renamed in the content list`)
  }
  if (changed) saveContent(instance.id, items)
}

/** Refreshes size and date of rows whose file changed on disk, in place. */
function refreshContentRows(
  instance: Instance,
  type: ContentType,
  names: string[]
): InstalledContent[] {
  const folder = CONTENT_FOLDERS[type]
  if (!folder || !names.length) return []
  const items = [...contentFor(instance.id)]
  const root = instanceRoot(instance.id)
  const refreshed: InstalledContent[] = []
  let changed = false
  for (const name of names) {
    const index = items.findIndex((entry) => entry.type === type && entry.fileName === name)
    if (index < 0) continue
    try {
      const stat = fs.statSync(path.join(root, folder, name))
      items[index] = { ...items[index], sizeBytes: stat.size, modifiedAt: stat.mtimeMs }
      refreshed.push(items[index])
      changed = true
    } catch {
      // Gone between the diff and this read: pruneMissingContent handles it.
    }
  }
  if (changed) saveContent(instance.id, items)
  return refreshed
}

/**
 * Turns a folder diff into list rows for the renderer and keeps the pending
 * restart flags honest. Only files the launcher did not write count as
 * "external", so installing from the launcher never shows a duplicate notice.
 */
function applyDiskDiff(event: DiskDiffEvent): void {
  const instance = getInstance(event.instanceId)
  if (!instance) return
  const folder = CONTENT_FOLDERS[event.type]
  // Snapshot the rows before pruning: the vanished files leave the index here,
  // and the list still needs their keys to drop the rows on screen.
  const before = contentFor(event.instanceId)
  const removedNames = [...event.removed, ...event.renamed.map((pair) => pair.from)]

  if (folder) {
    renameContentRows(instance, event.type, event.renamed)
    reconcileContentFolder(instance, event.type)
    pruneMissingContent(instance, event.type, event.removed)
  }

  const items = contentFor(event.instanceId)
  const byFile = new Map(items.map((entry) => [entry.fileName, entry]))
  const addedNames = [...event.added, ...event.renamed.map((pair) => pair.to)]
  const added = addedNames
    .map((name) => byFile.get(name))
    .filter((entry): entry is InstalledContent => Boolean(entry))
  // Modified files keep their row; only size and date are refreshed.
  const touched = refreshContentRows(instance, event.type, event.modified)
  const rows = [...added, ...touched]
  const external = added.some((entry) => entry.projectId.startsWith('local:'))
  const message = external ? describeDiskChange(event.type, added.length) : undefined

  contentDiffSink({
    instanceId: event.instanceId,
    type: event.type,
    added: event.added,
    removed: event.removed,
    modified: event.modified,
    renamed: event.renamed,
    items: rows,
    removedKeys: removedRowKeys(before, items, event.type, removedNames),
    modifiedKeys: touched.map((entry) => entry.key),
    external,
    message,
    at: Date.now()
  })

  if (folder)
    markPendingRestart(
      event.instanceId,
      rows.map((entry) => entry.key),
      message
    )
  // Counters, the health bar and the Mods tab read the same inventory, so one
  // event is enough for them to recompute from the updated index.
  contentSink({ instanceId: event.instanceId, pending: pendingRestartCount(event.instanceId) })
}

/** Connects the central watcher to the content index (called once at startup). */
export function wireContentWatch(): void {
  setContentWatchSink(applyDiskDiff)
  setBackupScanSeconds(settingsStore.get().watchBackupSeconds ?? 0)
}

/** Starts (or keeps) the watcher of one instance. Safe to call repeatedly. */
export function startContentWatcher(id: string): void {
  if (!getInstance(id)) return
  if (!settingsStore.get().watchContentChanges) return
  try {
    startContentWatch(id, instanceRoot(id))
  } catch (error) {
    mainLog.warn(`Could not start the content watcher for instance ${id}`, error)
  }
}

export function stopContentWatcher(id: string): void {
  stopContentWatch(id)
}

/**
 * Startup: the open instance first, the rest staggered. Disabled by
 * "Detect file changes automatically" in Settings.
 */
export function startAllContentWatchers(): void {
  if (!settingsStore.get().watchContentChanges) return
  queueContentWatches(
    listInstances().map((instance) => ({
      instanceId: instance.id,
      root: instanceRoot(instance.id)
    }))
  )
}

/** The open instance gets the extra backup scan; null releases the focus. */
export function focusInstanceContent(id: string | null): void {
  focusContentWatch(id)
  if (id) startContentWatcher(id)
}

/** Forced full rescan behind the Refresh button (ignores the debounce). */
export async function rescanInstanceContent(id: string): Promise<number> {
  const instance = getInstance(id)
  if (!instance) return 0
  focusInstanceContent(id)
  if (isContentWatchActive(id)) return rescanContentWatch(id)
  // "Detect file changes automatically" is off: Refresh still has to rescan,
  // otherwise a file deleted by hand would stay in the list forever.
  const countOf = (type: ContentType): number =>
    contentFor(id).filter((entry) => entry.type === type).length
  let changes = 0
  for (const type of ['mod', 'resourcepack', 'shader', 'datapack'] as ContentType[]) {
    const before = countOf(type)
    reconcileContentFolder(instance, type)
    pruneMissingContent(instance, type, [])
    changes += Math.abs(countOf(type) - before)
  }
  mainLog.info(`Refresh in ${instance.name} (watcher off): ${changes} change(s) reconciled`)
  contentSink({ instanceId: id, pending: pendingRestartCount(id) })
  return changes
}

/** Applies the "Detect file changes automatically" setting right away. */
export function refreshContentWatchSettings(): void {
  const stored = settingsStore.get()
  if (stored.watchContentChanges) {
    startAllContentWatchers()
    setBackupScanSeconds(stored.watchBackupSeconds ?? 0)
  } else {
    stopAllContentWatches()
  }
}

export function getInstance(id: string): Instance | null {
  return instancesStore.get().find((instance) => instance.id === id) ?? null
}

/**
 * Same as getInstance, but throws a readable error. A non-null assertion used
 * to surface as "Cannot read properties of null (reading 'settings')" while a
 * launch was already under way.
 */
function requireInstance(id: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('This instance no longer exists.')
  return instance
}

function persist(instance: Instance): void {
  const all = instancesStore.get()
  const index = all.findIndex((entry) => entry.id === instance.id)
  if (index >= 0) all[index] = instance
  else all.push(instance)
  instancesStore.set([...all])
  try {
    fs.writeFileSync(
      path.join(instanceRoot(instance.id), 'instance.json'),
      JSON.stringify(instance, null, 2)
    )
  } catch {
    // instance folder may not exist yet
  }
}

function setStatus(id: string, status: Instance['status']): void {
  const instance = getInstance(id)
  if (!instance) return
  persist({ ...instance, status })
}

/**
 * Always closes a progress task. Without this the last "Running Forge
 * installer..." event stays on screen forever, because no further progress is
 * reported once the child process exits.
 */
function finishProgress(instanceId: string, detail?: string, failed = false): void {
  progressSink({ stage: 'done', current: 1, total: 1, detail, done: true, failed, instanceId })
}

/** The pipeline is past its downloads: report the honest finalizing phase. */
function finalizeContentProgress(instanceId: string, detail: string): void {
  if (activeImport) return
  progressSink({ stage: 'finalizing', current: 1, total: 1, detail, instanceId })
}

/** Only a pipeline that really ended emits `done`; this is never decorative. */
function finishContentProgress(instanceId: string, detail: string): void {
  if (activeImport) return
  progressSink({ stage: 'done', current: 1, total: 1, detail, done: true, instanceId })
}


/**
 * Startup only: a status left mid-launch (or mid-install) by a crash or a
 * closed window is stale once no game process exists. Games that survived the
 * restart are adopted afterwards by reconcileRunningGames().
 */
export function clearOrphanLaunchStates(): Instance[] {
  const stale: Instance['status'][] = ['preparing', 'downloading', 'launching']
  let changed = false
  const next = instancesStore.get().map((instance) => {
    if (!stale.includes(instance.status)) return instance
    const game = runningProcesses.get(instance.id)
    if (game?.alive() || launchingInstances.has(instance.id)) return instance
    changed = true
    return { ...instance, status: 'idle' as const }
  })
  if (changed) {
    instancesStore.set(next)
    mainLog.info('Cleared launch state left behind by a previous session')
  }
  return next
}

/**
 * Folder names follow the display name (windows-safe, no trailing dots).
 * The instance id stays in metadata so renaming never breaks IPC.
 */
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 64)
  const safe = cleaned || 'Instance'
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safe) ? `_${safe}` : safe
}

function uniqueFolder(name: string, exceptId?: string): string {
  const base = sanitizeFolderName(name)
  const taken = new Set(
    instancesStore
      .get()
      .filter((entry) => entry.id !== exceptId)
      .map((entry) => (entry.folder ?? entry.id).toLowerCase())
  )
  const exists = (folder: string): boolean =>
    taken.has(folder.toLowerCase()) || fs.existsSync(instanceDir(folder)) === true
  if (!exists(base)) return base
  for (let index = 2; index < 200; index++) {
    const candidate = `${base} (${index})`
    if (!exists(candidate)) return candidate
  }
  return `${base} (${crypto.randomBytes(2).toString('hex')})`
}

/**
 * Renames a staged import into its final folder. The instance object is the
 * one the caller already holds, so the folder it reports is updated too.
 */
function finalizeStagedInstance(id: string, folder: string): Instance | undefined {
  const instance = getInstance(id)
  if (!instance) return undefined
  const from = instanceDir(instance.folder ?? id)
  const to = instanceDir(folder)
  if (from !== to) {
    // Never merge into an existing folder: that could overwrite the user's own
    // instance. The folder name was reserved when the import started, so a
    // collision here means something outside the launcher took it.
    if (fs.existsSync(to)) {
      throw new Error(
        `The folder “${folder}” is already in use. Rename or move it, then retry the import.`
      )
    }
    try {
      ensureDir(path.dirname(to))
      if (fs.existsSync(from)) fs.renameSync(from, to)
    } catch (error) {
      mainLog.warn(`Could not move the imported instance into its folder`, error)
      throw new Error(
        'The pack was imported but its folder could not be moved into place. Close anything using it and try again.'
      )
    }
  }
  instance.folder = folder
  persist(instance)
  mainLog.info(`Imported instance ready at ${to}`)
  return instance
}

/** Deletes a staged import completely: memory, manifest, content and files. */
function discardStagedInstance(id: string): void {
  const instance = getInstance(id)
  instancesStore.set(instancesStore.get().filter((entry) => entry.id !== id))
  try {
    contentStore.update((draft) => {
      delete draft[id]
    })
  } catch (error) {
    mainLog.warn('Could not drop the content of the cancelled import', error)
  }
  if (!instance) return
  try {
    fs.rmSync(instanceDir(instance.folder ?? id), { recursive: true, force: true })
  } catch (error) {
    mainLog.warn('Could not delete the cancelled import folder', error)
  }
}

/**
 * Startup only: an import killed by a crash or a closed window leaves its
 * staged instance on disk. It was never finished, so it is removed instead of
 * being renamed into the library as a half-made pack.
 */
export function discardStagedImports(): number {
  const staged = instancesStore.get().filter((instance) => (instance.folder ?? '').startsWith('.staging'))
  for (const instance of staged) discardStagedInstance(instance.id)
  const root = path.join(instancesDir(), '.staging')
  try {
    if (fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true })
  } catch (error) {
    mainLog.warn('Could not delete the staging folder', error)
  }
  if (staged.length) mainLog.warn(`Removed ${staged.length} unfinished import(s) from a previous session`)
  return staged.length
}

/** Resolves the on-disk folder for an instance, falling back to its id. */
export function instanceRoot(id: string): string {
  const instance = instancesStore.get().find((entry) => entry.id === id)
  return instanceDir(instance?.folder || id)
}

export function instanceFolder(id: string): string {
  return instanceRoot(id)
}

/**
 * Older builds used the raw id as folder. Renames each instance once to its
 * display name, keeping collisions apart with " (2)" suffixes.
 */
export function migrateInstanceFolders(): void {
  const all = instancesStore.get()
  if (!all.length) return
  const taken = new Set<string>()
  let changed = false
  const next: Instance[] = []
  for (const instance of all) {
    const base = sanitizeFolderName(instance.name)
    let target = base
    let index = 1
    const current = instance.folder ?? instance.id
    const currentPath = instanceDir(current)
    for (;;) {
      const targetPath = instanceDir(target)
      const free =
        !taken.has(target.toLowerCase()) &&
        (!fs.existsSync(targetPath) || targetPath === currentPath)
      if (free) break
      index += 1
      target = `${base} (${index})`
    }
    taken.add(target.toLowerCase())
    if (target === current) {
      next.push(instance)
      continue
    }
    if (runningProcesses.has(instance.id)) {
      taken.add(current.toLowerCase())
      next.push(instance)
      continue
    }
    const targetPath = instanceDir(target)
    try {
      if (fs.existsSync(currentPath) && !fs.existsSync(targetPath))
        fs.renameSync(currentPath, targetPath)
    } catch (error) {
      mainLog.warn(`Could not rename the folder of ${instance.name}`, error)
      taken.add(current.toLowerCase())
      next.push(instance)
      continue
    }
    const migrated: Instance = {
      ...instance,
      folder: target,
      icon: instance.icon ? path.join(targetPath, path.basename(instance.icon)) : undefined,
      banner: instance.banner ? path.join(targetPath, path.basename(instance.banner)) : undefined
    }
    if (migrated.icon && !fs.existsSync(migrated.icon)) migrated.icon = undefined
    if (migrated.banner && !fs.existsSync(migrated.banner)) migrated.banner = undefined
    next.push(migrated)
    changed = true
  }
  if (!changed) return
  instancesStore.set(next)
  for (const instance of next) {
    try {
      fs.writeFileSync(
        path.join(instanceRoot(instance.id), 'instance.json'),
        JSON.stringify(instance, null, 2)
      )
    } catch {
      // a missing folder is recreated on the next write
    }
  }
  mainLog.info(
    `Renamed ${next.filter((entry) => entry.folder).length} instance folders to match their names`
  )
}

/**
 * Matches the instance's Fabric label to the branch that owns its Minecraft
 * version. `flavor` comes from the metadata; without it the stored label is
 * kept, so offline starts never guess a branch from the version number.
 */
export function effectiveLoader(
  loader: Loader,
  mcVersion: string,
  flavor?: FabricFlavor | null
): Loader {
  if (loader !== 'fabric' && loader !== 'legacyfabric') return loader
  if (flavor === 'legacy') return 'legacyfabric'
  if (flavor === 'modern') return 'fabric'
  return loader
}

/** Set by the Cancel button on the create-instance screen. */
let createCancelled = false

export function cancelInstanceCreate(): void {
  createCancelled = true
}

export async function createInstance(
  input: InstanceCreateInput,
  hooks: { onLoader?: (detail: string) => void } = {}
): Promise<Instance> {
  if (createCancelled) {
    createCancelled = false
    throw new Error('Creation cancelled')
  }
  const id = crypto.randomUUID()
  const name = input.name.trim() || 'New Instance'
  // Fabric is one loader for the user; the branch is a fact of the metadata,
  // not a version rule. Asking both services means 1.13.2 gets a build and a
  // version at the edge of an era never flips to the wrong one.
  const fabricFamily = input.loader === 'fabric' || input.loader === 'legacyfabric'
  const flavor: FabricFlavor | null | undefined = fabricFamily
    ? (input.loaderFlavor ?? (await fabricFlavorFor(input.mcVersion)))
    : undefined
  const loader = fabricFamily
    ? effectiveLoader(input.loader, input.mcVersion, flavor)
    : input.loader

  let loaderVersion = input.loaderVersion
  if (loader !== 'vanilla' && !loaderVersion) {
    const versions = await listLoaderVersions(loader, input.mcVersion)
    loaderVersion = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
  }
  // Refuse to build an instance whose loader has no build at all, naming only
  // the loaders that really answered for this version.
  if (loader !== 'vanilla' && !loaderVersion) {
    const matrix = await loaderMatrix(input.mcVersion)
    const requested = loader === 'legacyfabric' ? 'fabric' : loader
    throw new Error(noLoaderBuildsMessage(requested, input.mcVersion, suggestedLoaders(matrix)))
  }

  const folder = uniqueFolder(name)
  // Imports build in `.staging/<id>` and are renamed into their real folder
  // only after every download and check succeeded. A cancelled or failed
  // import deletes that folder, so nothing half-made is ever visible.
  const staging = input.staging === true
  const workFolder = staging ? path.join('.staging', id) : folder
  const dir = ensureDir(instanceDir(workFolder))
  for (const folderName of [
    'mods',
    'resourcepacks',
    'shaderpacks',
    'datapacks',
    'saves',
    'screenshots',
    'logs',
    'config'
  ]) {
    ensureDir(path.join(dir, folderName))
  }

  const instance: Instance = {
    id,
    name,
    description: input.description ?? '',
    // The pack author, never the user who imported it. Absent stays absent so
    // the UI can say "Unknown" instead of inventing a name.
    author: input.author?.trim() || undefined,
    icon: input.icon,
    group: input.group,
    folder: workFolder,
    mcVersion: input.mcVersion,
    loader,
    loaderVersion,
    loaderFlavor: flavor ?? undefined,
    created: Date.now(),
    playtimeMs: 0,
    status: 'idle',
    settings: defaultSettings()
  }
  // Resolve the free-text group into a real group so it shows up immediately.
  const groupName = input.group?.trim()
  if (groupName) {
    const existing = listGroups().find(
      (entry) => entry.name.toLowerCase() === groupName.toLowerCase()
    )
    const group = existing ?? createGroup({ name: groupName })
    instance.group = group.name
    instance.groupIds = [group.id]
  }
  persist(instance)
  if (staging) activeImport?.staged.push({ id, folder })

  /** Stops at the next safe point and removes everything this call created. */
  const checkCancelled = async (): Promise<void> => {
    if (!createCancelled) return
    createCancelled = false
    try {
      await deleteInstance(id)
    } catch (error) {
      mainLog.warn('Could not remove a cancelled instance folder', error)
    }
    throw new Error('Creation cancelled')
  }

  await checkCancelled()

  let loaderReady = loader === 'vanilla'
  let loaderFailure: string | undefined
  if (loader !== 'vanilla') {
    const label = `${loaderDisplayName(loader)} ${loaderVersion}`.trim()
    try {
      hooks.onLoader?.(`Installing ${label}`)
      if (!staging) {
        progressSink({
          stage: 'loader',
          current: 0,
          total: 1,
          detail: `Installing ${loaderDisplayName(loader)}...`,
          instanceId: id
        })
      }
      await installLoader(input.mcVersion, loader, loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
      loaderReady = true
      hooks.onLoader?.(`${label} installed`)
      if (!staging) finishProgress(id, `${label} installed`)
    } catch (error) {
      mainLog.warn(`Loader install failed for ${instance.name}`, error)
      const message = error instanceof Error ? error.message : 'Loader install failed'
      loaderFailure = message
      if (!staging) finishProgress(id, `${label} could not be installed: ${message}`, true)
    }
  }
  // A new instance that cannot install its loader is not usable: delete the
  // partial folder instead of leaving a broken instance behind. Other
  // instances and their worlds are never touched.
  if (loaderFailure) {
    try {
      await deleteInstance(id)
    } catch (error) {
      mainLog.warn('Could not remove the half-created instance folder', error)
    }
    throw new Error(
      `${loaderDisplayName(loader)} could not be installed: ${loaderFailure}`
    )
  }

  await checkCancelled()

  // Fabric-family loaders get the starter set their era actually supports.
  // A staged import brings its own mods, so it never adds any.
  if (loaderReady && !input.skipStarterMods && !staging) {
    const skipped = await installStarterMods(instance)
    // One truthful toast instead of mods that silently never arrive.
    if (skipped.length)
      finishProgress(id, `${loaderDisplayName(loader)} ready — ${skipped.join('; ')}`)
  }
  await checkCancelled()
  return instance
}

/**
 * Fabric API and Mod Menu only exist for 1.14+. Legacy Fabric (1.3–1.13.2)
 * uses its own project, legacy-fabric-api, which stops at 1.12.2: on 1.13.2
 * there is no compatible build, so the instance is created without it and the
 * skip message says so. Calendar releases such as 26.3 are always modern.
 */
export function starterModsFor(loader: Loader, mcVersion: string): string[] {
  if (loader === 'quilt') return ['qsl', 'modmenu']
  if (loader !== 'fabric' && loader !== 'legacyfabric') return []
  if (loader === 'legacyfabric' || compareMcVersions(mcVersion, '1.14') < 0) {
    return ['legacy-fabric-api']
  }
  return compareMcVersions(mcVersion, '1.17') >= 0
    ? ['fabric-api', 'modmenu', 'sodium']
    : ['fabric-api', 'modmenu']
}

/**
 * Installs the recommended mods for the loader era. Every step is logged (the
 * project asked for, the file chosen, the destination and the outcome) because
 * a silently skipped download used to look like mods that never appeared in
 * the mods folder.
 */
async function installStarterMods(instance: Instance): Promise<string[]> {
  const slugs = starterModsFor(instance.loader, instance.mcVersion)
  const skipped: string[] = []
  if (!slugs.length) return skipped
  const modsDir = ensureDir(path.join(instanceRoot(instance.id), CONTENT_FOLDERS.mod))
  mainLog.info(
    `Starter mods for ${instance.name} (${instance.loader} ${instance.mcVersion}, shown as Fabric): ${slugs.join(', ')} → ${modsDir}`
  )
  for (const slug of slugs) {
    try {
      const project = await getProject('modrinth', slug)
      mainLog.info(`Starter mod ${slug}: project ${project.id} (${project.name})`)
      // Resolve the file first so a legacy-tagged build can be picked explicitly.
      const file =
        (await findCompatibleFile('modrinth', project.id, instance.mcVersion, instance.loader)) ??
        (await getContentFiles('modrinth', project.id, instance.mcVersion).then(
          (files) => files.find((entry) => entry.gameVersions.includes(instance.mcVersion)) ?? null
        ))
      if (!file) {
        mainLog.warn(`Starter mod ${slug}: no build lists Minecraft ${instance.mcVersion}`)
        skipped.push(`${project.name} has no build for Minecraft ${instance.mcVersion}`)
        continue
      }
      mainLog.info(
        `Starter mod ${slug}: using ${file.fileName} (${file.id}, ${file.loaders.join('/') || 'no loader tag'}) from ${file.url}`
      )
      await installContent(instance.id, 'modrinth', 'mod', project.id, file.id)
      const dest = path.join(modsDir, sanitizeFileName(file.fileName))
      mainLog.info(
        `Starter mod ${slug}: installed to ${dest} (${fs.existsSync(dest) ? 'file present' : 'file missing'})`
      )
      if (!fs.existsSync(dest)) skipped.push(`${project.name} did not reach the mods folder`)
    } catch (error) {
      // One missing recommendation must never block instance creation.
      mainLog.warn(`Starter mod ${slug} could not be installed`, error)
      skipped.push(
        `${slug} was skipped: ${error instanceof Error ? error.message : 'install failed'}`
      )
    }
  }
  return skipped
}

export async function updateInstance(id: string, patch: InstancePatch): Promise<Instance> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const updated: Instance = {
    ...instance,
    ...patch,
    settings: { ...instance.settings, ...(patch.settings ?? {}) }
  }
  // Keep Fabric on the right branch when the Minecraft version changes.
  updated.loader = effectiveLoader(updated.loader, updated.mcVersion)
  // "Group" is still edited as free text in some dialogs: resolve it to a real
  // group so colors, icons and the Groups panel stay authoritative.
  if (patch.group !== undefined && patch.groupIds === undefined) {
    const name = patch.group.trim()
    if (!name) {
      updated.group = undefined
      updated.groupIds = []
    } else {
      const existing = listGroups().find((entry) => entry.name.toLowerCase() === name.toLowerCase())
      const group = existing ?? createGroup({ name })
      updated.group = group.name
      updated.groupIds = [group.id]
    }
  }
  // The folder follows the display name, so a rename moves the files with it.
  if (typeof patch.name === 'string' && patch.name.trim() && patch.name.trim() !== instance.name) {
    if (runningProcesses.has(id) || launchingInstances.has(id)) {
      throw new Error('Stop the game before renaming this instance.')
    }
    updated.name = patch.name.trim()
    const folder = uniqueFolder(updated.name, id)
    const from = instanceRoot(id)
    const to = instanceDir(folder)
    try {
      if (from !== to && fs.existsSync(from) && !fs.existsSync(to)) fs.renameSync(from, to)
      updated.folder = folder
      if (updated.icon) updated.icon = path.join(to, path.basename(updated.icon))
      if (updated.banner) updated.banner = path.join(to, path.basename(updated.banner))
    } catch (error) {
      mainLog.warn(`Could not rename the folder of ${updated.name}`, error)
      throw new Error(
        'Could not rename the instance folder. Close anything using its files and try again.'
      )
    }
  }
  if (patch.mcVersion && patch.mcVersion !== instance.mcVersion && !patch.loaderVersion) {
    // A loader build belongs to one Minecraft version: keep it would make the
    // next launch ask for a profile that does not exist.
    updated.loaderVersion = undefined
  }
  if (patch.mcVersion || patch.loader) {
    if (updated.loader === 'fabric' || updated.loader === 'legacyfabric') {
      const flavor =
        patch.mcVersion && patch.mcVersion !== instance.mcVersion
          ? await fabricFlavorFor(updated.mcVersion)
          : instance.loaderFlavor
      updated.loaderFlavor = flavor ?? undefined
      updated.loader = effectiveLoader(updated.loader, updated.mcVersion, flavor)
    }
  }
  persist(updated)
  if (patch.mcVersion || patch.loader || patch.loaderVersion) {
    try {
      let loaderVersion = updated.loaderVersion
      if (updated.loader !== 'vanilla' && !loaderVersion) {
        const versions = await listLoaderVersions(updated.loader, updated.mcVersion)
        loaderVersion = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
      }
      await installLoader(updated.mcVersion, updated.loader, loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
      if (loaderVersion !== updated.loaderVersion) persist({ ...updated, loaderVersion })
      finishProgress(id, `${loaderDisplayName(updated.loader)} ${loaderVersion ?? ''} ready`.trim())
    } catch (error) {
      mainLog.warn('Could not install loader after version change', error)
      finishProgress(id, error instanceof Error ? error.message : 'Loader install failed', true)
    }
  }
  return requireInstance(id)
}

function directoryUsage(dir: string): { sizeBytes: number; files: number } {
  let sizeBytes = 0
  let files = 0
  const walk = (current: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      try {
        sizeBytes += fs.statSync(full).size
        files += 1
      } catch {
        // Files removed or locked while measuring are skipped.
      }
    }
  }
  if (fs.existsSync(dir)) walk(dir)
  return { sizeBytes, files }
}

function countDirectories(dir: string): number {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
      .length
  } catch {
    return 0
  }
}

function countJars(dir: string): number {
  try {
    return fs.readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.jar')).length
  } catch {
    return 0
  }
}

/** Backups whose name belongs to this instance, including per-world archives. */
function instanceBackupFiles(instance: Instance): string[] {
  if (!fs.existsSync(BACKUPS_DIR)) return []
  const prefixes = [
    `${sanitizeFileName(instance.name)}-`,
    `${sanitizeFileName(instance.folder ?? instance.name)}-world-`
  ]
  try {
    return fs
      .readdirSync(BACKUPS_DIR)
      .filter((name) => name.endsWith('.zip') && prefixes.some((prefix) => name.startsWith(prefix)))
      .map((name) => path.join(BACKUPS_DIR, name))
  } catch {
    return []
  }
}

/** Refuses anything that is not strictly inside the configured instances folder. */
function assertInsideInstances(target: string): void {
  const base = path.resolve(instancesDir())
  const resolved = path.resolve(target)
  if (resolved === base || !resolved.startsWith(base + path.sep)) {
    throw new Error('Refusing to delete a path outside the instances folder.')
  }
}

function removeWithRetries(target: string): string | null {
  if (!fs.existsSync(target)) return null
  try {
    // Node retries EBUSY/EPERM/EACCES/ENOTEMPTY on Windows with these options.
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 })
  } catch (error) {
    mainLog.warn(`Could not remove ${target}`, error)
    return fs.existsSync(target) ? humanFileError(error) : null
  }
  return fs.existsSync(target) ? 'Some files are still in use by another program.' : null
}

export function instanceDeleteInfo(id: string): InstanceDeleteInfo {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const root = instanceRoot(id)
  const exists = fs.existsSync(root)
  const usage = directoryUsage(root)
  const backups = instanceBackupFiles(instance)
  let backupBytes = 0
  for (const file of backups) {
    try {
      backupBytes += fs.statSync(file).size
    } catch {
      // A backup deleted in the meantime simply does not count.
    }
  }
  return {
    id,
    name: instance.name,
    path: root,
    exists,
    running: runningProcesses.has(id),
    sizeBytes: usage.sizeBytes,
    mods: countJars(path.join(root, 'mods')),
    worlds: countDirectories(path.join(root, 'saves')),
    backups: { count: backups.length, sizeBytes: backupBytes }
  }
}

/**
 * Deletes the instance folder, its backups (optional), its content index and
 * its store entry. The entry is removed even when a locked file survives, so
 * the launcher never keeps a ghost instance; the leftover path is returned so
 * the UI can offer a retry.
 */
export async function deleteInstance(
  id: string,
  options: { deleteBackups?: boolean } = {}
): Promise<InstanceDeleteResult> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  if (runningProcesses.has(id)) throw new Error('Stop the game before deleting this instance.')
  const root = instanceRoot(id)
  assertInsideInstances(root)

  stopContentWatcher(id)
  const warnings: string[] = []
  const removalError = removeWithRetries(root)
  const leftoverPath = fs.existsSync(root) ? root : undefined
  if (leftoverPath) {
    warnings.push(`${instance.name} folder: ${removalError ?? 'still locked'}`)
  }

  let backupsDeleted = 0
  if (options.deleteBackups) {
    for (const file of instanceBackupFiles(instance)) {
      try {
        fs.rmSync(file, { force: true, maxRetries: 4, retryDelay: 200 })
        if (!fs.existsSync(file)) backupsDeleted += 1
        else warnings.push(`${path.basename(file)}: still locked`)
      } catch (error) {
        warnings.push(`${path.basename(file)}: ${humanFileError(error)}`)
      }
    }
  }

  instancesStore.set(instancesStore.get().filter((entry) => entry.id !== id))
  const content = contentStore.get()
  delete content[id]
  contentStore.set({ ...content })

  mainLog.info(
    `Deleted instance ${instance.name} (${root}), ${backupsDeleted} backup(s) removed, ${warnings.length} warning(s)`
  )
  return { warnings, backupsDeleted, leftoverPath }
}

/** Retries deleting an instance folder returned as a leftover. */
export async function purgeInstancePath(target: string): Promise<InstanceDeleteResult> {
  assertInsideInstances(target)
  removeWithRetries(target)
  const leftoverPath = fs.existsSync(target) ? target : undefined
  return {
    warnings: leftoverPath ? ['Some files are still in use by another program.'] : [],
    backupsDeleted: 0,
    leftoverPath
  }
}

export function duplicateInstance(id: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const newId = crypto.randomUUID()
  const source = instanceRoot(id)
  const folder = uniqueFolder(`${instance.name} (Copy)`)
  const target = ensureDir(instanceDir(folder))
  fs.cpSync(source, target, { recursive: true })
  // Image paths point inside the old folder, so re-target them at the copy.
  const copiedIcon = path.join(target, 'icon.png')
  const copiedBanner = path.join(target, 'banner.png')
  const copy: Instance = {
    ...instance,
    id: newId,
    folder,
    name: `${instance.name} (Copy)`,
    icon: fs.existsSync(copiedIcon) ? copiedIcon : undefined,
    banner: fs.existsSync(copiedBanner) ? copiedBanner : undefined,
    created: Date.now(),
    playtimeMs: 0,
    lastPlayed: undefined,
    status: 'idle'
  }
  persist(copy)
  const content = contentStore.get()
  contentStore.set({ ...content, [newId]: (content[id] ?? []).map((entry) => ({ ...entry })) })
  // The mod tools manifest travels with the folder, so it has to point at the copy.
  try {
    const manifestFile = path.join(target, '.unknow', 'manifest.json')
    if (fs.existsSync(manifestFile)) {
      const raw = JSON.parse(fs.readFileSync(manifestFile, 'utf-8')) as Record<string, unknown>
      fs.writeFileSync(
        manifestFile,
        JSON.stringify({ ...raw, instanceId: newId, history: [] }, null, 2),
        'utf-8'
      )
    }
  } catch (error) {
    mainLog.warn('Could not reset the mod tools manifest of the copy', error)
  }
  return copy
}

export async function playInstance(id: string): Promise<void> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  if (runningProcesses.has(id)) throw new Error('This instance is already running.')

  const account = getActiveAccount()
  if (!account) throw new Error('Add an account before playing.')

  const settings = settingsStore.get()
  let profile = account
  try {
    // Always renew silently before Play so an expired token never blocks the game.
    profile = await ensureValidMinecraftSession(account.id)
    profile = await verifyPlayAccount(profile)
  } catch (error) {
    // A Microsoft account already verified on this PC can play without internet.
    const transient = !(error instanceof Error && /sign in|own Minecraft/i.test(error.message))
    if (transient && account.ownsMinecraft && account.uuid && account.username && account.accessToken) {
      profile = account
    } else {
      setStatus(id, 'idle')
      throw error
    }
  }

  stoppingInstances.delete(id)
  launchingInstances.add(id)
  setStatus(id, 'preparing')
  try {
    // Stored instances know their branch; only really old ones need the
    // metadata answer, and that answer is persisted for next time.
    let flavor = instance.loaderFlavor
    if (!flavor && (instance.loader === 'fabric' || instance.loader === 'legacyfabric')) {
      flavor = (await fabricFlavorFor(instance.mcVersion)) ?? undefined
    }
    const loader = effectiveLoader(instance.loader, instance.mcVersion, flavor)
    if (loader !== instance.loader || flavor !== instance.loaderFlavor) {
      instance.loader = loader
      instance.loaderFlavor = flavor
      persist({ ...instance, loader, loaderFlavor: flavor, loaderVersion: instance.loaderVersion })
    }
    let loaderVersion = instance.loaderVersion
    if (loader !== 'vanilla' && !loaderVersion) {
      const versions = await listLoaderVersions(loader, instance.mcVersion)
      loaderVersion = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
      if (loaderVersion) persist({ ...instance, loaderVersion })
    }
    if (loader !== 'vanilla') {
      await installLoader(instance.mcVersion, loader, loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
      // The loader step is over; the game download reports its own stages.
      finishProgress(id)
    }

    const versionJson = await resolveVersion(
      loaderVersion ? `${instance.mcVersion}-${loader}-${loaderVersion}` : instance.mcVersion
    )
    const required = requiredJavaMajor(versionJson)
    const onJavaProgress = (info: JavaProgress): void => progressSink({ ...info, instanceId: id })
    const java = await ensureJava(
      required,
      instance.settings.javaPath || settings.javaPath,
      onJavaProgress
    )

    setStatus(id, 'downloading')
    const logPath = path.join(instanceRoot(id), 'logs', 'launch.log')
    ensureDir(path.dirname(logPath))

    if (instance.settings.preLaunch?.trim()) {
      await new Promise<void>((resolve) => {
        exec(
          instance.settings.preLaunch,
          { cwd: instanceRoot(id), windowsHide: true },
          (_error, stdout, stderr) => {
            if (stdout)
              logSink({
                instanceId: id,
                line: { stream: 'stdout', line: stdout, time: Date.now() }
              })
            if (stderr)
              logSink({
                instanceId: id,
                line: { stream: 'stderr', line: stderr, time: Date.now() }
              })
            resolve()
          }
        )
      })
    }

    // The bridge is opened before the game starts so the agent has a port to
    // connect back to. Missing agent files simply mean no live updates.
    closeAgentSession(id)
    const agent = await openAgentSession(id)
    const fullInstance = requireInstance(id)
    const base = requireInstance(id)
    // Recommended heap keeps heavy modpacks stable without starving the OS.
    if (fullInstance.settings.autoRam ?? settings.useRecommendedRam) {
      const { recommended } = await suggestedRam(id)
      fullInstance.settings.maxRamMb = recommended
      fullInstance.settings.minRamMb = Math.min(1024, recommended)
    }
    const onLog = (line: LogLine): void => {
      const buffer = logBuffers.get(id) ?? []
      buffer.push(line)
      if (buffer.length > 2000) buffer.splice(0, buffer.length - 2000)
      logBuffers.set(id, buffer)
      logSink({ instanceId: id, line })
    }

    await launchInstance(
      {
        instance: fullInstance,
        account: profile,
        java: { ...java, source: 'detected' },
        minRamMb: fullInstance.settings.minRamMb,
        maxRamMb: fullInstance.settings.maxRamMb,
        jvmArgs: fullInstance.settings.jvmArgs || settings.defaultJvmArgs,
        resolution: {
          width: fullInstance.settings.resolutionWidth,
          height: fullInstance.settings.resolutionHeight
        },
        fullscreen: fullInstance.settings.fullscreen,
        autoJoin: fullInstance.settings.autoJoin,
        logPath,
        gameDir: instanceRoot(id),
        onLog,
        agent: agent ?? undefined
      },
      async (event) => {
        // taskkill on Windows ends the JVM with code 1. When the user pressed
        // Stop, that is a normal close, not a crash.
        const stopped = stoppingInstances.delete(id)
        const finalEvent =
          event.status === 'crashed' && stopped
            ? { ...event, status: 'exited' as const, message: 'Game closed' }
            : event
        if (finalEvent.status === 'exited' || finalEvent.status === 'crashed') stoppingInstances.delete(id)
        playSink(finalEvent)
        if (finalEvent.status === 'running') {
          launchingInstances.delete(id)
          startTimes.set(id, Date.now())
          // The loader already read the folders, so anything marked before this
          // point is loaded and the pending flags can be cleared.
          clearPendingRestart(id)
          clearLiveLoaded(id)
          startContentWatcher(id)
          persist({ ...base, status: 'running', lastPlayed: Date.now() })
        }
        if (finalEvent.status === 'exited' || finalEvent.status === 'crashed') {
          launchingInstances.delete(id)
          runningProcesses.delete(id)
          // The game is closed: the files installed meanwhile load next time.
          clearPendingRestart(id)
          closeAgentSession(id)
          const started = startTimes.get(id)
          startTimes.delete(id)
          const current = getInstance(id) ?? base
          const elapsed = started ? Date.now() - started : 0
          persist({ ...current, status: finalEvent.status, playtimeMs: current.playtimeMs + elapsed })
          if (settings.afterLaunch === 'close') {
            // window handling lives in the renderer; nothing to close here
          }
          if (base.settings.postExit?.trim()) {
            exec(base.settings.postExit, { cwd: instanceRoot(id), windowsHide: true })
          }
        }
        if (finalEvent.status === 'launching' || finalEvent.status === 'running') {
          // Keep status in the store until the process exits.
        }
      }
    )
    launchingInstances.delete(id)
  } catch (error) {
    launchingInstances.delete(id)
    closeAgentSession(id)
    setStatus(id, 'crashed')
    const message = error instanceof Error ? error.message : 'Launch failed'
    // A structured download/Java failure travels with the event so the window
    // can show the stage, the host and the HTTP status next to Retry.
    const failure = error instanceof PlayFailureError ? error.failure : undefined
    if (failure) recordPlayFailure(failure)
    // Clears the stuck progress bar and surfaces the reason as an error toast.
    finishProgress(id, message, true)
    playSink({ instanceId: id, status: 'crashed', message, failure })
    throw error
  }
}

export async function killInstance(id: string): Promise<void> {
  const game = runningProcesses.get(id)
  if (!game) {
    // Nothing alive: drop stale launch state instead of surfacing an error.
    launchingInstances.delete(id)
    const instance = getInstance(id)
    if (instance && instance.status !== 'idle') persist({ ...instance, status: 'idle' })
    return
  }
  stoppingInstances.add(id)
  game.kill()
  const deadline = Date.now() + 6000
  while (Date.now() < deadline && game.alive()) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!game.alive()) {
    const instance = getInstance(id)
    if (instance) finishRun(id, instance, 'exited')
  }
}

/**
 * Soft relaunch: stops the game and immediately starts it again with the same
 * instance and account so newly installed mods are loaded by the mod loader.
 */
export async function restartInstance(id: string): Promise<void> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  if (isGameRunning(id)) {
    await killInstance(id)
    if (isGameRunning(id)) throw new Error('Minecraft is still closing. Try again in a moment.')
    // Windows keeps the JVM's file handles briefly after the process exits.
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
  await playInstance(id)
}

export async function repairInstance(id: string): Promise<void> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  setStatus(id, 'preparing')
  try {
    if (instance.loader !== 'vanilla') {
      await installLoader(instance.mcVersion, instance.loader, instance.loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
    }
    const result = await verifyInstanceFiles(instance)
    mainLog.info(
      `Repair ${instance.name}: ${result.removed} of ${result.checked} libraries removed`
    )
    await createBackup(id)
  } finally {
    setStatus(id, 'idle')
    // Repair can stop at a loader message too; always close the progress task.
    finishProgress(id)
  }
}

export function openInstanceFolder(id: string): string {
  return instanceRoot(id)
}

/* ------------------------------- content ------------------------------- */

function contentFor(id: string): InstalledContent[] {
  return contentStore.get()[id] ?? []
}

/**
 * Names, versions and authors for the files an import just wrote. The same
 * pipeline runs for a code, an .mrpack and a .zip, and a failure never stops
 * the import: the jar metadata already in the rows is shown instead.
 */
async function enrichIdentities(
  instance: Instance,
  items: InstalledContent[],
  onIssue?: (message: string) => void
): Promise<void> {
  if (!items.length) return
  try {
    const identified = await identifyImportedContent(instance, instanceRoot(instance.id), items)
    for (let index = 0; index < items.length; index += 1) items[index] = identified[index]
  } catch (error) {
    mainLog.warn(`Could not identify the imported files of ${instance.name}`, error)
    onIssue?.('The mod names could not be read from the providers; the names inside the jars are shown.')
  }
}

function saveContent(id: string, items: InstalledContent[]): void {
  // A provider row always wins over the placeholder the folder scan created for
  // the same file, otherwise installing would leave two rows for one jar.
  const tracked = new Set(
    items.filter((item) => !item.projectId.startsWith('local:')).map((item) => item.fileName)
  )
  const deduped = items.filter(
    (item) => !item.projectId.startsWith('local:') || !tracked.has(item.fileName)
  )
  // Live/pending flags describe the current process and must not go to disk.
  const clean = deduped.map((item) => {
    const copy = { ...item }
    delete copy.live
    delete copy.liveApplied
    delete copy.pendingRestart
    return copy
  })
  contentStore.set({ ...contentStore.get(), [id]: clean })
}

/* ----------------------------- mod identities ----------------------------- */

interface ModJarIdentity {
  modId?: string
  name?: string
  version?: string
  mcRange?: string
}

/** Hash → metadata, so the same jar is never opened twice. */
const modIdentityCache = new Map<string, ModJarIdentity>()

function readModJar(file: string, loader: Loader): ModJarIdentity {
  try {
    const parsed = parseJar(file, loader)
    return {
      modId: parsed.meta.modId?.trim() || undefined,
      name: parsed.meta.name?.trim() || undefined,
      version: parsed.meta.version?.trim() || undefined,
      mcRange: parsed.meta.mcRange
    }
  } catch {
    return {}
  }
}

/**
 * Fills the manifest rows with the id, visible name and version declared in
 * the jar. The cache is keyed by the file hash, so a replaced jar is read
 * again and an unchanged one is free.
 */
async function hydrateModIdentities(instance: Instance, items: InstalledContent[]): Promise<void> {
  let changed = false
  for (const item of items) {
    if (item.type !== 'mod') continue
    const file = path.join(instanceRoot(instance.id), item.relPath)
    if (!fs.existsSync(file)) continue
    if (!item.sha1) {
      try {
        item.sha1 = await sha1File(file)
        changed = true
      } catch {
        continue
      }
    }
    let identity = modIdentityCache.get(item.sha1)
    if (!identity) {
      identity = readModJar(file, instance.loader)
      modIdentityCache.set(item.sha1, identity)
    }
    if (!identity.modId) continue
    if (item.modId !== identity.modId) {
      item.modId = identity.modId
      changed = true
    }
    if (identity.name && (!item.name || /\.[a-z0-9]{2,5}$/i.test(item.name))) {
      item.name = identity.name
      changed = true
    }
    if (identity.version && (!item.versionName || item.versionName === 'Local file')) {
      item.versionName = identity.version
      changed = true
    }
  }
  if (changed) saveContent(instance.id, items)
}

function modIdentityEntry(instance: Instance, item: InstalledContent): ModIdentityEntry {
  const local = item.provider === 'curseforge' && item.projectId.startsWith('local:')
  const mcRange = extraIdentityRange(item.relPath)
  return {
    relPath: item.relPath,
    modId: item.modId,
    projectId: local ? undefined : item.projectId,
    provider: local ? undefined : item.provider,
    name: item.name,
    version: item.versionName,
    installedAt: item.installedAt,
    compatible: !mcRange || satisfiesRange(mcRange, instance.mcVersion)
  }
}

/** mcRange learned while hydrating, by relative path for this review. */
let identityRanges = new Map<string, string>()
function extraIdentityRange(relPath: string): string | undefined {
  return identityRanges.get(relPath)
}

/**
 * Scans the instance and returns what would be removed. Nothing is deleted
 * here: the dialog shows this plan and only then calls the remove function.
 */
export async function reviewContentDuplicates(
  instanceId: string
): Promise<{ scanned: number; plan: DuplicatePlan }> {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  reconcileContentFolder(instance, 'mod')
  const items = contentFor(instanceId).filter((item) => item.type === 'mod')
  await hydrateModIdentities(instance, items)
  identityRanges = new Map()
  for (const item of items) {
    const file = path.join(instanceRoot(instanceId), item.relPath)
    if (!fs.existsSync(file) || !item.sha1) continue
    const known = modIdentityCache.get(item.sha1)
    if (known?.mcRange) identityRanges.set(item.relPath, known.mcRange)
  }
  const plan = planDuplicateRemoval(items.map((item) => modIdentityEntry(instance, item)))
  if (isFabricFamily(instance.loader)) {
    // Fabric API is never part of a removal plan, even when two copies exist.
    const keepProtected = (entry: { relPath: string }): boolean =>
      !items.some(
        (item) =>
          normalizeRel(item.relPath) === normalizeRel(entry.relPath) && isFabricApiIdentity(item)
      )
    plan.remove = plan.remove.filter(keepProtected)
    plan.groups = plan.groups
      .map((group) => ({ ...group, remove: group.remove.filter(keepProtected) }))
      .filter((group) => group.remove.length > 0)
  }
  return { scanned: items.length, plan }
}

function backupRoot(instanceId: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return ensureDir(path.join(instanceRoot(instanceId), '.duplicates-backup', stamp))
}

/** Moves one file out of the mods folder instead of deleting it outright. */
function backupModFile(instance: Instance, relPath: string, stamp?: string): string | null {
  const from = path.join(instanceRoot(instance.id), relPath)
  if (!fs.existsSync(from)) return null
  const root = stamp ?? backupRoot(instance.id)
  const target = path.join(root, relPath)
  ensureDir(path.dirname(target))
  try {
    fs.renameSync(from, target)
  } catch {
    fs.cpSync(from, target, { force: true })
    fs.rmSync(from, { force: true })
  }
  return target
}

/**
 * Applies a review: only files that are still part of the plan are moved, so a
 * stale dialog can never delete something the scan no longer calls a duplicate.
 */
export async function removeContentDuplicates(
  instanceId: string,
  relPaths: string[]
): Promise<{ moved: string[]; backup: string }> {
  const review = await reviewContentDuplicates(instanceId)
  const allowed = new Set(review.plan.remove.map((entry) => entry.relPath))
  const targets = relPaths.filter(
    (relPath) =>
      allowed.has(relPath) && !isProtectedFabricApi(instanceId, null, relPath)
  )
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  const root = backupRoot(instanceId)
  const moved: string[] = []
  for (const relPath of targets) {
    if (backupModFile(instance, relPath, root)) moved.push(relPath)
  }
  if (moved.length) {
    saveContent(
      instanceId,
      contentFor(instanceId).filter((entry) => !moved.includes(entry.relPath))
    )
    mainLog.info(
      `${instance.name}: ${moved.length} duplicate mod file(s) moved to ${root}`
    )
  }
  return { moved, backup: root }
}

/**
 * After a mod is downloaded, its jar decides what it is. Any other copy with
 * the same exact mod id is moved to the backup folder, which is what stops one
 * mod from being installed twice under two providers or two file names.
 */
async function removeOtherCopies(
  instance: Instance,
  items: InstalledContent[],
  entry: InstalledContent
): Promise<void> {
  if (entry.type !== 'mod') return
  const file = path.join(instanceRoot(instance.id), entry.relPath)
  if (!fs.existsSync(file)) return
  if (!entry.sha1) {
    try {
      entry.sha1 = await sha1File(file)
    } catch {
      return
    }
  }
  let identity = modIdentityCache.get(entry.sha1)
  if (!identity) {
    identity = readModJar(file, instance.loader)
    modIdentityCache.set(entry.sha1, identity)
  }
  if (!identity.modId) return
  entry.modId = identity.modId
  if (identity.name && /\.[a-z0-9]{2,5}$/i.test(entry.name)) entry.name = identity.name
  if (identity.version && entry.versionName === 'Local file') entry.versionName = identity.version
  const others = items.filter(
    (item) =>
      item.type === 'mod' &&
      item.relPath !== entry.relPath &&
      item.modId === identity.modId
  )
  for (const other of others) {
    if (backupModFile(instance, other.relPath)) {
      const index = items.indexOf(other)
      if (index >= 0) items.splice(index, 1)
      mainLog.info(
        `${instance.name}: replaced ${other.fileName} with ${entry.fileName} (same mod id ${identity.modId})`
      )
    }
  }
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
}

function contentFolder(type: ContentType): string {
  return CONTENT_FOLDERS[type] ?? 'mods'
}

function notifyContentProgress(info: ProgressInfo & { instanceId?: string }): void {
  // An import reports through its own task, phase by phase. Letting the
  // content pipeline report too would create a second "Preparing …" card for
  // the same operation, and the two bars would disagree.
  if (activeImport) return
  progressSink(info)
}

async function resolveDependencies(
  instance: Instance,
  file: ContentFile,
  provider: 'curseforge' | 'modrinth',
  providerType: ContentType,
  installed: InstalledContent[],
  visited: Set<string>,
  depth = 0
): Promise<void> {
  if (depth > 2) return
  for (const dependency of file.dependencies) {
    if (dependency.type !== 'required') continue
    const key = `${provider}:${dependency.projectId}`
    if (visited.has(key) || installed.some((entry) => entry.key === key)) continue
    visited.add(key)
    try {
      let depFile: ContentFile | null = null
      if (dependency.versionId)
        depFile = await getContentFile(provider, dependency.projectId, dependency.versionId)
      else
        depFile = await findCompatibleFile(
          provider,
          dependency.projectId,
          instance.mcVersion,
          instance.loader
        )
      if (!depFile) continue
      let name = depFile.name
      let author = 'Dependency'
      let iconUrl: string | undefined
      let slug: string | undefined
      try {
        const project = await getProject(provider, dependency.projectId)
        name = project.name
        author = project.author
        iconUrl = project.iconUrl
        slug = project.slug
      } catch {
        // keep the file name
      }
      const entry: InstalledContent = {
        key,
        provider,
        projectId: dependency.projectId,
        slug,
        name,
        fileName: sanitizeFileName(depFile.fileName),
        relPath: '',
        type: providerType === 'modpack' ? 'mod' : providerType,
        versionId: depFile.id,
        versionName: depFile.name,
        author,
        iconUrl,
        sha1: depFile.sha1,
        enabled: true,
        installedAt: Date.now(),
        url: depFile.url
      }
      await downloadContentFile(
        instance,
        entry,
        depFile,
        providerType === 'modpack' ? 'mod' : providerType
      )
      installed.push(entry)
      await resolveDependencies(
        instance,
        depFile,
        provider,
        providerType,
        installed,
        visited,
        depth + 1
      )
    } catch (error) {
      mainLog.warn(`Dependency ${dependency.projectId} could not be installed`, error)
    }
  }
}

interface FabricModManifest {
  depends?: Record<string, string>
}

/**
 * Judges a mod by what its jar declares, because CurseForge's loader tag is
 * routinely wrong for old versions: a 1.12.2 build tagged "Fabric" may need
 * the current Fabric API, which only exists from 1.14 on. Only Fabric jars are
 * judged; Forge jars on a Fabric instance are refused, and anything without a
 * Fabric manifest is left to the version filter.
 */
function fabricJarVerdict(jarPath: string, instance: Instance): string | null {
  if (instance.loader !== 'fabric' && instance.loader !== 'legacyfabric') return null
  let zip: AdmZip
  try {
    zip = new AdmZip(jarPath)
  } catch {
    return null
  }
  const manifestEntry = zip.getEntry('fabric.mod.json')
  if (!manifestEntry) {
    return zip.getEntry('mods.toml') ? 'it is a Forge mod' : null
  }
  let manifest: FabricModManifest
  try {
    manifest = JSON.parse(manifestEntry.getData().toString('utf8')) as FabricModManifest
  } catch {
    return null
  }
  const depends = manifest.depends ?? {}
  const legacy = instance.loader === 'legacyfabric'
  const needsFabricApi = 'fabric-api' in depends && !('legacy-fabric-api' in depends)
  const needsLegacyApi = 'legacy-fabric-api' in depends
  if (legacy && needsFabricApi) {
    return 'it needs Fabric API, which does not exist for this Minecraft version'
  }
  if (!legacy && needsLegacyApi) return 'it is built for old Minecraft versions'
  const loaderRange = depends.fabricloader ?? depends['fabric-loader']
  if (loaderRange && instance.loaderVersion && !satisfiesRange(loaderRange, instance.loaderVersion)) {
    return `it needs Fabric loader ${loaderRange}`
  }
  return null
}

async function downloadContentFile(
  instance: Instance,
  entry: InstalledContent,
  file: ContentFile,
  type: ContentType,
  hooks: { signal?: AbortSignal; onProgress?: (received: number, total: number) => void } = {}
): Promise<void> {
  if (!file.url) throw new Error(`No download URL for ${file.fileName}`)
  // The folder is created for this instance only; nothing is downloaded to a
  // shared cache folder where the game would never see it.
  const folder = ensureDir(path.join(instanceRoot(instance.id), contentFolder(type)))
  const fileName = sanitizeFileName(file.fileName)
  const dest = path.join(folder, fileName)
  mainLog.info(`Installing ${entry.name} (${file.fileName}) → ${dest}`)
  notifyContentProgress({
    stage: 'content',
    current: 0,
    total: file.size || 1,
    detail: `Downloading ${entry.name}`,
    instanceId: instance.id
  })
  await downloadToFile(file.url, dest, {
    sha1: file.sha1,
    size: file.size,
    label: entry.name,
    detail: entry.versionName,
    kind: entry.type === 'mod' ? 'mod' : 'asset',
    iconUrl: entry.iconUrl,
    signal: hooks.signal,
    onProgress: (received, total) => {
      hooks.onProgress?.(received, total)
      notifyContentProgress({
        stage: 'content',
        current: received,
        total: total || 1,
        detail: `Downloading ${entry.name}`,
        instanceId: instance.id
      })
    }
  })
  if (type === 'mod') {
    const verdict = fabricJarVerdict(dest, instance)
    if (verdict) {
      // The jar is the source of truth; the provider's loader tag is not.
      fs.rmSync(dest, { force: true })
      throw new Error(`${entry.name} cannot run on this instance: ${verdict}. Pick another file.`)
    }
  }
  entry.fileName = fileName
  entry.relPath = path.relative(instanceRoot(instance.id), dest)
  entry.sha1 = file.sha1
  entry.url = file.url
  mainLog.info(
    `Installed ${file.fileName} (${fs.existsSync(dest) ? `${fs.statSync(dest).size} bytes` : 'missing on disk'})`
  )
}

/**
 * Applies freshly written files to the process that is already running. Files
 * the loader cannot accept are queued for the next start instead, and the
 * verdict is attached to the entry so the UI can say which one happened.
 */
async function applyLive(instance: Instance, entries: InstalledContent[]): Promise<void> {
  if (!entries.length) return
  const liveKeys: string[] = []
  const pendingKeys: string[] = []
  for (const entry of entries) {
    const absolute = path.join(instanceRoot(instance.id), entry.relPath)
    let result = analyzeContentFile(absolute, entry.type, instance.loader)
    if (result.state !== 'restart') {
      if (entry.type === 'mod') {
        const capabilities = await liveCapabilities(instance.id)
        if (!capabilities.includes('load_mod')) {
          result = {
            state: 'restart',
            reason: `This ${instance.loader} version cannot add mods to a running game.`,
            modId: result.modId
          }
        } else {
          result = await liveLoadMod(instance.id, absolute, result.modId ?? entry.projectId)
        }
      } else if (entry.type === 'resourcepack') {
        const reload = await reloadResourcesLive(instance.id)
        if (reload.state !== 'live') result = { state: 'restart', reason: reload.reason }
      }
    }
    // Packs, worlds and data packs never wait for a restart: the game reads
    // them when the player opens the matching screen. Only mods are marked.
    if (!requiresRestart(entry.type)) {
      entry.live = undefined
      continue
    }
    entry.live = result
    if (result.state === 'live') liveKeys.push(entry.key)
    else pendingKeys.push(entry.key)
  }
  markLiveLoaded(instance.id, liveKeys)
  markPendingRestart(instance.id, pendingKeys)
}

/**
 * Content installs can run in parallel (one per project, shared per instance),
 * so the instance task must not be finished by whichever download happens to
 * end first. A counter keeps the task running until the last install is done
 * and then emits the single explicit `done` the bar needs.
 */
const installActivity = new Map<string, number>()
const installInFlight = new Map<string, Promise<InstalledContent[]>>()
const exclusiveOperations = new Map<string, string>()

/** Number of installs currently running for an instance. */
export function activeInstalls(instanceId: string): number {
  return installActivity.get(instanceId) ?? 0
}

/** Label of the destructive operation holding this instance, if any. */
export function exclusiveOperation(instanceId: string): string | undefined {
  return exclusiveOperations.get(instanceId)
}

function beginInstall(instanceId: string, detail?: string): void {
  const count = (installActivity.get(instanceId) ?? 0) + 1
  installActivity.set(instanceId, count)
  notifyContentProgress({
    stage: 'content',
    current: 0,
    total: 1,
    detail: detail ?? 'Starting the install...',
    instanceId
  })
  if (count > 1) mainLog.info(`${count} installs running at once for instance ${instanceId}`)
}

function endInstall(instanceId: string, detail: string, failed = false): void {
  const count = Math.max(0, (installActivity.get(instanceId) ?? 1) - 1)
  if (count > 0) {
    installActivity.set(instanceId, count)
    return
  }
  installActivity.delete(instanceId)
  // The explicit end: without this the task sat at 100% with a spinner.
  notifyContentProgress({
    stage: 'content',
    current: 1,
    total: 1,
    detail,
    done: true,
    failed,
    instanceId
  })
}

/**
 * Clean mods, Update all, migration and pack updates need the folder to
 * themselves. Running installs finish first; new ones wait with a clear log.
 */
export async function beginExclusiveOperation(instanceId: string, label: string): Promise<void> {
  const deadline = Date.now() + 2 * 60 * 1000
  const waitingForInstalls = (): number => installActivity.get(instanceId) ?? 0
  let announced = false
  while (exclusiveOperations.has(instanceId) || waitingForInstalls() > 0) {
    if (Date.now() > deadline) {
      throw new Error('Downloads are still running for this instance. Try again in a moment.')
    }
    if (!announced && waitingForInstalls() > 0) {
      announced = true
      mainLog.info(
        `${label}: waiting for ${waitingForInstalls()} install(s) in instance ${instanceId}`
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  exclusiveOperations.set(instanceId, label)
  mainLog.info(`${label} now has exclusive access to instance ${instanceId}`)
}

export function endExclusiveOperation(instanceId: string): void {
  if (exclusiveOperations.delete(instanceId)) {
    mainLog.info(`Instance ${instanceId} is available for downloads again`)
  }
}

/** Installs wait while a destructive operation owns the instance. */
async function waitForExclusive(instanceId: string): Promise<void> {
  const deadline = Date.now() + 2 * 60 * 1000
  let announced = false
  while (exclusiveOperations.has(instanceId)) {
    if (Date.now() > deadline)
      throw new Error('Another mod operation is still running for this instance.')
    if (!announced) {
      announced = true
      mainLog.info(
        `Install queued for instance ${instanceId}: waiting for ${exclusiveOperations.get(instanceId)}`
      )
      notifyContentProgress({
        stage: 'content',
        current: 0,
        total: 1,
        detail: `Waiting for ${exclusiveOperations.get(instanceId)} to finish...`,
        instanceId
      })
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/**
 * Public entry point. Two installs of the same project and file share one
 * download; different projects (or versions) run at the same time.
 */
async function runInstall(
  instanceId: string,
  provider: 'curseforge' | 'modrinth',
  type: ContentType,
  projectId: string,
  fileId: string | undefined,
  waitForLock: boolean,
  options: { replace?: boolean } = {}
): Promise<InstalledContent[]> {
  const key = `${instanceId}|${provider}|${type}|${projectId}|${fileId ?? 'latest'}`
  const running = installInFlight.get(key)
  if (running) {
    mainLog.info(
      `Install of ${provider} ${projectId} is already running; sharing it instead of downloading twice`
    )
    return running
  }
  const promise = (async () => {
    if (waitForLock) await waitForExclusive(instanceId)
    beginInstall(instanceId, `Installing ${projectId}...`)
    let doneDetail = 'Install finished'
    let failed = false
    try {
      const result = await installContentNow(instanceId, provider, type, projectId, fileId, options)
      doneDetail = 'Installs finished'
      return result
    } catch (error) {
      failed = true
      doneDetail = error instanceof Error ? error.message : 'Install failed'
      throw error
    } finally {
      endInstall(instanceId, doneDetail, failed)
    }
  })()
  installInFlight.set(key, promise)
  try {
    return await promise
  } finally {
    installInFlight.delete(key)
  }
}

export function installContent(
  instanceId: string,
  provider: 'curseforge' | 'modrinth',
  type: ContentType,
  projectId: string,
  fileId?: string,
  options: { replace?: boolean } = {}
): Promise<InstalledContent[]> {
  return runInstall(instanceId, provider, type, projectId, fileId, true, options)
}

/**
 * Mod tools already own the instance while they run. Waiting for that same
 * exclusive lock deadlocked every dependency install and provider replacement
 * for two minutes, then reported "Another mod operation is still running".
 */
export function installContentDuringOperation(
  instanceId: string,
  provider: 'curseforge' | 'modrinth',
  type: ContentType,
  projectId: string,
  fileId?: string
): Promise<InstalledContent[]> {
  return runInstall(instanceId, provider, type, projectId, fileId, false)
}

async function installContentNow(
  instanceId: string,
  provider: 'curseforge' | 'modrinth',
  type: ContentType,
  projectId: string,
  fileId?: string,
  options: { replace?: boolean } = {}
): Promise<InstalledContent[]> {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  // Vanilla has no mod loader, so these files could never load.
  if (instance.loader === 'vanilla' && (type === 'mod' || type === 'shader')) {
    throw new Error(
      `Vanilla instances cannot install ${type === 'mod' ? 'mods' : 'shaders'}. Use Fabric, Forge, NeoForge or Quilt for that.`
    )
  }
  const project = await getProject(provider, projectId)
  const file = fileId
    ? await getContentFile(provider, projectId, fileId)
    : await findCompatibleFile(provider, projectId, instance.mcVersion, instance.loader)
  if (!file) {
    throw new Error(
      `No file of ${project.name} is available for Minecraft ${instance.mcVersion} on ${instance.loader}. Open the project and pick another version.`
    )
  }

  const items = [...contentFor(instanceId)]
  const previousKeys = new Set(items.map((item) => item.key))

  if (type === 'world') {
    const tempDir = path.join(cacheDir(), 'worlds', crypto.randomUUID())
    ensureDir(tempDir)
    const archive = path.join(tempDir, `${sanitizeFileName(file.fileName)}.zip`)
    await downloadToFile(file.url, archive, {
      sha1: file.sha1,
      label: project.name,
      detail: type === 'world' ? 'World' : 'Modpack',
      kind: 'asset',
      iconUrl: project.iconUrl
    })
    const zip = new AdmZip(archive)
    const saves = ensureDir(path.join(instanceRoot(instanceId), 'saves'))
    zip.extractAllTo(saves, true)
    fs.rmSync(tempDir, { recursive: true, force: true })
    return items
  }

  const key = `${provider}:${projectId}`
  const previous = items.find((entry) => entry.key === key)
  // The same project known on the other provider is the same mod: never
  // download it again unless the user asked to replace it.
  const otherProvider = provider === 'modrinth' ? 'curseforge' : 'modrinth'
  const knownOther = items.find(
    (item) => item.type === type && item.projectIds?.[otherProvider] === projectId
  )
  if (knownOther && !options.replace) {
    throw new Error(
      `ALREADY_INSTALLED:${knownOther.provider}:${knownOther.name}:${knownOther.key}`
    )
  }
  if (previous && !options.replace) {
    throw new Error(`ALREADY_INSTALLED:${previous.provider}:${previous.name}:${previous.key}`)
  }
  const entry: InstalledContent = {
    key,
    provider,
    projectId,
    slug: project.slug,
    name: project.name,
    fileName: sanitizeFileName(file.fileName),
    relPath: '',
    type,
    versionId: file.id,
    versionName: file.name,
    author: project.author,
    iconUrl: project.iconUrl,
    enabled: true,
    installedAt: Date.now(),
    url: file.url,
    projectIds: mergeProviderIds(previous?.projectIds, provider, projectId)
  }
  await downloadContentFile(instance, entry, file, type)
  // The jar is the last word: if it declares a mod id that is already in the
  // folder, the temporary copy is dropped and nothing on disk changes. Older
  // entries are read first so a jar installed before this check still counts.
  if (type === 'mod') {
    await hydrateModIdentities(instance, items)
  }
  if (type === 'mod' && !options.replace) {
    const parsed = parseJar(path.join(instanceRoot(instanceId), entry.relPath), instance.loader)
    const modId = parsed.meta.modId?.toLowerCase()
    if (modId) {
      entry.modId = modId
      const clash = items.find(
        (item) => item.key !== key && item.type === 'mod' && item.modId?.toLowerCase() === modId
      )
      if (clash) {
        fs.rmSync(path.join(instanceRoot(instanceId), entry.relPath), { force: true })
        throw new Error(`ALREADY_INSTALLED:${clash.provider}:${clash.name}:${clash.key}`)
      }
    }
  }
  // One mod, one jar: an older copy under another provider or file name goes
  // to the backup folder before the manifest is written.
  await removeOtherCopies(instance, items, entry)

  if (previous) {
    const oldPath = path.join(instanceRoot(instanceId), previous.relPath)
    if (oldPath !== path.join(instanceRoot(instanceId), entry.relPath))
      fs.rmSync(oldPath, { force: true })
    const index = items.findIndex((item) => item.key === key)
    if (index >= 0) items[index] = entry
    else items.push(entry)
  } else {
    items.push(entry)
  }
  saveContent(instanceId, items)

  await resolveDependencies(
    instance,
    file,
    provider,
    type === 'modpack' ? 'mod' : type,
    items,
    new Set([key])
  )
  saveContent(instanceId, items)
  if (type === 'mod') {
    // The other provider's id is resolved in the background: a slow or
    // sleeping CurseForge proxy must never make an install wait a minute.
    const installedJar = path.join(instanceRoot(instanceId), entry.relPath)
    const entryKey = entry.key
    void resolveProviderIds(installedJar)
      .then((ids) => {
        if (!ids.modrinth && !ids.curseforge) return
        const current = contentFor(instanceId)
        const target = current.find((item) => item.key === entryKey)
        if (!target) return
        target.projectIds = { ...(target.projectIds ?? {}), ...ids }
        saveContent(instanceId, current)
      })
      .catch((error) => mainLog.warn('Could not resolve the other provider id for the installed jar', error))
  }
  const touched = items.filter((item) => !previousKeys.has(item.key) || item.key === key)
  if (isGameRunning(instanceId) && type !== 'modpack') {
    await applyLive(instance, touched)
  } else {
    markPendingRestart(
      instanceId,
      touched.map((item) => item.key)
    )
  }
  // No `done` here: the install counter decides when the whole batch finished.
  notifyContentProgress({
    stage: 'content',
    current: 1,
    total: 1,
    detail: `${project.name} installed`,
    instanceId
  })
  return items.filter((item) => item.type === type)
}

const CONTENT_PATTERN: Partial<Record<ContentType, RegExp>> = {
  mod: /\.jar(\.disabled)?$/i,
  resourcepack: /\.zip(\.disabled)?$/i,
  shader: /\.zip(\.disabled)?$/i,
  datapack: /\.zip(\.disabled)?$/i
}

/**
 * Adds files that exist in the folder but are not tracked yet, so the Mods tab
 * always mirrors the real folder. Nothing is ever removed from disk here.
 */
function reconcileContentFolder(instance: Instance, type: ContentType): void {
  const pattern = CONTENT_PATTERN[type]
  if (!pattern) return
  const folder = contentFolder(type)
  let names: string[]
  try {
    names = fs
      .readdirSync(path.join(instanceRoot(instance.id), folder))
      .filter((name) => pattern.test(name))
  } catch {
    return
  }
  const items = [...contentFor(instance.id)]
  const known = new Set(items.map((entry) => entry.fileName))
  const added: InstalledContent[] = []
  for (const name of names) {
    if (known.has(name)) continue
    // Size and date feed the "file info" dialog without another disk read.
    let sizeBytes: number | undefined
    let modifiedAt: number | undefined
    try {
      const stat = fs.statSync(path.join(instanceRoot(instance.id), folder, name))
      sizeBytes = stat.size
      modifiedAt = stat.mtimeMs
    } catch {
      // A file removed between readdir and stat simply has no size yet.
    }
    added.push({
      key: `local:${folder}:${name}`,
      provider: 'curseforge',
      projectId: `local:${name}`,
      name: name.replace(/\.disabled$/i, '').replace(/\.(jar|zip)$/i, ''),
      fileName: name,
      relPath: path.join(folder, name),
      type,
      versionId: '',
      versionName: 'Local file',
      author: 'Local file',
      enabled: !name.endsWith('.disabled'),
      installedAt: Date.now(),
      sizeBytes,
      modifiedAt
    })
  }
  if (!added.length) return
  saveContent(instance.id, [...items, ...added])
  mainLog.info(
    `${instance.name}: ${added.length} untracked ${folder} file(s) added to the content list`
  )
}

export async function listContent(
  instanceId: string,
  type: ContentType
): Promise<InstalledContent[]> {
  const instance = getInstance(instanceId)
  if (!instance) return []
  if (type === 'world') return []
  reconcileContentFolder(instance, type)
  const items = contentFor(instanceId)
  const running = isGameRunning(instanceId)
  const pending = new Set(readPendingRestart(instanceId).keys)
  const live = new Set(readLiveLoaded(instanceId))
  return items
    .filter((entry) => entry.type === type)
    .map((entry) => ({
      ...entry,
      pendingRestart: running && requiresRestart(entry.type) && pending.has(entry.key),
      liveApplied: running && live.has(entry.key)
    }))
}

export function toggleContent(instanceId: string, key: string, enabled: boolean): void {
  const items = [...contentFor(instanceId)]
  const entry = items.find((item) => item.key === key)
  if (!entry) return
  if (!enabled && isProtectedFabricApi(instanceId, entry, entry.relPath)) {
    throw new Error(FABRIC_API_LOCKED_MESSAGE)
  }
  const currentPath = path.join(instanceRoot(instanceId), entry.relPath)
  const disabledPath = `${currentPath}.disabled`
  try {
    if (enabled && fs.existsSync(disabledPath)) {
      fs.renameSync(disabledPath, currentPath)
      entry.enabled = true
    } else if (!enabled && fs.existsSync(currentPath)) {
      fs.renameSync(currentPath, disabledPath)
      entry.enabled = false
    }
  } catch (error) {
    mainLog.warn('Could not toggle content', error)
  }
  saveContent(instanceId, items)
  markPendingRestart(instanceId, [key])
}

/* ------------------------------- content trash ------------------------------- */

/**
 * Deleted files are moved, never unlinked: every removal can be undone from the
 * toast for as long as the instance lives. The journal keeps the full content
 * row so a restored mod still knows its provider, version and icon.
 */
const TRASH_FOLDER = '.unknow-trash'

interface TrashRecord {
  id: string
  at: number
  kind: 'file' | 'world'
  storedAs: string
  relPath: string
  type: ContentType
  name: string
  item?: InstalledContent
}

function trashRoot(instanceId: string): string {
  return path.join(instanceRoot(instanceId), TRASH_FOLDER)
}

function readTrash(instanceId: string): TrashRecord[] {
  try {
    const file = path.join(trashRoot(instanceId), 'trash.json')
    if (!fs.existsSync(file)) return []
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is TrashRecord =>
        Boolean(entry) &&
        typeof (entry as TrashRecord).id === 'string' &&
        typeof (entry as TrashRecord).storedAs === 'string'
    )
  } catch (error) {
    mainLog.warn(`Could not read the trash journal of ${instanceId}`, error)
    return []
  }
}

function writeTrash(instanceId: string, records: TrashRecord[]): void {
  try {
    ensureDir(trashRoot(instanceId))
    const file = path.join(trashRoot(instanceId), 'trash.json')
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(records.slice(0, 300), null, 2), 'utf-8')
    fs.renameSync(tmp, file)
  } catch (error) {
    mainLog.warn(`Could not write the trash journal of ${instanceId}`, error)
  }
}

/** Windows keeps a jar locked for a moment after the game closes. */
const TRASH_RETRIES = 6
const TRASH_RETRY_MS = 150

/**
 * Moves a file into the instance trash. It throws when the file cannot leave
 * its folder: swallowing the error used to delete the index row of a jar that
 * was still on disk, so the mod came back on the next scan and the delete
 * looked broken.
 */
async function moveIntoTrash(instanceId: string, source: string, label: string): Promise<string> {
  const folder = path.join(trashRoot(instanceId), 'files')
  ensureDir(folder)
  const stored = path.join(folder, `${crypto.randomUUID()}-${label}`)
  let last: unknown = null
  for (let attempt = 0; attempt < TRASH_RETRIES; attempt++) {
    try {
      fs.renameSync(source, stored)
      return path.relative(instanceRoot(instanceId), stored)
    } catch (error) {
      last = error
      const code = (error as NodeJS.ErrnoException).code
      if (!code || !['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(code)) break
      await new Promise((resolve) => setTimeout(resolve, TRASH_RETRY_MS))
    }
  }
  mainLog.warn(`Could not move ${label} to the instance trash`, last)
  throw new Error(
    `“${label}” is in use and could not be moved to the trash. Close Minecraft and try again.`
  )
}

function normalizeRel(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

/**
 * The Mods tab works with file paths while the Content tab works with keys, so
 * a deletion has to resolve either of them (and a bare file name) to one row.
 * Matching only by key was why deleting from the mods table did nothing.
 */
/**
 * Fabric API is a required part of a Fabric instance. No removal path (single
 * delete, bulk delete, duplicate review or the enabled switch) may take it
 * out or disable it, whatever the caller sends.
 */
function isProtectedFabricApi(
  instanceId: string,
  entry: InstalledContent | null | undefined,
  identifier?: string
): boolean {
  const instance = getInstance(instanceId)
  if (!instance || !isFabricFamily(instance.loader)) return false
  if (entry && isFabricApiIdentity(entry)) return true
  return identifier
    ? isFabricApiIdentity({
        relPath: identifier,
        fileName: path.posix.basename(identifier.replace(/\\/g, '/'))
      })
    : false
}

function findContentEntry(
  items: InstalledContent[],
  identifier: string
): InstalledContent | undefined {
  const direct = items.find((item) => item.key === identifier)
  if (direct) return direct
  const wanted = normalizeRel(identifier)
  const bare = path.posix.basename(wanted).replace(/\.disabled$/, '')
  return (
    items.find((item) => normalizeRel(item.relPath) === wanted) ??
    items.find((item) => normalizeRel(item.fileName) === wanted) ??
    items.find((item) => normalizeRel(item.fileName).replace(/\.disabled$/, '') === bare)
  )
}

export function listTrash(instanceId: string): TrashRecord[] {
  return readTrash(instanceId).sort((a, b) => b.at - a.at)
}

export async function deleteContentEntry(
  instanceId: string,
  identifier: string
): Promise<TrashRecord | null> {
  const items = [...contentFor(instanceId)]
  const entry = findContentEntry(items, identifier)
  const looksLikePath = /[\\/]/.test(identifier)
  const relPath = entry?.relPath ?? (looksLikePath ? identifier.replace(/\\/g, '/') : null)
  if (!entry && !relPath) return null
  if (isProtectedFabricApi(instanceId, entry, identifier)) {
    throw new Error(FABRIC_API_LOCKED_MESSAGE)
  }

  const root = instanceRoot(instanceId)
  const source = path.join(root, relPath ?? '')
  const actual = fs.existsSync(source)
    ? source
    : fs.existsSync(`${source}.disabled`)
      ? `${source}.disabled`
      : null
  // The file leaves the folder first. If Windows keeps it locked the call
  // throws and the row stays where it is, so the table never loses a mod that
  // is still installed.
  const storedAs = actual ? await moveIntoTrash(instanceId, actual, path.basename(actual)) : null
  if (entry) {
    saveContent(
      instanceId,
      items.filter((item) => item.key !== entry.key)
    )
    markPendingRestart(instanceId, [entry.key])
  }
  if (!storedAs) {
    mainLog.info(`Removed ${entry?.fileName ?? relPath} from the index (already missing on disk)`)
    return null
  }
  const record: TrashRecord = {
    id: crypto.randomUUID(),
    at: Date.now(),
    kind: 'file',
    storedAs,
    relPath: entry?.relPath ?? relPath ?? '',
    type: entry?.type ?? 'mod',
    name: entry?.name ?? path.posix.basename(relPath ?? ''),
    item: entry
  }
  writeTrash(instanceId, [record, ...readTrash(instanceId)])
  mainLog.info(`${record.name} moved to the instance trash; it can be restored`)
  return record
}

export async function deleteContentEntries(
  instanceId: string,
  keys: string[]
): Promise<TrashRecord[]> {
  const removed: TrashRecord[] = []
  for (const key of keys) {
    const record = await deleteContentEntry(instanceId, key)
    if (record) removed.push(record)
  }
  return removed
}

/**
 * Delete for the Mods tab: every path reports its own outcome, so one locked
 * jar cannot hide behind a success toast for the other nine.
 */
export async function deleteModFiles(
  instanceId: string,
  relPaths: string[]
): Promise<{ trashed: TrashRecord[]; failed: { relPath: string; error: string }[] }> {
  const trashed: TrashRecord[] = []
  const failed: { relPath: string; error: string }[] = []
  const root = instanceRoot(instanceId)
  for (const relPath of relPaths) {
    try {
      const record = await deleteContentEntry(instanceId, relPath)
      if (record) {
        trashed.push(record)
        continue
      }
      // Not in the index: the operation is only done if the jar really left.
      const normalized = relPath.replace(/\\/g, '/')
      const candidates = [path.join(root, normalized), `${path.join(root, normalized)}.disabled`]
      if (candidates.some((candidate) => fs.existsSync(candidate))) {
        failed.push({ relPath, error: 'The file is still on disk.' })
      }
    } catch (error) {
      failed.push({
        relPath,
        error: error instanceof Error ? error.message : 'The file could not be removed.'
      })
    }
  }
  return { trashed, failed }
}

/** Puts trashed files and worlds back and re-registers their content rows. */
export function restoreTrash(instanceId: string, ids: string[]): number {
  if (!ids.length) return 0
  const wanted = new Set(ids)
  const records = readTrash(instanceId).filter((record) => wanted.has(record.id))
  let restored = 0
  const restoredRows: InstalledContent[] = []
  for (const record of records) {
    try {
      const stored = path.join(instanceRoot(instanceId), record.storedAs)
      const target = path.join(instanceRoot(instanceId), record.relPath)
      if (!fs.existsSync(stored)) {
        mainLog.warn(`The trashed copy of ${record.name} is no longer on disk`)
        continue
      }
      ensureDir(path.dirname(target))
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true })
      fs.renameSync(stored, target)
      if (record.kind === 'file' && record.item) {
        // Collected and saved once: one store write per restored file used to
        // reserialise the whole content index for every row.
        restoredRows.push(record.item)
      }
      restored += 1
      mainLog.info(`${record.name} restored from the instance trash`)
    } catch (error) {
      mainLog.warn(`Could not restore ${record.name} from the instance trash`, error)
    }
  }
  if (restoredRows.length) {
    const keys = new Set(restoredRows.map((row) => row.key))
    saveContent(instanceId, [
      ...contentFor(instanceId).filter((row) => !keys.has(row.key)),
      ...restoredRows
    ])
  }
  writeTrash(
    instanceId,
    readTrash(instanceId).filter((record) => !wanted.has(record.id))
  )
  return restored
}

export function trashEntry(instanceId: string, id: string): TrashRecord | null {
  return readTrash(instanceId).find((record) => record.id === id) ?? null
}

/**
 * Keeps the content index in sync when a jar is replaced by the mod tools
 * outside `installContent`: the row keeps its provider, project and new build
 * instead of degrading to a "local file" on the next reconcile.
 */
export function recordContentUpdate(
  instanceId: string,
  next: {
    relPath: string
    fileName: string
    previousRelPath?: string
    previousFileName?: string
    versionId?: string
    versionName?: string
    provider?: 'curseforge' | 'modrinth'
    projectId?: string
    /** Kept when the file was replaced while it was disabled. */
    enabled?: boolean
  }
): void {
  const items = [...contentFor(instanceId)]
  const previousPath = next.previousRelPath ?? next.relPath
  const previousName = next.previousFileName ?? next.fileName
  const index = items.findIndex(
    (item) =>
      item.relPath === previousPath ||
      item.fileName === previousName ||
      item.relPath === next.relPath
  )
  if (index < 0) return
  const entry = items[index]
  let sizeBytes: number | undefined
  let modifiedAt: number | undefined
  try {
    const stat = fs.statSync(path.join(instanceRoot(instanceId), next.relPath))
    sizeBytes = stat.size
    modifiedAt = stat.mtimeMs
  } catch {
    // The row still updates; size and date fill in on the next rescan.
  }
  items[index] = {
    ...entry,
    key: next.provider && next.projectId ? `${next.provider}:${next.projectId}` : entry.key,
    provider: next.provider ?? entry.provider,
    projectId: next.projectId ?? entry.projectId,
    fileName: next.fileName,
    relPath: next.relPath,
    versionId: next.versionId ?? entry.versionId,
    versionName: next.versionName ?? entry.versionName,
    enabled: next.enabled ?? true,
    installedAt: Date.now(),
    sizeBytes,
    modifiedAt,
    updateFileId: undefined,
    updateVersion: undefined
  }
  saveContent(instanceId, items)
}

/**
 * Puts the Content rows an operation touched back where they were. Undo
 * restored the files on disk but never the index: a reverted update kept the
 * new version and project, and a reverted removal had lost its row entirely.
 */
export function restoreContentRows(instanceId: string, rows: InstalledContent[]): void {
  if (!rows.length) return
  const items = [...contentFor(instanceId)]
  for (const row of rows) {
    const index = items.findIndex((item) => item.key === row.key)
    if (index >= 0) items[index] = { ...items[index], ...row }
    else items.push({ ...row })
  }
  saveContent(instanceId, items)
  mainLog.info(`Restored ${rows.length} content row(s) for ${instanceId}`)
}

/* ------------------------------- modpacks ------------------------------- */

interface CfManifest {
  minecraft: { version: string; modLoaders: { id: string; primary: boolean }[] }
  files: { projectID: number; fileID: number; required: boolean }[]
  overrides?: string
  name?: string
  version?: string
  author?: string
  manifestType?: string
  manifestVersion?: number
}

interface MrIndex {
  formatVersion: number
  game: string
  versionId?: string
  name: string
  summary?: string
  files: { path: string; hashes: { sha1?: string }; downloads: string[]; fileSize: number }[]
  dependencies: Record<string, string>
}

/** Reads a pack metadata file and turns corrupt archives into clear errors. */
function parsePackJson<T>(file: string, label: string): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T
  } catch {
    throw new Error(`This modpack is corrupt: ${label} is not valid JSON.`)
  }
}

function parseLoaderId(raw: string): { loader: Loader; version: string } {
  const value = raw.toLowerCase()
  const dash = value.indexOf('-')
  const name = dash > 0 ? value.slice(0, dash) : value
  const version = dash > 0 ? raw.slice(dash + 1) : ''
  if (name === 'neoforge') return { loader: 'neoforge', version }
  if (name === 'quilt') return { loader: 'quilt', version }
  if (name === 'fabric') return { loader: 'fabric', version }
  if (name === 'forge') return { loader: 'forge', version }
  return { loader: 'vanilla', version: '' }
}

export async function installModpackFromSource(
  provider: 'curseforge' | 'modrinth',
  sourceDir: string,
  meta: { name: string; summary?: string; icon?: string; group?: string; author?: string },
  onIssue?: (message: string) => void,
  report?: ImportReporter
): Promise<Instance> {
  if (fs.existsSync(path.join(sourceDir, 'modrinth.index.json'))) {
    const index = parsePackJson<MrIndex>(
      path.join(sourceDir, 'modrinth.index.json'),
      'modrinth.index.json'
    )
    const loaderToken =
      index.dependencies['fabric-loader'] !== undefined
        ? { loader: 'fabric' as Loader, version: index.dependencies['fabric-loader'] }
        : index.dependencies['quilt-loader'] !== undefined
          ? { loader: 'quilt' as Loader, version: index.dependencies['quilt-loader'] }
          : index.dependencies['neoforge'] !== undefined
            ? { loader: 'neoforge' as Loader, version: index.dependencies['neoforge'] }
            : index.dependencies['forge'] !== undefined
              ? { loader: 'forge' as Loader, version: index.dependencies['forge'] }
              : { loader: 'vanilla' as Loader, version: '' }
    const mcVersion = index.dependencies.minecraft
    if (!mcVersion) throw new Error('This .mrpack does not name a Minecraft version.')
    const files = Array.isArray(index.files) ? index.files : []
    const packTitle = index.name || meta.name || 'Imported modpack'
    report?.({ title: packTitle, stage: 'creating', step: 2, steps: IMPORT_STEPS, detail: 'Creating the instance' })
    const instance = await createInstance(
      {
        // The pack's own name wins: the zip file name is only a fallback.
        name: packTitle,
        description: meta.summary ?? index.summary ?? '',
        author: meta.author,
        icon: meta.icon,
        mcVersion,
        loader: loaderToken.loader,
        loaderVersion: loaderToken.version || undefined,
        group: meta.group,
        skipStarterMods: true,
        // Only an import runs inside a session; installing from Browse keeps
        // the normal folder creation.
        staging: Boolean(report)
      },
      {
        onLoader: (detail) =>
          report?.({ title: packTitle, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail })
      }
    )
    if (loaderToken.loader === 'vanilla') {
      report?.({ title: packTitle, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail: 'No loader needed' })
    }
    let done = 0
    let failed = 0
    const meter = createTransferMeter()
    report?.({
      title: packTitle,
      stage: 'downloading',
      step: 4,
      steps: IMPORT_STEPS,
      detail: `Downloading 0 of ${files.length} files`,
      current: 0,
      total: files.length
    })
    notifyContentProgress({
      stage: 'modpack',
      current: 0,
      total: Math.max(1, files.length),
      detail: `Reading pack... Found ${files.length} files.`,
      instanceId: instance.id
    })
    await pool(
      files,
      6,
      async (file) => {
      const url = file.downloads?.[0]
      if (!url) {
        failed += 1
        return
      }
      const fileKey = file.path
      try {
        assertImportActive()
        const target = safeJoin(instanceRoot(instance.id), file.path)
        await downloadToFile(url, target, {
          sha1: file.hashes?.sha1,
          size: file.fileSize,
          label: path.posix.basename(file.path),
          detail: 'Modpack file',
          kind: 'mod',
          signal: activeImport?.controller.signal,
          onProgress: (received) => {
            meter.add(fileKey, received)
            report?.({
              title: packTitle,
              stage: 'downloading',
              step: 4,
              steps: IMPORT_STEPS,
              detail: `Downloading ${done} of ${files.length} · ${path.posix.basename(file.path)}`,
              current: done,
              total: files.length,
              speed: meter.speed()
            })
          }
        })
      } catch (error) {
        if (importCancelled()) throw new ImportAborted()
        failed += 1
        mainLog.warn(`Modpack file ${file.path} failed`, error)
      } finally {
        done += 1
        notifyContentProgress({
          stage: 'modpack',
          current: done,
          total: Math.max(1, files.length),
          detail: `Downloading ${done}/${files.length} files...`,
          instanceId: instance.id
        })
        report?.({
          title: packTitle,
          stage: 'downloading',
          step: 4,
          steps: IMPORT_STEPS,
          detail: `Downloading ${done} of ${files.length} files`,
          current: done,
          total: files.length,
          speed: meter.speed()
        })
      }
      },
      activeImport?.controller.signal
    )
    if (failed && failed === files.length) {
      throw new Error(
        'Every file in this .mrpack failed to download. Check your connection and try again.'
      )
    }
    if (failed) onIssue?.(`${failed} of ${files.length} pack files could not be downloaded.`)
    for (const folder of ['overrides', 'client-overrides']) {
      const overrideDir = path.join(sourceDir, folder)
      if (fs.existsSync(overrideDir))
        fs.cpSync(overrideDir, instanceRoot(instance.id), { recursive: true, force: true })
    }
    report?.({ title: packTitle, stage: 'verifying', step: 5, steps: IMPORT_STEPS, detail: `SHA-1 verified · indexing ${files.length} files` })
    // An .mrpack lists its files but not their projects. Without this the
    // table was filled from the folder scan and every author said "Local file".
    for (const type of ['mod', 'resourcepack', 'shader', 'datapack'] as const) {
      reconcileContentFolder(instance, type)
    }
    finalizeContentProgress(instance.id, 'Finalizing the modpack')
    const indexed = contentFor(instance.id)
    await enrichIdentities(instance, indexed, onIssue)
    saveContent(instance.id, indexed)
    persist({
      ...instance,
      modpack: {
        provider: 'modrinth',
        projectId: '',
        versionId: index.versionId ?? '',
        name: index.name,
        packVersion: index.versionId,
        importedAt: Date.now()
      }
    })
    finishContentProgress(instance.id, `${instance.name} installed`)
    return requireInstance(instance.id)
  }

  if (fs.existsSync(path.join(sourceDir, 'manifest.json'))) {
    const manifest = parsePackJson<CfManifest>(
      path.join(sourceDir, 'manifest.json'),
      'manifest.json'
    )
    if (manifest.manifestType && manifest.manifestType !== 'minecraftModpack') {
      throw new Error('This zip is a CurseForge addon, not a modpack.')
    }
    if (!manifest.minecraft?.version)
      throw new Error('This CurseForge pack does not name a Minecraft version.')
    const modLoaders = manifest.minecraft.modLoaders ?? []
    const primary = modLoaders.find((entry) => entry.primary) ?? modLoaders[0]
    const parsed = primary
      ? parseLoaderId(primary.id)
      : { loader: 'vanilla' as Loader, version: '' }
    const packTitle = manifest.name || meta.name || 'Imported modpack'
    report?.({ title: packTitle, stage: 'creating', step: 2, steps: IMPORT_STEPS, detail: 'Creating the instance' })
    const instance = await createInstance(
      {
        // The manifest names the pack; the zip file name is only a fallback.
        name: packTitle,
        description: meta.summary ?? '',
        author: meta.author ?? manifest.author,
        icon: meta.icon,
        mcVersion: manifest.minecraft.version,
        loader: parsed.loader,
        loaderVersion: parsed.version || undefined,
        group: meta.group,
        skipStarterMods: true,
        staging: Boolean(report)
      },
      {
        onLoader: (detail) =>
          report?.({ title: packTitle, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail })
      }
    )
    if (parsed.loader === 'vanilla') {
      report?.({ title: packTitle, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail: 'No loader needed' })
    }
    const overridesFolder = manifest.overrides ?? 'overrides'
    const overrideDir = path.join(sourceDir, overridesFolder)
    if (fs.existsSync(overrideDir))
      fs.cpSync(overrideDir, instanceRoot(instance.id), { recursive: true, force: true })
    const items: InstalledContent[] = []
    const entries = Array.isArray(manifest.files) ? manifest.files : []
    let done = 0
    let failed = 0
    const meter = createTransferMeter()
    report?.({
      title: packTitle,
      stage: 'downloading',
      step: 4,
      steps: IMPORT_STEPS,
      detail: `Downloading 0 of ${entries.length} files`,
      current: 0,
      total: entries.length
    })
    notifyContentProgress({
      stage: 'modpack',
      current: 0,
      total: Math.max(1, entries.length),
      detail: `Reading pack... Found ${entries.length} files.`,
      instanceId: instance.id
    })
    await pool(
      entries,
      6,
      async (entry) => {
      const fileKey = `curseforge:${entry.fileID}`
      try {
        assertImportActive()
        const file = await getContentFile(
          'curseforge',
          String(entry.projectID),
          String(entry.fileID)
        )
        const content: InstalledContent = {
          key: `curseforge:${entry.projectID}`,
          provider: 'curseforge',
          projectId: String(entry.projectID),
          // CurseForge answers with a display name that is often just the
          // build number; the real one is resolved after the download.
          name: fileNameLabel(file.fileName),
          fileName: sanitizeFileName(file.fileName),
          relPath: '',
          type: 'mod',
          versionId: file.id,
          versionName: file.name,
          author: '',
          enabled: true,
          installedAt: Date.now(),
          url: file.url
        }
        const dest = ensureDir(path.join(instanceRoot(instance.id), 'mods'))
        const target = path.join(dest, sanitizeFileName(file.fileName))
        await downloadToFile(file.url, target, {
          sha1: file.sha1,
          size: file.size,
          label: file.name,
          detail: 'CurseForge modpack',
          kind: 'mod',
          signal: activeImport?.controller.signal,
          onProgress: (received) => {
            meter.add(fileKey, received)
            report?.({
              title: packTitle,
              stage: 'downloading',
              step: 4,
              steps: IMPORT_STEPS,
              detail: `Downloading ${done} of ${entries.length} · ${file.name}`,
              current: done,
              total: entries.length,
              speed: meter.speed()
            })
          }
        })
        content.relPath = path.relative(instanceRoot(instance.id), target)
        items.push(content)
      } catch (error) {
        if (importCancelled()) throw new ImportAborted()
        failed += 1
        mainLog.warn(`Modpack file ${entry.fileID} failed`, error)
      } finally {
        done += 1
        notifyContentProgress({
          stage: 'modpack',
          current: done,
          total: Math.max(1, entries.length),
          detail: `Downloading ${done}/${entries.length} files...`,
          instanceId: instance.id
        })
        report?.({
          title: packTitle,
          stage: 'downloading',
          step: 4,
          steps: IMPORT_STEPS,
          detail: `Downloading ${done} of ${entries.length} files`,
          current: done,
          total: entries.length,
          speed: meter.speed()
        })
      }
      },
      activeImport?.controller.signal
    )
    if (failed && failed === entries.length) {
      throw new Error(
        'Every file in this modpack failed to download. Check your connection and try again.'
      )
    }
    if (failed) onIssue?.(`${failed} of ${entries.length} pack files could not be downloaded.`)
    report?.({ title: packTitle, stage: 'verifying', step: 5, steps: IMPORT_STEPS, detail: `SHA-1 verified · indexing ${items.length} files` })
    finalizeContentProgress(instance.id, 'Finalizing the modpack')
    await enrichIdentities(instance, items, onIssue)
    saveContent(instance.id, items)
    persist({
      ...instance,
      modpack: {
        provider: 'curseforge',
        projectId: '',
        versionId: '',
        name: manifest.name,
        packVersion: manifest.version,
        importedAt: Date.now()
      }
    })
    finishContentProgress(instance.id, `${instance.name} installed`)
    return requireInstance(instance.id)
  }

  if (fs.existsSync(path.join(sourceDir, 'instance.json'))) {
    const source = JSON.parse(
      fs.readFileSync(path.join(sourceDir, 'instance.json'), 'utf-8')
    ) as Instance
    const id = crypto.randomUUID()
    const sourceName = `${source.name ?? meta.name}${source.name ? '' : ' (Imported)'}`
    report?.({ title: sourceName, stage: 'creating', step: 2, steps: IMPORT_STEPS, detail: 'Copying the instance files' })
    // Same staging rules as a downloaded pack: copy under `.staging/<id>` and
    // let a successful import rename it, a failed one delete it.
    const folder = uniqueFolder(sourceName)
    const workFolder = report ? path.join('.staging', id) : folder
    const target = ensureDir(instanceDir(workFolder))
    fs.cpSync(sourceDir, target, { recursive: true, force: true })
    const instance: Instance = {
      ...source,
      id,
      folder: workFolder,
      name: sourceName,
      status: 'idle',
      playtimeMs: source.playtimeMs ?? 0,
      created: Date.now()
    }
    persist(instance)
    saveContent(id, [])
    if (report) activeImport?.staged.push({ id, folder })
    report?.({ title: sourceName, stage: 'verifying', step: 5, steps: IMPORT_STEPS, detail: 'Instance files copied' })
    return instance
  }

  if (fs.existsSync(path.join(sourceDir, 'mmc-pack.json'))) {
    const pack = JSON.parse(fs.readFileSync(path.join(sourceDir, 'mmc-pack.json'), 'utf-8')) as {
      components: { uid: string; version: string }[]
    }
    const find = (uid: string): string | undefined =>
      pack.components.find((entry) => entry.uid === uid)?.version
    const mcVersion = find('net.minecraft') ?? '1.20.1'
    const loader: Loader = find('net.neoforged')
      ? 'neoforge'
      : find('net.fabricmc.fabric-loader')
        ? 'fabric'
        : find('org.quiltmc.quilt-loader')
          ? 'quilt'
          : find('net.minecraftforge')
            ? 'forge'
            : 'vanilla'
    const loaderVersion =
      find('net.neoforged') ??
      find('net.fabricmc.fabric-loader') ??
      find('org.quiltmc.quilt-loader') ??
      find('net.minecraftforge')
    const title = meta.name || path.basename(sourceDir)
    report?.({ title, stage: 'creating', step: 2, steps: IMPORT_STEPS, detail: 'Creating the instance' })
    const instance = await createInstance(
      {
        name: title,
        mcVersion,
        loader,
        loaderVersion: loaderVersion || undefined,
        group: meta.group,
        staging: Boolean(report)
      },
      {
        onLoader: (detail) =>
          report?.({ title, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail })
      }
    )
    for (const folder of ['minecraft', '.minecraft']) {
      const root = path.join(sourceDir, folder)
      if (fs.existsSync(root))
        fs.cpSync(root, instanceRoot(instance.id), { recursive: true, force: true })
    }
    return instance
  }

  throw new Error(
    'Unsupported modpack format. Use a CurseForge zip, an .mrpack or a Prism/MultiMC instance.'
  )
}

export async function installModpackFromProvider(
  provider: 'curseforge' | 'modrinth',
  projectId: string,
  fileId?: string
): Promise<Instance> {
  const project = await getProject(provider, projectId)
  const file = fileId ? await getContentFile(provider, projectId, fileId) : project.files[0]
  if (!file) throw new Error('This modpack has no downloadable files.')
  const tempDir = path.join(cacheDir(), 'modpacks', crypto.randomUUID())
  ensureDir(tempDir)
  const archive = path.join(
    tempDir,
    file.fileName.endsWith('.zip') || file.fileName.endsWith('.mrpack')
      ? file.fileName
      : `${file.fileName}.zip`
  )
  notifyContentProgress({
    stage: 'modpack',
    current: 0,
    total: file.size,
    detail: `Downloading ${project.name}`
  })
  await downloadToFile(file.url, archive, {
    sha1: file.sha1,
    size: file.size,
    label: project.name,
    onProgress: (received, total) =>
      notifyContentProgress({
        stage: 'modpack',
        current: received,
        total: total || 1,
        detail: `Downloading ${project.name}`
      })
  })
  const extractDir = path.join(tempDir, 'extracted')
  ensureDir(extractDir)
  extractArchive(archive, extractDir)
  const instance = await installModpackFromSource(provider, extractDir, {
    name: project.name,
    summary: project.summary,
    author: project.author,
    icon: project.iconUrl
  })
  // The provider logo lives in the image cache, which can be cleared. Copy it
  // into the instance so the card keeps its logo after a cache clean-up, a
  // move or an export to another computer.
  let icon = project.iconUrl
  try {
    const cached = await cachedImageFile(project.iconUrl)
    if (cached) {
      const target = path.join(instanceRoot(instance.id), `icon${path.extname(cached) || '.png'}`)
      fs.copyFileSync(cached, target)
      icon = target
    }
  } catch (error) {
    mainLog.warn('Could not keep a local copy of the modpack logo', error)
  }
  persist({
    ...instance,
    icon,
    modpack: { provider, projectId, versionId: file.id, name: project.name }
  })
  fs.rmSync(tempDir, { recursive: true, force: true })
  return instance
}

/**
 * Writes the square the user cut as `logo.png` inside the instance, so the
 * card and the header show exactly that part and the file travels with an
 * export. A null data URL removes the logo and the card shows the box icon.
 */
export async function setInstanceLogo(id: string, dataUrl: string | null): Promise<Instance> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const root = instanceRoot(id)
  const target = path.join(root, 'logo.png')
  if (!dataUrl) {
    try {
      fs.rmSync(target, { force: true })
    } catch (error) {
      mainLog.warn('Could not remove the instance logo file', error)
    }
    return updateInstance(id, { icon: undefined })
  }
  const image = nativeImage.createFromDataURL(dataUrl)
  const size = image.getSize()
  if (!size.width || !size.height) throw new Error('That image could not be read.')
  ensureDir(root)
  // nativeImage keeps the alpha channel, so a cut-out logo stays cut out.
  fs.writeFileSync(target, image.toPNG())
  return updateInstance(id, { icon: target })
}

export async function exportModpack(id: string, format: 'mrpack' | 'curseforge'): Promise<string> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const items = contentFor(id)
  const zip = new AdmZip()
  const safeName = sanitizeFileName(instance.name)
  const target = path.join(
    app.getPath('downloads'),
    `${safeName}-${format === 'mrpack' ? 'mrpack' : 'curseforge'}.zip`
  )

  if (format === 'mrpack') {
    const files: MrIndex['files'] = []
    for (const entry of items) {
      if (!entry.url || !entry.sha1) continue
      const absolute = path.join(instanceRoot(id), entry.relPath)
      if (!fs.existsSync(absolute)) continue
      files.push({
        path: entry.relPath.replace(/\\/g, '/'),
        hashes: { sha1: entry.sha1 },
        downloads: [entry.url],
        fileSize: fs.statSync(absolute).size
      })
    }
    const index: MrIndex = {
      formatVersion: 1,
      game: 'minecraft',
      versionId: '1.0.0',
      name: instance.name,
      summary: instance.description,
      files,
      dependencies: {
        minecraft: instance.mcVersion,
        ...(instance.loader === 'fabric' && instance.loaderVersion
          ? { 'fabric-loader': instance.loaderVersion }
          : instance.loader === 'quilt' && instance.loaderVersion
            ? { 'quilt-loader': instance.loaderVersion }
            : instance.loader === 'forge' && instance.loaderVersion
              ? { forge: instance.loaderVersion }
              : instance.loader === 'neoforge' && instance.loaderVersion
                ? { neoforge: instance.loaderVersion }
                : {})
      }
    }
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2)))
    zip.addFile('overrides/instance.json', Buffer.from(JSON.stringify(instance, null, 2)))
    zip.writeZip(target)
    return target
  }

  const cfFiles = items.filter(
    (entry) => entry.provider === 'curseforge' && !entry.projectId.startsWith('local:')
  )
  const manifest = {
    minecraft: {
      version: instance.mcVersion,
      modLoaders:
        instance.loader === 'vanilla'
          ? []
          : [{ id: `${instance.loader}-${instance.loaderVersion}`, primary: true }]
    },
    manifestType: 'minecraftModpack',
    manifestVersion: 1,
    name: instance.name,
    version: '1.0.0',
    author: 'Unknow Launcher',
    files: cfFiles.map((entry) => ({
      projectID: Number(entry.projectId),
      fileID: Number(entry.versionId),
      required: true
    })),
    overrides: 'overrides'
  }
  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2)))
  for (const folder of ['config', 'resourcepacks', 'shaderpacks', 'datapacks']) {
    const source = path.join(instanceRoot(id), folder)
    if (fs.existsSync(source)) zip.addLocalFolder(source, `overrides/${folder}`)
  }
  const iconPath = path.join(instanceRoot(id), 'icon.png')
  if (fs.existsSync(iconPath)) zip.addLocalFile(iconPath, 'overrides')
  zip.writeZip(target)
  return target
}

export async function importFromPath(sourcePath: string): Promise<ImportResult> {
  const stat = fs.statSync(sourcePath)
  if (stat.isDirectory()) {
    const instance = await installModpackFromSource('curseforge', sourcePath, {
      name: path.basename(sourcePath)
    })
    return { instances: [instance], message: `Imported ${instance.name}` }
  }
  if (!/\.(zip|mrpack)$/i.test(sourcePath))
    throw new Error('Select a .zip or .mrpack file, or an instance folder.')
  const tempDir = path.join(cacheDir(), 'imports', crypto.randomUUID())
  ensureDir(tempDir)
  try {
    try {
      extractArchive(sourcePath, tempDir)
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error(
            'This archive could not be opened. It may be corrupt or not a .zip/.mrpack file.'
          )
    }
    const markers = ['modrinth.index.json', 'manifest.json', 'instance.json', 'mmc-pack.json']
    if (!markers.some((name) => fs.existsSync(path.join(tempDir, name)))) {
      throw new Error(
        'This archive is not a Minecraft modpack. Use a .mrpack, a CurseForge zip or a Prism instance.'
      )
    }
    const issues: string[] = []
    const instance = await installModpackFromSource(
      'curseforge',
      tempDir,
      { name: path.basename(sourcePath).replace(/\.(zip|mrpack)$/i, '') },
      (message) => issues.push(message)
    )
    const message = issues.length
      ? `Imported ${instance.name} with warnings: ${issues.join(' ')}`
      : `Imported ${instance.name}`
    return { instances: [instance], message }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

/* --------------------------- import and export --------------------------- */

const CONFIG_EXTENSIONS = new Set([
  '.json',
  '.json5',
  '.toml',
  '.cfg',
  '.conf',
  '.txt',
  '.properties',
  '.yaml',
  '.yml',
  '.snbt',
  '.mcmeta',
  '.lang',
  '.js',
  '.zs'
])

/** Text files under config/, so a code carries the settings that matter. */
function configFiles(root: string, folder = 'config', depth = 0): string[] {
  const dir = path.join(root, folder)
  if (depth > 4 || !fs.existsSync(dir)) return []
  const out: string[] = []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const rel = path.join(folder, entry.name)
    if (entry.isDirectory()) {
      out.push(...configFiles(root, rel, depth + 1))
      continue
    }
    if (CONFIG_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) out.push(rel)
  }
  return out
}

/** Config text a code carries; options.txt and servers.dat are optional. */
function readEmbeddedFiles(
  root: string,
  options: { configs: boolean; options: boolean }
): InstanceCodeFile[] {
  const files: InstanceCodeFile[] = []
  let bytes = 0
  const add = (rel: string): void => {
    if (files.length >= MAX_CODE_FILES) return
    try {
      const absolute = path.join(root, rel)
      if (fs.statSync(absolute).size > MAX_CODE_FILE_BYTES) return
      const text = fs.readFileSync(absolute, 'utf-8')
      const size = utf8Length(text)
      if (size > MAX_CODE_FILE_BYTES || bytes + size > MAX_CODE_FILES_BYTES) return
      const safe = safeCodePath(rel)
      if (!safe) return
      bytes += size
      files.push({ path: safe, text })
    } catch {
      // A locked or removed file is simply left out of the code.
    }
  }
  if (options.options) {
    add('options.txt')
    add('servers.dat')
  }
  if (options.configs) for (const rel of configFiles(root)) add(rel)
  return files
}

/** Every section the export dialog lists, in the order it shows them. */
const EXPORT_SECTIONS: {
  type: 'mod' | 'resourcepack' | 'shader' | 'datapack'
  part: ExportPlanSection['part']
  title: string
  folder: string
}[] = [
  { type: 'mod', part: 'mods', title: 'Mods', folder: 'mods' },
  { type: 'resourcepack', part: 'resourcepacks', title: 'Resource packs', folder: 'resourcepacks' },
  { type: 'shader', part: 'shaders', title: 'Shaders', folder: 'shaderpacks' },
  { type: 'datapack', part: 'datapacks', title: 'Data packs', folder: 'datapacks' }
]

/** Null means "everything"; an empty set means "nothing was ticked". */
function sectionKeys(
  selection: ExportSelection | undefined,
  part: ExportPlanSection['part']
): Set<string> | null {
  if (!selection) return null
  const list = selection[part]
  return Array.isArray(list) ? new Set(list) : new Set()
}

function includeExtra(
  selection: ExportSelection | undefined,
  flag: 'configs' | 'options'
): boolean {
  if (!selection) return true
  return selection[flag] === true
}

/** Only content with a provider and a file id can be downloaded again. */
function onlineSource(entry: InstalledContent): boolean {
  return (
    (entry.provider === 'modrinth' || entry.provider === 'curseforge') &&
    !entry.projectId.startsWith('local:') &&
    Boolean(entry.versionId)
  )
}

function fileSize(absolute: string, fallback?: number): number | undefined {
  try {
    const stat = fs.statSync(absolute)
    // A folder or a special file never travels as content.
    return stat.isFile() ? stat.size : fallback
  } catch {
    return fallback
  }
}

/** Size of an installed row, or undefined when its file is gone. */
function contentSize(root: string, entry: InstalledContent): number | undefined {
  if (!entry.relPath) return undefined
  return fileSize(path.join(root, entry.relPath))
}

/** Lists what an export can carry before anything is written. */
export function exportPlan(id: string): ExportPlan {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const root = instanceRoot(id)
  const sections: ExportPlanSection[] = EXPORT_SECTIONS.map((section) => {
    const items: ExportPlanItem[] = []
    for (const entry of contentFor(id)) {
      if (entry.type !== section.type) continue
      const size = contentSize(root, entry)
      // A row whose file is gone cannot travel and is left out.
      if (size === undefined) continue
      items.push({
        key: entry.key,
        name: entry.name,
        version: entry.versionName || undefined,
        provider: onlineSource(entry) ? entry.provider : undefined,
        iconUrl: entry.iconUrl,
        sizeBytes: size,
        shareable: onlineSource(entry)
      })
    }
    items.sort((a, b) => a.name.localeCompare(b.name))
    return {
      part: section.part,
      title: section.title,
      items,
      bytes: items.reduce((total, item) => total + (item.sizeBytes ?? 0), 0)
    }
  })
  const worlds: ExportPlanItem[] = listWorlds(id).map((world) => ({
    key: world.folder,
    name: world.name,
    sizeBytes: world.size,
    iconUrl: world.iconUrl,
    shareable: false
  }))
  sections.push({
    part: 'worlds',
    title: 'Worlds',
    items: worlds,
    bytes: worlds.reduce((total, item) => total + (item.sizeBytes ?? 0), 0)
  })
  const options =
    fs.existsSync(path.join(root, 'options.txt')) || fs.existsSync(path.join(root, 'servers.dat'))
  return {
    name: instance.name,
    mcVersion: instance.mcVersion ?? '',
    loader: instance.loader ?? 'vanilla',
    loaderVersion: instance.loaderVersion,
    packVersion: '1.0.0',
    ramMb: instance.settings.maxRamMb,
    sections,
    configs: exportableConfigCount(root),
    options
  }
}

/**
 * Config files a code can actually carry: same per-file and total limits as
 * readEmbeddedFiles, so the plan never promises more files than travel.
 */
function exportableConfigCount(root: string): number {
  let count = 0
  let bytes = 0
  for (const rel of configFiles(root)) {
    if (count >= MAX_CODE_FILES) break
    try {
      const size = fs.statSync(path.join(root, rel)).size
      if (size > MAX_CODE_FILE_BYTES || bytes + size > MAX_CODE_FILES_BYTES) continue
      bytes += size
      count += 1
    } catch {
      // A file removed since the listing simply does not count.
    }
  }
  return count
}

/** Builds the portable document both a long code and an exported .zip carry. */
export function buildInstanceCode(
  instance: Instance,
  options: {
    includeConfigs?: boolean
    includeOptions?: boolean
    selection?: ExportSelection
    pack?: ExportPackInfo
    expiresAt?: number
    /** Called once per file so a caller can show a real percentage. */
    onStep?: (current: number, total: number, detail: string) => void
  } = {}
): InstanceCode {
  const root = instanceRoot(instance.id)
  const selection = options.selection
  const mods: InstanceCodeMod[] = []
  const content = contentFor(instance.id)
  // One pass collects what the code can carry, so the progress bar has a total
  // before the first file is read.
  const readable = EXPORT_SECTIONS.map((section) => {
    const allowed = sectionKeys(selection, section.part)
    const entries = content.filter((entry) => {
      if (entry.type !== section.type) return false
      if (allowed && !allowed.has(entry.key)) return false
      // Local files have no provider to download them from again.
      return Boolean(onlineSource(entry))
    })
    return { section, entries }
  })
  const total = readable.reduce((count, group) => count + group.entries.length, 0) + 2
  let step = 0
  const report = (detail: string): void => {
    step += 1
    options.onStep?.(step, total, detail)
  }
  for (const { section, entries } of readable) {
    for (const entry of entries) {
      mods.push({
        provider: entry.provider as 'modrinth' | 'curseforge',
        projectId: entry.projectId,
        fileId: entry.versionId,
        sha1: entry.sha1,
        size: fileSize(path.join(root, entry.relPath), entry.sizeBytes),
        fileName: entry.fileName,
        name: entry.name,
        type: section.type === 'mod' ? undefined : section.type
      })
      report(entry.name)
    }
  }
  // Callers from 0.9.x only knew the two checkboxes, which covered both.
  const includeConfigs = selection
    ? includeExtra(selection, 'configs')
    : options.includeConfigs !== false
  const includeOptions = selection
    ? includeExtra(selection, 'options')
    : options.includeOptions !== false && options.includeConfigs !== false
  const name = options.pack?.name?.trim()
  const version = options.pack?.version?.trim()
  const ramMb = options.pack?.ramMb
  const files = readEmbeddedFiles(root, { configs: includeConfigs, options: includeOptions })
  report('Packing the config files')
  const code: InstanceCode = {
    schemaVersion: INSTANCE_CODE_SCHEMA,
    kind: INSTANCE_CODE_KIND,
    name: name || instance.name,
    description: instance.description || undefined,
    mcVersion: instance.mcVersion ?? '',
    loader: instance.loader ?? 'vanilla',
    loaderVersion: instance.loaderVersion,
    group: instance.group,
    mods,
    files,
    pack:
      version || ramMb || instance.author
        ? {
            name: name || undefined,
            author: instance.author || undefined,
            version: version || undefined,
            ramMb
          }
        : undefined,
    expiresAt: options.expiresAt,
    builtAt: Date.now(),
    launcher: `Unknow Launcher ${app.getVersion()}`
  }
  report('Done')
  return code
}

async function prepareCode(text: string): Promise<{ code: InstanceCode; shortCode?: string }> {
  const trimmed = text.trim()
  if (!trimmed) throw new Error('Paste an instance code first.')
  // A long code carries the whole instance. Anything else may be a share code,
  // nine letters or numbers that needs no account on either side.
  if (!trimmed.toUpperCase().startsWith(LONG_CODE_PREFIX)) {
    const target = decodeShortCode(trimmed)
    if (target) {
      // Only codes from 0.9.0–0.9.4 point at a gist; new ones are anonymous and
      // need no account at all. A legacy code asks for a token on its own path.
      const code =
        target.host === 'github'
          ? await readGist(target.id)
          : await readShareCode({ id: target.id, token: target.token })
      return { code, shortCode: formatShortCode(trimmed) }
    }
    if (normalizeShortCode(trimmed).length <= 40) {
      throw new Error('This is not a share code. A share code is nine letters or numbers.')
    }
  }
  return { code: decodeInstanceCode(trimmed) }
}

function expiryMessage(code: InstanceCode): string | null {
  if (!codeExpired(code)) return null
  const when = new Date(code.expiresAt ?? 0).toLocaleDateString()
  return `This code expired on ${when}. Ask for a new one.`
}

function previewFromCode(
  code: InstanceCode,
  source: ImportPreview['source'],
  extra: { shortCode?: string; warnings?: string[] } = {}
): ImportPreview {
  const summary = summarizeInstanceCode(code)
  return {
    source,
    kind: 'unknow',
    name: summary.name,
    mcVersion: summary.mcVersion,
    loader: summary.loader,
    loaderVersion: summary.loaderVersion,
    description: summary.description,
    mods: summary.mods,
    localMods: 0,
    configs: summary.configs,
    warnings: [...(extra.warnings ?? [])],
    author: code.pack?.author,
    shortCode: extra.shortCode
  }
}

export async function previewImportCode(text: string): Promise<ImportPreview> {
  const { code, shortCode } = await prepareCode(text)
  // Read the date before the preview, so an expired code is refused early.
  const expired = expiryMessage(code)
  if (expired) throw new Error(expired)
  return previewFromCode(code, 'code', { shortCode })
}

/**
 * Creates the instance and fills it: embedded config files are written first,
 * then every mod is downloaded from its provider and verified by SHA-1. A mod
 * that cannot be downloaded is reported instead of silently disappearing.
 */
async function applyInstanceCode(
  code: InstanceCode,
  overridesDir?: string,
  report?: ImportReporter
): Promise<{ instance: Instance; failed: string[] }> {
  const validation = validateInstanceCode(code)
  if (!validation.ok) throw new Error(validation.errors.join(' '))
  const clean = validation.code
  const expired = expiryMessage(clean)
  if (expired) throw new Error(expired)
  // The group in the code is a hint, not a command: importing used to create
  // a brand-new group in the sidebar for every pack someone opened.
  const groupName = clean.group?.trim()
  const knownGroup = groupName
    ? listGroups().find((group) => group.name.toLowerCase() === groupName.toLowerCase())
    : undefined
  const instance = await createInstance(
    {
      name: clean.name,
      description: clean.description,
      author: clean.pack?.author,
      mcVersion: clean.mcVersion,
      loader: clean.loader,
      loaderVersion: clean.loaderVersion,
      group: knownGroup?.name,
      skipStarterMods: true,
      staging: true
    },
    {
      onLoader: (detail) =>
        report?.({ title: clean.name, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail })
    }
  )
  if (clean.loader === 'vanilla') {
    report?.({ title: clean.name, stage: 'loader', step: 3, steps: IMPORT_STEPS, detail: 'No loader needed' })
  }
  const root = instanceRoot(instance.id)
  const ram = clean.pack?.ramMb
  if (ram) {
    await updateInstance(instance.id, {
      settings: { minRamMb: Math.min(instance.settings.minRamMb, ram), maxRamMb: ram }
    })
  }
  for (const file of clean.files) {
    const target = safeJoin(root, file.path)
    ensureDir(path.dirname(target))
    fs.writeFileSync(target, file.text, 'utf-8')
  }
  // Bundled files land before the downloads: a jar that already arrived with
  // the archive is verified on disk and skipped, instead of being fetched from
  // the provider and then overwritten by the same file.
  if (overridesDir && fs.existsSync(overridesDir)) {
    fs.cpSync(overridesDir, root, { recursive: true, force: true })
  }

  const items: InstalledContent[] = []
  const failed: string[] = []
  const totalMods = clean.mods.length
  const meter = createTransferMeter()
  let done = 0
  const downloadDetail = (): string =>
    totalMods
      ? `Downloading ${done} of ${totalMods} mods`
      : 'No mods to download'
  notifyContentProgress({
    stage: 'modpack',
    current: 0,
    total: Math.max(1, totalMods),
    detail: `Reading code... Found ${totalMods} mods.`,
    instanceId: instance.id
  })
  report?.({
    title: clean.name,
    stage: 'downloading',
    step: 4,
    steps: IMPORT_STEPS,
    detail: downloadDetail(),
    current: 0,
    total: totalMods
  })
  await pool(
    clean.mods,
    4,
    async (mod) => {
    const modKey = `${mod.provider}:${mod.projectId}`
    try {
      assertImportActive()
      const file = await getContentFile(mod.provider, mod.projectId, mod.fileId)
      const entry: InstalledContent = {
        key: `${mod.provider}:${mod.projectId}`,
        provider: mod.provider,
        projectId: mod.projectId,
        name: mod.name ?? file.name,
        fileName: sanitizeFileName(mod.fileName ?? file.fileName),
        relPath: '',
        type: 'mod',
        versionId: file.id,
        versionName: file.name,
        author: '',
        sha1: file.sha1 ?? mod.sha1,
        enabled: true,
        installedAt: Date.now(),
        url: file.url
      }
      await downloadContentFile(instance, entry, file, 'mod', {
        signal: activeImport?.controller.signal,
        onProgress: (received) => {
          meter.add(modKey, received)
          report?.({
            title: clean.name,
            stage: 'downloading',
            step: 4,
            steps: IMPORT_STEPS,
            detail: `${downloadDetail()} · ${entry.name}`,
            current: done,
            total: totalMods,
            speed: meter.speed()
          })
        }
      })
      items.push(entry)
    } catch (error) {
      if (importCancelled()) throw new ImportAborted()
      failed.push(mod.name ?? `${mod.provider}:${mod.projectId}`)
      mainLog.warn(`Code mod ${mod.provider}:${mod.projectId} could not be installed`, error)
    } finally {
      done += 1
      notifyContentProgress({
        stage: 'modpack',
        current: done,
        total: Math.max(1, totalMods),
        detail: `Downloading ${done}/${totalMods} mods...`,
        instanceId: instance.id
      })
      report?.({
        title: clean.name,
        stage: 'downloading',
        step: 4,
        steps: IMPORT_STEPS,
        detail: downloadDetail(),
        current: done,
        total: totalMods,
        speed: meter.speed()
      })
    }
    },
    activeImport?.controller.signal
  )
  report?.({
    title: clean.name,
    stage: 'verifying',
    step: 5,
    steps: IMPORT_STEPS,
    detail: `SHA-1 verified for ${items.length} file${items.length === 1 ? '' : 's'} · indexing`
  })
  await enrichIdentities(instance, items)
  saveContent(instance.id, items)
  return { instance: requireInstance(instance.id), failed }
}

export async function importBundleFromCode(text: string): Promise<ImportResult> {
  const { code } = await prepareCode(text)
  const { instance, failed } = await runImport(
    code.name,
    (report) => applyInstanceCode(code, undefined, report),
    async () => {
      await importBundleFromCode(text)
    }
  )
  const message = failed.length
    ? `Imported ${instance.name} with ${failed.length} mod(s) missing: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''}`
    : `Imported ${instance.name}`
  return { instances: [instance], message }
}

const SOURCE_MARKERS: { file: string; kind: ImportPreview['kind'] }[] = [
  { file: 'unknow-instance.json', kind: 'unknow' },
  { file: 'modrinth.index.json', kind: 'mrpack' },
  { file: 'manifest.json', kind: 'curseforge' },
  { file: 'instance.json', kind: 'instance' },
  { file: 'mmc-pack.json', kind: 'prism' }
]

function detectSourceKind(dir: string): ImportPreview['kind'] | null {
  const marker = SOURCE_MARKERS.find((entry) => fs.existsSync(path.join(dir, entry.file)))
  return marker?.kind ?? null
}

/**
 * Runs `fn` against a folder: an instance folder is used as it is, an archive
 * is extracted into a temporary folder that is always removed afterwards.
 */
async function withSourceDir<T>(
  sourcePath: string,
  fn: (dir: string, kind: ImportPreview['kind']) => Promise<T>
): Promise<T> {
  let stat: fs.Stats
  try {
    stat = fs.statSync(sourcePath)
  } catch {
    throw new Error('That file or folder no longer exists.')
  }
  if (stat.isDirectory()) {
    const kind = detectSourceKind(sourcePath)
    if (!kind) {
      throw new Error(
        'This folder is not a Minecraft instance. Expected instance.json, mmc-pack.json or a modpack.'
      )
    }
    return fn(sourcePath, kind)
  }
  if (!/\.(zip|mrpack)$/i.test(sourcePath)) {
    throw new Error('Select a .zip, a .mrpack or an instance folder.')
  }
  const tempDir = path.join(cacheDir(), 'imports', crypto.randomUUID())
  ensureDir(tempDir)
  try {
    const extracted = extractArchive(sourcePath, tempDir)
    mainLog.info(
      `Import archive ${path.basename(sourcePath)}: ${extracted.files} file(s), ${extracted.bytes} bytes`
    )
    const kind = detectSourceKind(tempDir)
    if (!kind) {
      throw new Error(
        'This archive is not a Minecraft modpack. Use an exported .zip, an .mrpack or a CurseForge pack.'
      )
    }
    return await fn(tempDir, kind)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

async function describeSource(dir: string, kind: ImportPreview['kind']): Promise<ImportPreview> {
  const base: ImportPreview = {
    source: 'file',
    kind,
    name: path.basename(dir),
    mcVersion: '',
    loader: 'vanilla',
    mods: 0,
    localMods: countJars(path.join(dir, 'mods')) + countJars(path.join(dir, 'overrides', 'mods')),
    configs: 0,
    warnings: []
  }
  if (kind === 'unknow') {
    const raw = parsePackJson<unknown>(
      path.join(dir, 'unknow-instance.json'),
      'unknow-instance.json'
    )
    const check = validateInstanceCode(raw)
    if (!check.ok) throw new Error(check.errors.join(' '))
    const preview = previewFromCode(check.code, 'file', { warnings: check.warnings })
    return { ...preview, localMods: base.localMods }
  }
  if (kind === 'mrpack') {
    const index = parsePackJson<MrIndex>(
      path.join(dir, 'modrinth.index.json'),
      'modrinth.index.json'
    )
    const loader = index.dependencies['fabric-loader']
      ? 'fabric'
      : index.dependencies['quilt-loader']
        ? 'quilt'
        : index.dependencies.neoforge
          ? 'neoforge'
          : index.dependencies.forge
            ? 'forge'
            : 'vanilla'
    return {
      ...base,
      name: index.name || base.name,
      description: index.summary,
      mcVersion: index.dependencies.minecraft ?? '',
      loader,
      loaderVersion:
        index.dependencies[`${loader}-loader`] ?? index.dependencies[loader] ?? undefined,
      mods: Array.isArray(index.files) ? index.files.length : 0
    }
  }
  if (kind === 'curseforge') {
    const manifest = parsePackJson<CfManifest>(path.join(dir, 'manifest.json'), 'manifest.json')
    if (manifest.manifestType && manifest.manifestType !== 'minecraftModpack') {
      throw new Error('This zip is a CurseForge addon, not a modpack.')
    }
    const primary = (manifest.minecraft?.modLoaders ?? []).find((entry) => entry.primary)
    const parsed = primary
      ? parseLoaderId(primary.id)
      : { loader: 'vanilla' as Loader, version: '' }
    return {
      ...base,
      kind: 'curseforge',
      name: manifest.name || base.name,
      author: manifest.author,
      mcVersion: manifest.minecraft?.version ?? '',
      loader: parsed.loader,
      loaderVersion: parsed.version || undefined,
      mods: Array.isArray(manifest.files) ? manifest.files.length : 0
    }
  }
  if (kind === 'instance') {
    const source = parsePackJson<Partial<Instance>>(
      path.join(dir, 'instance.json'),
      'instance.json'
    )
    return {
      ...base,
      kind: 'instance',
      name: source.name ?? base.name,
      author: source.author,
      description: source.description,
      mcVersion: source.mcVersion ?? '',
      loader: source.loader ?? 'vanilla',
      loaderVersion: source.loaderVersion,
      mods: 0
    }
  }
  const pack = parsePackJson<{ components: { uid: string; version: string }[] }>(
    path.join(dir, 'mmc-pack.json'),
    'mmc-pack.json'
  )
  const find = (uid: string): string | undefined =>
    pack.components.find((entry) => entry.uid === uid)?.version
  const loader: Loader = find('net.neoforged')
    ? 'neoforge'
    : find('net.fabricmc.fabric-loader')
      ? 'fabric'
      : find('org.quiltmc.quilt-loader')
        ? 'quilt'
        : find('net.minecraftforge')
          ? 'forge'
          : 'vanilla'
  return {
    ...base,
    kind: 'prism',
    name: base.name,
    mcVersion: find('net.minecraft') ?? '',
    loader,
    loaderVersion:
      find('net.neoforged') ??
      find('net.fabricmc.fabric-loader') ??
      find('org.quiltmc.quilt-loader') ??
      find('net.minecraftforge')
  }
}

export async function previewImportPath(sourcePath: string): Promise<ImportPreview> {
  return withSourceDir(sourcePath, (dir, kind) => describeSource(dir, kind))
}

export async function importBundleFromPath(sourcePath: string): Promise<ImportResult> {
  const fallbackTitle = path.basename(sourcePath).replace(/\.(zip|mrpack)$/i, '') || 'modpack'
  return runImport(
    fallbackTitle,
    (report) =>
    withSourceDir(sourcePath, async (dir, kind) => {
      if (kind === 'unknow') {
        const raw = parsePackJson<unknown>(
          path.join(dir, 'unknow-instance.json'),
          'unknow-instance.json'
        )
        const check = validateInstanceCode(raw)
        if (!check.ok) throw new Error(check.errors.join(' '))
        // Bundled overrides (config/, mods/) go in before the mod downloads are
        // verified, so nothing is downloaded twice; they are never merged into
        // an existing instance because this one was just created.
        const { instance, failed } = await applyInstanceCode(
          check.code,
          path.join(dir, 'overrides'),
          report
        )
        const current = requireInstance(instance.id)
        // Overrides can carry packs, shaders and data packs, not only mods.
        for (const type of ['mod', 'resourcepack', 'shader', 'datapack'] as const) {
          reconcileContentFolder(current, type)
        }
        const message = failed.length
          ? `Imported ${instance.name} with ${failed.length} mod(s) missing: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''}`
          : `Imported ${instance.name}`
        return { instances: [getInstance(instance.id) ?? current], message }
      }
      const issues: string[] = []
      const instance = await installModpackFromSource(
        kind === 'curseforge' ? 'curseforge' : 'modrinth',
        dir,
        { name: path.basename(sourcePath).replace(/\.(zip|mrpack)$/i, '') },
        (message) => issues.push(message),
        report
      )
      const message = issues.length
        ? `Imported ${instance.name} with warnings: ${issues.join(' ')}`
        : `Imported ${instance.name}`
      return { instances: [instance], message }
    }),
    async () => {
      await importBundleFromPath(sourcePath)
    }
  )
}

export async function exportInstanceCode(
  id: string,
  options: ExportCodeOptions = {}
): Promise<ExportCodeResult> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  // New short codes live on a public host that has no expiry; only legacy gist
  // codes could carry one. The long code never expires either.
  const expiresAt = undefined
  // A code build is a task too, so the bar has real counts and Cancel works
  // between two files instead of leaving the user waiting blind.
  const taskId = tasks.create({
    title: `Building a code for ${instance.name}`,
    kind: 'modpack',
    detail: 'Reading the content',
    instanceId: id,
    cancelable: true
  })
  const signal = tasks.signal(taskId)
  try {
    const code = buildInstanceCode(instance, {
      selection: options.selection,
      pack: options.pack,
      expiresAt,
      onStep: (current, total, detail) => {
        if (signal?.aborted) throw new Error('Export cancelled')
        tasks.progress(taskId, { current, total, detail })
      }
    })
    const counts = `${code.mods.length} item(s), ${code.files.length} config file(s)`
    const base: ExportCodeResult = {
      code: '',
      short: false,
      length: 0,
      expiresAt,
      mods: code.mods.length,
      configs: code.files.length
    }
    if (options.short !== false) {
      try {
        tasks.progress(taskId, { detail: 'Uploading the code' })
        const short = await createShareCode(code)
        mainLog.info(`Built a share code for ${instance.name}: ${counts}`)
        tasks.finish(taskId, `Built a short code for ${instance.name}`)
        return { ...base, code: short, short: true, length: short.length }
      } catch (error) {
        // Offline or a refusing host: the long code still works, so the export
        // never fails because a third party is down.
        mainLog.warn(
          `Short code unavailable for ${instance.name}: ${redactSecrets(String(error))}. Using a long code`
        )
      }
    }
    const text = encodeInstanceCode(code)
    if (text.length > MAX_LONG_CODE_CHARS) {
      throw new Error('This instance is too large for a code. Export a .zip or a .mrpack instead.')
    }
    mainLog.info(`Built a long code for ${instance.name}: ${counts}, ${text.length} characters`)
    tasks.finish(taskId, `Built a code for ${instance.name}`)
    return {
      ...base,
      code: text,
      length: text.length,
      warning:
        text.length > WARN_LONG_CODE_CHARS
          ? `This code has ${text.length} characters and may not fit in a chat message. Use a short code or export a file.`
          : undefined
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not build the code'
    tasks.finish(taskId, message, true)
    mainLog.warn(`Code build for ${instance.name} failed: ${redactSecrets(message)}`)
    throw error
  }
}

export async function exportInstanceFile(
  id: string,
  format: ExportFileFormat,
  options: ExportFileOptions = {}
): Promise<ExportFileResult> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const root = instanceRoot(id)
  const selection = options.selection
  // Callers from 0.9.x only knew the two checkboxes.
  const includeConfigs = selection
    ? includeExtra(selection, 'configs')
    : options.includeConfigs !== false
  const includeOptions = selection
    ? includeExtra(selection, 'options')
    : options.includeConfigs !== false
  // A local jar may not be redistributable, so it needs the explicit tick.
  const includeLocalMods = options.includeLocalMods === true
  const code = buildInstanceCode(instance, {
    selection,
    pack: options.pack,
    includeConfigs,
    includeOptions
  })
  const worldKeys = sectionKeys(selection, 'worlds')
  const worlds = listWorlds(id).filter((world) => worldKeys?.has(world.folder) ?? false)
  const groups = EXPORT_SECTIONS.map((section) => {
    const allowed = sectionKeys(selection, section.part)
    const entries = contentFor(id).filter((entry) => {
      if (entry.type !== section.type) return false
      if (allowed && !allowed.has(entry.key)) return false
      return contentSize(root, entry) !== undefined
    })
    return { section, entries }
  })
  const total =
    1 +
    code.files.length +
    worlds.length +
    groups.reduce((count, group) => count + group.entries.length, 0)
  const taskId = tasks.create({
    title: `Exporting ${instance.name}`,
    kind: 'modpack',
    detail: format === 'zip' ? 'Writing the .zip bundle' : 'Writing the .mrpack',
    instanceId: id,
    cancelable: true,
    total
  })
  const signal = tasks.signal(taskId)
  const check = (): void => {
    if (signal?.aborted) throw new Error('Export cancelled')
  }
  const safeName = sanitizeFileName(instance.name)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const downloads = app.getPath('downloads')
  // The dialog can send a full path from the save dialog; without it the file
  // lands in Downloads as before.
  const target =
    options.savePath?.trim() ||
    path.join(
      downloads,
      format === 'zip' ? `${safeName}-${stamp}-instance.zip` : `${safeName}-${stamp}.mrpack`
    )
  ensureDir(path.dirname(target))
  const skipped: string[] = []
  let exported = 0
  let bytes = 0
  const done = (name: string, size: number): void => {
    exported += 1
    bytes += size
    tasks.progress(taskId, { current: exported, total, detail: name })
  }

  try {
    if (format === 'zip') {
      const zip = new AdmZip()
      for (const file of code.files) {
        check()
        zip.addFile(`overrides/${file.path}`, Buffer.from(file.text, 'utf-8'))
        done(file.path, utf8Length(file.text))
      }
      for (const group of groups) {
        for (const entry of group.entries) {
          check()
          const absolute = path.join(root, entry.relPath)
          const size = fileSize(absolute)
          if (size === undefined) {
            skipped.push(entry.name)
            continue
          }
          if (!onlineSource(entry) && !includeLocalMods) {
            // A local jar needs the licence warning to be accepted first.
            skipped.push(entry.name)
            continue
          }
          zip.addLocalFile(absolute, `overrides/${group.section.folder}`)
          done(entry.name, size)
        }
      }
      for (const world of worlds) {
        check()
        const folder = path.join(root, 'saves', world.folder)
        if (!fs.existsSync(folder)) {
          skipped.push(world.name)
          continue
        }
        zip.addLocalFolder(folder, `overrides/saves/${world.folder}`)
        done(world.name, world.size)
      }
      const document = Buffer.from(JSON.stringify(code, null, 2), 'utf-8')
      zip.addFile('unknow-instance.json', document)
      done('unknow-instance.json', document.length)
      // Written under a temp name and renamed: a failed write used to leave a
      // truncated .zip in Downloads that looked like a finished export.
      const partial = `${target}.part`
      try {
        zip.writeZip(partial)
        fs.renameSync(partial, target)
      } catch (error) {
        fs.rmSync(partial, { force: true })
        throw error
      }
      const message = `Exported ${exported} item(s) to ${path.basename(target)}`
      tasks.finish(taskId, message)
      mainLog.info(
        `${message}: ${bytes} bytes${skipped.length ? `, ${skipped.length} skipped` : ''}`
      )
      return { path: target, format, exported, bytes, skipped }
    }

    const zip = new AdmZip()
    const files: MrIndex['files'] = []
    for (const group of groups) {
      for (const entry of group.entries) {
        check()
        const absolute = path.join(root, entry.relPath)
        const size = fileSize(absolute)
        if (size === undefined) {
          skipped.push(entry.name)
          continue
        }
        if (onlineSource(entry) && entry.url && entry.sha1) {
          files.push({
            path: entry.relPath.replace(/\\/g, '/'),
            hashes: { sha1: entry.sha1 },
            downloads: [entry.url],
            fileSize: size
          })
          done(entry.name, size)
          continue
        }
        if (!includeLocalMods) {
          skipped.push(entry.name)
          continue
        }
        // Local jars travel as overrides, which Modrinth documents as user content.
        zip.addLocalFile(absolute, `overrides/${group.section.folder}`)
        done(entry.name, size)
      }
    }
    for (const file of code.files) {
      check()
      zip.addFile(`overrides/${file.path}`, Buffer.from(file.text, 'utf-8'))
      done(file.path, utf8Length(file.text))
    }
    for (const world of worlds) {
      check()
      const folder = path.join(root, 'saves', world.folder)
      if (!fs.existsSync(folder)) {
        skipped.push(world.name)
        continue
      }
      zip.addLocalFolder(folder, `overrides/saves/${world.folder}`)
      done(world.name, world.size)
    }
    const index: MrIndex = {
      formatVersion: 1,
      game: 'minecraft',
      versionId: options.pack?.version?.trim() || '1.0.0',
      name: options.pack?.name?.trim() || instance.name,
      summary: instance.description,
      files,
      dependencies: {
        minecraft: instance.mcVersion,
        ...(instance.loader === 'fabric' && instance.loaderVersion
          ? { 'fabric-loader': instance.loaderVersion }
          : instance.loader === 'quilt' && instance.loaderVersion
            ? { 'quilt-loader': instance.loaderVersion }
            : instance.loader === 'forge' && instance.loaderVersion
              ? { forge: instance.loaderVersion }
              : instance.loader === 'neoforge' && instance.loaderVersion
                ? { neoforge: instance.loaderVersion }
                : {})
      }
    }
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2), 'utf-8'))
    const partial = `${target}.part`
    try {
      zip.writeZip(partial)
      fs.renameSync(partial, target)
    } catch (error) {
      fs.rmSync(partial, { force: true })
      throw error
    }
    const message = `Exported ${exported} item(s) to ${path.basename(target)}`
    tasks.finish(taskId, message)
    mainLog.info(
      `${message}: ${bytes} bytes, ${files.length} download(s), ${skipped.length} skipped`
    )
    return { path: target, format, exported, bytes, skipped }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Export failed'
    tasks.finish(taskId, message, true)
    mainLog.warn(`Export of ${instance.name} failed: ${redactSecrets(message)}`)
    throw error
  }
}

/* ------------------------------- backups ------------------------------- */

export async function createBackup(id: string): Promise<string> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  ensureDir(BACKUPS_DIR)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = path.join(BACKUPS_DIR, `${sanitizeFileName(instance.name)}-${stamp}.zip`)
  const zip = new AdmZip()
  zip.addLocalFolder(instanceRoot(id))
  zip.writeZip(target)
  const settings = settingsStore.get()
  const backups = fs
    .readdirSync(BACKUPS_DIR)
    .filter((name) => name.startsWith(`${sanitizeFileName(instance.name)}-`))
    .sort()
  while (backups.length > settings.maxBackups) {
    const oldest = backups.shift()
    if (oldest) fs.rmSync(path.join(BACKUPS_DIR, oldest), { force: true })
  }
  return target
}

export function listBackups(
  id: string
): { name: string; path: string; size: number; createdAt: number }[] {
  const instance = getInstance(id)
  if (!instance || !fs.existsSync(BACKUPS_DIR)) return []
  const prefix = sanitizeFileName(instance.name)
  return fs
    .readdirSync(BACKUPS_DIR)
    .filter((name) => name.startsWith(`${prefix}-`) && name.endsWith('.zip'))
    .map((name) => {
      const full = path.join(BACKUPS_DIR, name)
      const stat = fs.statSync(full)
      return { name, path: full, size: stat.size, createdAt: stat.mtimeMs }
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function restoreBackup(id: string, backupPath: string): void {
  const target = instanceRoot(id)
  new AdmZip(backupPath).extractAllTo(target, true)
}

/* ------------------------------- worlds & screenshots ------------------------------- */

export function listWorlds(id: string): WorldInfo[] {
  const saves = path.join(instanceRoot(id), 'saves')
  if (!fs.existsSync(saves)) return []
  return fs
    .readdirSync(saves, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const full = path.join(saves, entry.name)
      const level = path.join(full, 'level.dat')
      let size = 0
      const walk = (dir: string): void => {
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
          const itemPath = path.join(dir, item.name)
          if (item.isDirectory()) walk(itemPath)
          else size += fs.statSync(itemPath).size
        }
      }
      try {
        walk(full)
      } catch {
        // unreadable world
      }
      const icon = path.join(full, 'icon.png')
      return {
        name: entry.name,
        folder: entry.name,
        path: full,
        size,
        lastPlayed: fs.existsSync(level) ? fs.statSync(level).mtimeMs : fs.statSync(full).mtimeMs,
        iconUrl: fs.existsSync(icon) ? icon : undefined
      }
    })
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
}

export async function deleteWorld(
  id: string,
  folder: string,
  options: { keepCopy?: boolean } = {}
): Promise<TrashRecord | null> {
  const source = safeJoin(path.join(instanceRoot(id), 'saves'), folder)
  if (!fs.existsSync(source)) return null
  // A world is the one thing a player can never get back from a provider, so
  // the dialog offers a zip copy before the folder leaves the saves directory.
  if (options.keepCopy) {
    try {
      ensureDir(BACKUPS_DIR)
      const target = path.join(BACKUPS_DIR, `${sanitizeFileName(folder)}-world-${Date.now()}.zip`)
      const zip = new AdmZip()
      zip.addLocalFolder(source)
      zip.writeZip(target)
      mainLog.info(`World ${folder} copied to ${target} before deletion`)
    } catch (error) {
      mainLog.warn(`Could not copy world ${folder} before deleting it`, error)
      throw new Error('Could not make the safety copy of this world. Nothing was deleted.')
    }
  }
  let storedAs: string
  try {
    storedAs = await moveIntoTrash(id, source, folder)
  } catch {
    throw new Error('The world folder is in use. Close Minecraft and try again.')
  }
  const record: TrashRecord = {
    id: crypto.randomUUID(),
    at: Date.now(),
    kind: 'world',
    storedAs,
    relPath: path.join('saves', folder),
    type: 'world',
    name: folder
  }
  writeTrash(id, [record, ...readTrash(id)])
  markPendingRestart(id, [])
  mainLog.info(`World ${folder} moved to the instance trash; it can be restored`)
  return record
}

export async function backupWorld(id: string, folder: string): Promise<string> {
  ensureDir(BACKUPS_DIR)
  const source = safeJoin(path.join(instanceRoot(id), 'saves'), folder)
  const target = path.join(BACKUPS_DIR, `${sanitizeFileName(folder)}-world-${Date.now()}.zip`)
  const zip = new AdmZip()
  zip.addLocalFolder(source)
  zip.writeZip(target)
  return target
}

export function listScreenshots(id: string): ScreenshotInfo[] {
  const dir = path.join(instanceRoot(id), 'screenshots')
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(png|jpg|jpeg)$/i.test(entry.name))
    .map((entry) => {
      const full = path.join(dir, entry.name)
      const stat = fs.statSync(full)
      return {
        name: entry.name,
        path: full,
        size: stat.size,
        modified: stat.mtimeMs,
        url: `unknow://media/${encodeURIComponent(full)}`
      }
    })
    .sort((a, b) => b.modified - a.modified)
}

export function deleteScreenshot(id: string, screenshotPath: string): void {
  const root = instanceRoot(id)
  // Only files inside this instance are deleted: the old fallback removed
  // whatever absolute path the renderer sent when the guard rejected it.
  const target = safeJoin(root, path.relative(root, screenshotPath))
  if (!/\.(png|jpe?g)$/i.test(path.basename(target))) {
    throw new Error('That file is not a screenshot.')
  }
  fs.rmSync(target, { force: true })
}

/* ------------------------------- logs ------------------------------- */

export function readLogs(id: string): LogLine[] {
  const file = path.join(instanceRoot(id), 'logs', 'launch.log')
  if (!fs.existsSync(file)) return []
  const content = fs.readFileSync(file, 'utf-8')
  const lines = content.split(/\r?\n/).filter(Boolean).slice(-1500)
  return lines.map((line) => ({
    stream: /ERROR|FATAL|Exception|\bat \w+\./.test(line) ? 'stderr' : 'stdout',
    line,
    time: Date.now()
  }))
}

export function clearLogs(id: string): void {
  fs.writeFileSync(path.join(instanceRoot(id), 'logs', 'launch.log'), '')
}

export function exportLogs(id: string): string {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const zip = new AdmZip()
  const logs = path.join(instanceRoot(id), 'logs')
  if (fs.existsSync(logs)) zip.addLocalFolder(logs)
  const crashes = path.join(instanceRoot(id), 'crash-reports')
  if (fs.existsSync(crashes)) zip.addLocalFolder(crashes, 'crash-reports')
  if (!zip.getEntries().length)
    throw new Error('No logs to export yet. Launch the game once first.')
  const target = path.join(app.getPath('downloads'), `${sanitizeFileName(instance.name)}-logs.zip`)
  zip.writeZip(target)
  return target
}

/* ------------------------------- helper for UI ------------------------------- */

export function instanceIconUrl(id: string): string | undefined {
  const local = path.join(instanceRoot(id), 'icon.png')
  return fs.existsSync(local) ? `unknow://media/${encodeURIComponent(local)}` : undefined
}

export function setInstanceGroup(id: string, group: string | null): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const name = group?.trim()
  if (!name) {
    const updated = { ...instance, group: undefined, groupIds: [] }
    persist(updated)
    return updated
  }
  const existing = listGroups().find((entry) => entry.name.toLowerCase() === name.toLowerCase())
  const target = existing ?? createGroup({ name })
  const updated = { ...instance, group: target.name, groupIds: [target.id] }
  persist(updated)
  return updated
}

/** Icon and banner accept PNG, JPG and animated GIF/WebP; validation lives in images.ts. */
export function saveInstanceIcon(id: string, sourcePath: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const target = importImage(sourcePath, path.join(instanceRoot(id), 'icon'))
  const updated = { ...instance, icon: target }
  persist(updated)
  return updated
}

export function saveInstanceBanner(id: string, sourcePath: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const target = importImage(sourcePath, path.join(instanceRoot(id), 'banner'))
  const updated = { ...instance, banner: target }
  persist(updated)
  return updated
}

export async function suggestedRam(id: string): Promise<{ recommended: number }> {
  const os = await import('node:os')
  const totalGb = os.totalmem() / 1024 ** 3
  const items = contentFor(id)
  const modCount = items.filter((entry) => entry.type === 'mod').length
  const base = Math.min(8192, Math.max(2048, Math.round((totalGb * 0.25) / 512) * 512))
  const extra = Math.min(4096, Math.floor(modCount / 50) * 512)
  return { recommended: Math.min(Math.round(totalGb * 1024 * 0.5), base + extra) }
}

export { LOGS_DIR, instancesDir, DEFAULT_SETTINGS, sha1File }
