import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { DEFAULT_SETTINGS } from '../../shared/defaults'
import { settingsStore } from '../store'
import { ensureDir } from '../paths'
import { downloadToFile, pool } from '../net'
import { mainLog } from '../logger'
import {
  beginExclusiveOperation,
  createInstance,
  deleteContentEntry,
  deleteInstance,
  endExclusiveOperation,
  getInstance,
  installContentDuringOperation,
  instanceRoot,
  listContent,
  listInstances,
  recordContentUpdate,
  restoreContentRows,
  toggleContent,
  updateInstance
} from '../instances'
import type {
  AppSettings,
  Instance,
  ModChange,
  ModDiagnosis,
  ModPlan,
  ModPlanTarget,
  ModScanResult,
  ModToolAction,
  ModToolHistoryEntry,
  ModToolProgress,
  ModToolReport,
  ModToolStatus,
  ModChangeProgress,
  ModUpdateProgress,
  ModUpdateReport
} from '../../shared/types'
import { diagnoseScan, findLeftoverCopies, scanInstanceMods, type ScanProgress } from './scan'
import { parseJar } from './jar'
import { pauseContentWatch, resumeContentWatch } from '../contentWatch'
import { planClean, type PlanContext } from './clean'
import { invalidateUpdateCheck, modToolUpdates, planModUpdates } from './updates'
import { invalidateRecentScan, recentScan } from './recent'
import { planMigration, type MigrateOptions } from './migrate'
import { planPackUpdate } from './modpackUpdate'
import { readManifest, recordHistory, writeManifest } from './manifest'
import { clearModToolCaches } from './cache'
import {
  JOURNAL_DIR,
  moveToTrash,
  readJournal,
  removeTrash,
  restoreMoved,
  safeRel,
  sanitizeFileName,
  snapshotMods,
  undoJournal,
  writeJournal,
  type JournalEntry
} from './fsio'

/**
 * The only entry point the IPC layer talks to. Everything long-running reports
 * through one progress sink and always ends with a `done` event, so the UI
 * never keeps a spinner after the work stopped.
 */

let sink: ((info: ModToolProgress) => void) | null = null
let updateSink: ((event: ModUpdateProgress) => void) | null = null
let changeSink: ((event: ModChangeProgress) => void) | null = null
const tasks = new Map<string, AbortController>()
const plans = new Map<string, ModPlan>()

export function setModToolEvents(listener: (info: ModToolProgress) => void): void {
  sink = listener
}

/** Rows streamed while the Mods tab check is still running. */
export function setModUpdateEvents(listener: (event: ModUpdateProgress) => void): void {
  updateSink = listener
}

/** Per-file state while a review is applied, so the dialog shows real steps. */
export function setModChangeEvents(listener: (event: ModChangeProgress) => void): void {
  changeSink = listener
}

function emitChange(event: ModChangeProgress): void {
  changeSink?.(event)
}

function emit(info: ModToolProgress): void {
  sink?.(info)
}

function currentSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS, ...settingsStore.get() }
}

function isRunning(id: string): boolean {
  return listInstances().some((entry) => entry.id === id && entry.status !== 'idle')
}

function requireInstance(id: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  return instance
}

function guard(instance: Instance): void {
  if (instance.loader === 'vanilla') throw new Error('Vanilla does not use mods.')
  if (isRunning(instance.id)) throw new Error('Stop the game before changing mods.')
}

function progress(
  taskId: string,
  instanceId: string,
  operation: ModToolProgress['operation'],
  info: ScanProgress
): void {
  const percent = info.total > 0 ? Math.min(100, Math.round((info.current / info.total) * 100)) : 0
  emit({
    taskId,
    instanceId,
    operation,
    stage: info.stage,
    current: info.current,
    total: info.total,
    detail: info.detail,
    percent,
    canCancel: true
  })
}

function finish(
  taskId: string,
  instanceId: string,
  operation: ModToolProgress['operation'],
  detail?: string,
  failed = false
): void {
  emit({
    taskId,
    instanceId,
    operation,
    stage: 'done',
    current: 1,
    total: 1,
    detail,
    done: true,
    failed,
    percent: 100
  })
}

export function modToolStatus(instanceId: string): ModToolStatus {
  const instance = requireInstance(instanceId)
  // Opening the Mods tab is a good moment to drop what an interrupted run
  // left behind instead of showing an Undo that can never work.
  try {
    cleanupModToolsState(instanceId)
  } catch (error) {
    mainLog.warn('Could not clean the leftovers of the mod tools', error)
  }
  const vanilla = instance.loader === 'vanilla'
  const running = isRunning(instanceId)
  const origin = instance.modpack
    ? {
        provider: instance.modpack.provider,
        projectId: instance.modpack.projectId,
        versionId: instance.modpack.versionId,
        packVersion: instance.modpack.packVersion,
        name: instance.modpack.name,
        importedAt: instance.modpack.importedAt
      }
    : null
  return {
    instanceId,
    available: !vanilla,
    running,
    vanilla,
    reason: vanilla ? 'Vanilla does not use mods.' : running ? 'Stop the game before changing mods.' : undefined,
    origin
  }
}

/**
 * Scans in flight, keyed by instance and by whether the run checks updates.
 * Two callers asking for the same work used to read the whole mods folder at
 * the same time, which is what made the window stutter while content changed.
 */
const runningScans = new Map<string, Promise<ModScanResult>>()
const runningChecks = new Map<string, Promise<ModUpdateReport>>()

function track<T>(map: Map<string, Promise<T>>, key: string, work: Promise<T>): Promise<T> {
  const tracked = work.finally(() => {
    if (map.get(key) === tracked) map.delete(key)
  })
  map.set(key, tracked)
  return tracked
}

function sharedScan(key: string, start: () => Promise<ModScanResult>): Promise<ModScanResult> {
  const running = runningScans.get(key)
  if (running) {
    mainLog.info(`Joined the running mod scan (${key})`)
    return running
  }
  return track(runningScans, key, start())
}

/** One read of the folder, with the progress events the scan already reports. */
async function scanModsOnce(instanceId: string): Promise<ModScanResult> {
  const instance = requireInstance(instanceId)
  const taskId = crypto.randomUUID()
  const controller = new AbortController()
  tasks.set(taskId, controller)
  try {
    return await scanInstanceMods(
      instance,
      instanceRoot(instanceId),
      currentSettings(),
      (info) => progress(taskId, instanceId, 'scan', info),
      undefined,
      controller.signal
    )
  } finally {
    tasks.delete(taskId)
    finish(taskId, instanceId, 'scan')
  }
}

export function modToolScan(instanceId: string): Promise<ModScanResult> {
  return sharedScan(`${instanceId}|local`, () => scanModsOnce(instanceId))
}

/** "Ver detalle técnico": one entry per mod, with the evidence behind it. */
export async function modToolDiagnose(instanceId: string): Promise<ModDiagnosis> {
  return diagnoseScan(await sharedScan(`${instanceId}|local`, () => scanModsOnce(instanceId)))
}

/**
 * Status for the Mods tab. Automatic checks reuse the cached result until its
 * TTL expires; the refresh button forces a new one. A forced check that lands
 * while another one is running joins it instead of starting a second scan.
 */
export function modToolUpdatesCheck(instanceId: string, force = false): Promise<ModUpdateReport> {
  const key = `${instanceId}|updates`
  const running = runningChecks.get(key)
  if (running) {
    mainLog.info(`Joined the running mod update check (${key})`)
    return running
  }
  return track(runningChecks, key, checkModsOnce(instanceId, force))
}

async function checkModsOnce(instanceId: string, force: boolean): Promise<ModUpdateReport> {
  const instance = requireInstance(instanceId)
  const settings = { ...currentSettings(), modtoolsCheckUpdates: true }
  return modToolUpdates(
    instance,
    settings,
    (onProgress, onFiles) =>
      sharedScan(`${instanceId}|updates`, () =>
        scanInstanceMods(instance, instanceRoot(instanceId), settings, onProgress, onFiles)
      ),
    force,
    (partial) => {
      if (!updateSink) return
      updateSink({
        instanceId,
        rows: partial.rows,
        checked: partial.checked,
        total: partial.total,
        at: Date.now()
      })
    }
  )
}

/** "Update" next to one row: plans the same review and applies only that mod. */
export async function updateOneMod(instanceId: string, relPath: string): Promise<ModToolReport> {
  const plan = await planModTools(instanceId, 'update')
  const change = plan.changes.find(
    (entry) => entry.relPath === relPath && entry.kind === 'replace' && !entry.blocked
  )
  if (!change) throw new Error('This mod has no newer compatible build to install.')
  // A project matched by name only is a guess: the review is where the user
  // confirms it, so a single click on the row must not replace the jar.
  if (!change.checked) {
    throw new Error(
      'The project for this mod was matched approximately. Review the update and confirm it before installing.'
    )
  }
  return applyModPlan(instanceId, plan.id, [change.id])
}

export interface PlanOptions extends Partial<ModPlanTarget> {
  includeOptional?: boolean
}

export async function planModTools(
  instanceId: string,
  action: ModToolAction,
  options: PlanOptions = {}
): Promise<ModPlan> {
  const instance = requireInstance(instanceId)
  guard(instance)
  if (action === 'update-pack' && !instance.modpack) {
    throw new Error(
      'This instance was not imported from a modpack, so it has no newer pack versions. Use “Migrate to another version” instead.'
    )
  }

  const taskId = crypto.randomUUID()
  const controller = new AbortController()
  tasks.set(taskId, controller)
  // The Mods tab always checks for newer builds, so the review behind "Update"
  // has to as well: with the setting off the tab listed updates but the plan
  // found none and reported "Everything is up to date".
  const settings = action === 'update' ? { ...currentSettings(), modtoolsCheckUpdates: true } : currentSettings()
  const root = instanceRoot(instanceId)

  try {
    progress(taskId, instanceId, action, { stage: 'scan', current: 0, total: 1, detail: 'Reading mods...' })
    // The table has just scanned this folder; the review reuses that result
    // instead of reading seventy jars again for the same answer.
    const cached = action === 'update' ? recentScan(instanceId, { withUpdates: true }) : undefined
    const reusable =
      cached && cached.mcVersion === instance.mcVersion && cached.loader === instance.loader ? cached : undefined
    const scan =
      reusable ??
      (await scanInstanceMods(
        instance,
        root,
        settings,
        (info) => {
          if (controller.signal.aborted) return
          progress(taskId, instanceId, action, info)
        },
        undefined,
        controller.signal
      ))
    if (controller.signal.aborted) throw new Error('Cancelled')

    const ctx: PlanContext = { instance, scan, settings, taskId, signal: controller.signal }
    let plan: ModPlan
    if (action === 'clean') {
      plan = await planClean(ctx)
    } else if (action === 'update') {
      plan = await planModUpdates(ctx)
    } else if (action === 'migrate') {
      const migrate: MigrateOptions = {
        mcVersion: options.mcVersion ?? instance.mcVersion,
        loaderVersion: options.loaderVersion,
        mode: options.mode ?? 'copy',
        copyWorlds: options.copyWorlds ?? true,
        copyConfig: options.copyConfig ?? true,
        copyResourcepacks: options.copyResourcepacks ?? true,
        copyShaders: options.copyShaders ?? true
      }
      plan = await planMigration(ctx, migrate)
    } else {
      plan = await planPackUpdate(ctx, options.packVersionId)
    }
    plans.set(plan.id, plan)
    // Keep memory bounded during a long session.
    if (plans.size > 8) {
      const oldest = [...plans.keys()].slice(0, plans.size - 8)
      for (const key of oldest) plans.delete(key)
    }
    mainLog.info(`Mod tools plan ${plan.id} (${action}) for ${instance.name}: ${plan.summary.remove} remove, ${plan.summary.replace} replace, ${plan.summary.add} add`)
    return plan
  } finally {
    tasks.delete(taskId)
    finish(taskId, instanceId, action)
  }
}

/**
 * "Solve incompatible mods": a review with only the files that definitely do
 * not support this Minecraft version or loader. Applying it uses the same
 * snapshot, trash and Undo as every other mod tools operation.
 */
export async function planIncompatibleMods(instanceId: string): Promise<ModPlan> {
  const plan = await planModTools(instanceId, 'clean')
  const changes: ModChange[] = []
  const unresolved: string[] = []
  for (const file of plan.scan.files) {
    if (file.compatibility !== 'incompatible' || file.duplicateOf) continue
    if (file.flags.includes('up-to-date')) {
      unresolved.push(
        `${file.meta.name ?? file.fileName} is incompatible, but the launcher installed this exact build, so it was left alone.`
      )
      continue
    }
    changes.push({
      id: `solve-${crypto.randomUUID().slice(0, 8)}`,
      kind: 'remove',
      action: 'clean',
      category: 'incompatible',
      name: file.meta.name ?? file.fileName,
      fileName: file.fileName,
      relPath: file.relPath,
      iconUrl: file.iconUrl,
      fromVersion: file.meta.version,
      reason: file.incompatible ?? file.compatibilityDetail ?? 'This mod does not support this instance.',
      checked: true
    })
  }
  const solvePlan: ModPlan = {
    ...plan,
    id: crypto.randomUUID(),
    changes,
    unresolved,
    summary: {
      remove: changes.length,
      replace: 0,
      add: 0,
      keep: Math.max(0, plan.scan.files.length - changes.length)
    }
  }
  plans.set(solvePlan.id, solvePlan)
  mainLog.info(`Solve incompatible mods for ${instanceId}: ${changes.length} file(s) to remove`)
  return solvePlan
}

export function cancelModTask(taskId: string): void {
  tasks.get(taskId)?.abort()
}

export async function applyModPlan(
  instanceId: string,
  planId: string,
  selectedIds: string[]
): Promise<ModToolReport> {
  const plan = plans.get(planId)
  if (!plan || plan.instanceId !== instanceId) {
    throw new Error('This review is no longer available. Run the check again.')
  }
  const instance = requireInstance(instanceId)
  if (isRunning(instanceId)) throw new Error('Stop the game before changing mods.')
  const settings = currentSettings()
  const chosen = plan.changes.filter(
    (change) => selectedIds.includes(change.id) && !change.blocked && change.kind !== 'keep'
  )

  const opId = crypto.randomUUID()
  const report: ModToolReport = {
    id: opId,
    planId,
    instanceId,
    action: plan.action,
    appliedAt: Date.now(),
    removed: [],
    updated: [],
    added: [],
    replaced: [],
    skipped: [],
    failed: [],
    unresolved: plan.unresolved,
    canUndo: false
  }
  const root = instanceRoot(instanceId)
  const journal: JournalEntry = {
    id: opId,
    instanceId,
    action: plan.action,
    at: Date.now(),
    created: [],
    moved: [],
    content: []
  }
  const controller = new AbortController()
  const taskId = plan.taskId
  tasks.set(taskId, controller)
  // Destructive work owns the folder: installs already running finish first.
  await beginExclusiveOperation(instanceId, `Mod tools ${plan.action}`)
  // The watcher must not report our own renames as an unrelated change.
  pauseContentWatch(instanceId)
  // The staging folder belongs to whichever instance receives the files.
  let stagingRoot: string | null = root

  try {
    progress(taskId, instanceId, 'apply', { stage: 'snapshot', current: 0, total: 1, detail: 'Saving a snapshot...' })
    if (settings.modtoolsSnapshots) {
      const snapshot = await snapshotMods(instance.name, root, settings.modtoolsSnapshotCount)
      if (snapshot) {
        report.snapshotPath = snapshot
        journal.snapshot = snapshot
      }
    }

    // Move the loader and Minecraft version first so the mods land in the right
    // instance with the right loader already installed.
    const targetMc = plan.target?.mcVersion
    if (plan.action === 'migrate' && plan.target?.mode === 'in-place' && targetMc) {
      await updateInstance(instanceId, {
        mcVersion: targetMc,
        loader: plan.loader,
        loaderVersion: plan.target.loaderVersion
      })
    }

    let targetRoot = root
    let targetInstanceId = instanceId
    stagingRoot = targetRoot
    if (plan.action === 'migrate' && plan.target?.mode === 'copy') {
      progress(taskId, instanceId, 'apply', {
        stage: 'copy',
        current: 0,
        total: 1,
        detail: 'Creating the new instance...'
      })
      const created = await createInstance({
        name: `${instance.name} (${targetMc ?? plan.target.mcVersion})`,
        description: instance.description,
        mcVersion: targetMc ?? instance.mcVersion,
        loader: plan.loader,
        loaderVersion: plan.target.loaderVersion,
        skipStarterMods: true
      })
      targetInstanceId = created.id
      targetRoot = instanceRoot(created.id)
      journal.targetInstanceId = created.id
      report.targetInstanceId = created.id
      copyFolders(root, targetRoot, plan.target)
    }

    if (plan.action === 'update-pack' && plan.target?.packVersionId) {
      await updateInstance(instanceId, {
        mcVersion: plan.target.mcVersion ?? instance.mcVersion,
        loader: plan.target.loader ?? instance.loader,
        loaderVersion: plan.target.loaderVersion ?? instance.loaderVersion,
        modpack: {
          provider: instance.modpack?.provider ?? 'modrinth',
          projectId: instance.modpack?.projectId ?? '',
          versionId: plan.target.packVersionId,
          name: instance.modpack?.name,
          packVersion: plan.target.packVersion,
          importedAt: instance.modpack?.importedAt ?? Date.now()
        }
      })
    }

    const total = Math.max(1, chosen.length)
    let done = 0
    for (const change of chosen) {
      emitChange({ instanceId, changeId: change.id, name: change.name, state: 'queued' })
    }
    // Replacements are independent downloads, so three at a time turns a long
    // queue into one batch. A migration copies folders and rewrites the
    // instance, so it stays sequential.
    const parallel = plan.action === 'update' ? 3 : 1
    await pool(chosen, parallel, async (change) => {
      if (controller.signal.aborted) {
        report.cancelled = true
        return
      }
      done += 1
      progress(taskId, instanceId, 'apply', {
        stage: change.kind,
        current: done,
        total,
        detail: `${change.kind === 'remove' ? 'Removing' : change.kind === 'replace' ? 'Updating' : 'Installing'} ${change.name}...`
      })
      emitChange({
        instanceId,
        changeId: change.id,
        name: change.name,
        state: change.kind === 'remove' ? 'replacing' : 'downloading'
      })
      try {
        await applyChange(instanceId, targetInstanceId, targetRoot, change, plan, journal, report)
        emitChange({ instanceId, changeId: change.id, name: change.name, state: 'done' })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Operation failed'
        mainLog.warn(`Mod tools: ${change.name} failed`, error)
        report.failed.push({ fileName: change.fileName ?? change.name, name: change.name, detail: message })
        emitChange({ instanceId, changeId: change.id, name: change.name, state: 'error', detail: message })
      }
    })

    // Post-verification: after every review the folder must not hold two jars
    // of the same mod. A leftover moves to the trash and is reported.
    if (targetInstanceId === instanceId && !report.cancelled) {
      try {
        await removeLeftoverCopies(instance, instanceId, targetRoot, journal, report)
      } catch (error) {
        mainLog.warn('Could not verify the mods folder after the changes', error)
      }
    }

    // Files the user left unchecked are reported, not silently dropped.
    for (const change of plan.changes) {
      if (chosen.includes(change) || change.kind === 'keep') continue
      if (change.blocked || !change.checked) {
        report.skipped.push({
          fileName: change.fileName ?? change.name,
          name: change.name,
          detail: change.blocked ?? 'Left unchecked'
        })
      }
    }

    const journalFile = writeJournal(root, journal)
    report.canUndo = Boolean(journalFile)
    if (!journalFile) report.trashPath = path.join(root, '.unknow-trash', opId)

    const manifest = readManifest(root, instanceId)
    recordHistory(root, manifest, report)
    invalidateUpdateCheck(instanceId)
    invalidateRecentScan(instanceId)
    mainLog.info(
      `Mod tools ${plan.action} applied to ${instance.name}: ${report.removed.length} removed, ${report.updated.length} updated, ${report.added.length} added, ${report.failed.length} failed`
    )

    finish(
      taskId,
      instanceId,
      'apply',
      report.cancelled
        ? 'Cancelled — the changes made so far can be undone.'
        : `${report.removed.length} removed, ${report.updated.length} updated, ${report.added.length} added`
    )
    return report
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The operation failed'
    mainLog.warn('Mod tools apply failed', error)
    finish(taskId, instanceId, 'apply', message, true)
    throw error
  } finally {
    tasks.delete(taskId)
    if (stagingRoot) cleanupStaging(stagingRoot)
    endExclusiveOperation(instanceId)
    resumeContentWatch(instanceId)
  }
}

async function applyChange(
  instanceId: string,
  targetInstanceId: string,
  targetRoot: string,
  change: ModChange,
  plan: ModPlan,
  journal: JournalEntry,
  report: ModToolReport
): Promise<void> {
  const inPlace = targetInstanceId === instanceId

  if (change.kind === 'remove') {
    if (!inPlace) return
    if (!change.relPath) throw new Error('The file path is missing.')
    const moved = moveToTrash(targetRoot, journal.id, change.relPath)
    if (moved) journal.moved.push({ from: change.relPath, to: path.relative(targetRoot, moved).replace(/\\/g, '/') })
    const items = await listContent(instanceId, 'mod')
    const entry = items.find((item) => item.relPath === change.relPath || item.fileName === change.fileName)
    if (entry) {
      // Remember the row before deleting it: Undo restores the jar and the row.
      journal.content?.push({ ...entry })
      await deleteContentEntry(instanceId, entry.key)
    }
    report.removed.push({ fileName: change.fileName ?? change.name, name: change.name, detail: change.reason })
    return
  }

  if (change.kind === 'replace' && inPlace && change.relPath) {
    // The row as it was, before this operation rewrites or deletes it: Undo has
    // to put the old version back in the Content tab, not the replaced one.
    const items = await listContent(instanceId, 'mod')
    const entry = items.find((item) => item.relPath === change.relPath)
    if (entry) journal.content?.push({ ...entry })
    // The row is dropped before the file is replaced: `deleteContentEntry`
    // also moves the file it points at, and it has to see the old jar, not
    // the build that is about to be written.
    if (!change.projectId && entry) await deleteContentEntry(instanceId, entry.key)
    await replaceInstalledFile(targetRoot, journal, change, plan.loader)
  }

  if (change.category === 'override') {
    extractOverride(change, plan, targetRoot, journal)
    if (change.kind === 'replace') report.updated.push({ fileName: change.fileName ?? change.name, name: change.name, detail: 'Pack file' })
    else report.added.push({ fileName: change.fileName ?? change.name, name: change.name, detail: 'Pack file' })
    return
  }

  const folder =
    change.relPath && path.posix.dirname(change.relPath) !== '.' ? path.posix.dirname(change.relPath) : 'mods'
  const fileName = sanitizeFileName(
    change.downloadFileName ?? change.fileName ?? (change.downloadUrl ? fileNameFromUrl(change.downloadUrl) : 'mod.jar')
  )
  const relPath = path.posix.join(folder, fileName)
  try {
    if (change.downloadUrl) {
      // The plan already resolved the URL, SHA-1 and size: downloading it here
      // avoids asking the provider for the project and the file again.
      await downloadToFile(change.downloadUrl, safeRel(targetRoot, relPath), {
        sha1: change.sha1,
        size: change.size,
        label: change.name,
        detail: change.toVersion,
        kind: 'mod'
      })
      if (inPlace && change.projectId) {
        recordContentUpdate(instanceId, {
          relPath,
          fileName,
          previousRelPath: change.relPath,
          previousFileName: change.fileName,
          versionId: change.versionId,
          versionName: change.toVersion,
          provider: change.provider,
          projectId: change.projectId
        })
      }
      journal.created.push(relPath)
    } else if (change.projectId && change.versionId) {
      await installContentDuringOperation(
        targetInstanceId,
        change.provider ?? 'modrinth',
        'mod',
        change.projectId,
        change.versionId
      )
    } else {
      throw new Error('No download is available for this change.')
    }
  } catch (error) {
    rollbackReplacement(targetRoot, journal, change, relPath)
    throw error
  }

  if (change.kind === 'replace') {
    report.updated.push({ fileName: change.fileName ?? change.name, name: change.name, detail: change.toVersion })
    report.replaced.push({
      fileName: change.fileName ?? change.name,
      name: change.name,
      detail: change.reason
    })
  } else {
    report.added.push({ fileName: change.fileName ?? change.name, name: change.name, detail: change.toVersion })
  }
}

/**
 * A replacement moves the installed jar to the trash before downloading the new
 * build. If that download fails the mod used to stay in the trash (gone from
 * the folder until Undo), so the file is put back and the journal entry is
 * dropped: the operation must leave the instance exactly as it was.
 */
function rollbackReplacement(
  targetRoot: string,
  journal: JournalEntry,
  change: ModChange,
  relPath: string
): void {
  if (change.kind !== 'replace' || !change.relPath) return
  const created = journal.created.indexOf(relPath)
  if (created >= 0) journal.created.splice(created, 1)
  for (let index = journal.moved.length - 1; index >= 0; index--) {
    if (journal.moved[index].from !== change.relPath) continue
    const [move] = journal.moved.splice(index, 1)
    if (!restoreMoved(targetRoot, move)) {
      journal.moved.push(move)
      mainLog.warn(`Could not roll back ${change.relPath}; Undo will still restore it`)
    }
    break
  }
}

/** Every download lands here first, outside `mods/`, and is renamed in after. */
const STAGING_DIR = '.unknow-tmp'
/** A staging folder older than this is a crash leftover, not a running task. */
const STAGING_MAX_AGE_MS = 60 * 60 * 1000

function modIdOf(file: string, loader: Instance['loader']): string | undefined {
  try {
    return parseJar(file, loader).meta.modId?.trim().toLowerCase() || undefined
  } catch {
    return undefined
  }
}

/** Removes the staging folders of finished or crashed operations. */
function cleanupStaging(targetRoot: string): void {
  const staging = path.join(targetRoot, STAGING_DIR)
  try {
    fs.rmSync(staging, { recursive: true, force: true })
  } catch (error) {
    mainLog.warn('Could not clean the mod staging folder', error)
  }
}

/**
 * Downloads one replacement into the instance staging folder and verifies it
 * before anything in `mods/` is touched: the size must match, the jar must be
 * readable and it must declare the same mod id as the file it replaces, so a
 * provider error can never overwrite one mod with another.
 */
async function downloadStaged(
  targetRoot: string,
  journal: JournalEntry,
  change: ModChange,
  loader: Instance['loader']
): Promise<{ staged: string; fileName: string }> {
  if (!change.downloadUrl) throw new Error('No download is available for this change.')
  const dir = path.join(targetRoot, STAGING_DIR, journal.id)
  ensureDir(dir)
  const fileName = sanitizeFileName(
    change.downloadFileName ?? change.fileName ?? fileNameFromUrl(change.downloadUrl)
  )
  const staged = path.join(dir, fileName)
  await downloadToFile(change.downloadUrl, staged, {
    sha1: change.sha1,
    size: change.size,
    label: change.name,
    detail: change.toVersion,
    kind: 'mod'
  })
  if (change.size && fs.statSync(staged).size !== change.size) {
    throw new Error(`The download of ${change.name} has an unexpected size.`)
  }
  const parsed = parseJar(staged, loader)
  if (parsed.broken) {
    throw new Error(`The download of ${change.name} is not a valid mod: ${parsed.broken}`)
  }
  return { staged, fileName }
}

/**
 * Replaces one installed jar in place, in an order that never leaves two jars
 * of the same mod in `mods/`: download to the staging folder → verify size,
 * SHA-1 and mod id → move the old jar to the trash → rename the new one in →
 * check the folder. Any failure rolls back to the exact previous state.
 */
async function replaceInstalledFile(
  targetRoot: string,
  journal: JournalEntry,
  change: ModChange,
  loader: Instance['loader']
): Promise<void> {
  const relPath = change.relPath as string
  const oldPath = safeRel(targetRoot, relPath)
  const previousId = modIdOf(oldPath, loader)
  const { staged, fileName } = await downloadStaged(targetRoot, journal, change, loader)
  const downloadedId = modIdOf(staged, loader)
  if (previousId && downloadedId && previousId !== downloadedId) {
    fs.rmSync(staged, { force: true })
    throw new Error(
      `${change.name} was not replaced: the downloaded jar belongs to ${downloadedId}, not ${previousId}.`
    )
  }
  const moved = moveToTrash(targetRoot, journal.id, relPath)
  if (moved) journal.moved.push({ from: relPath, to: path.relative(targetRoot, moved).replace(/\\/g, '/') })
  try {
    ensureDir(path.dirname(oldPath))
    // A rename inside the instance is atomic and never leaves a `.part` file
    // in `mods/`, which the folder scan used to count as a second copy.
    fs.renameSync(staged, oldPath)
    fs.accessSync(oldPath)
  } catch (error) {
    fs.rmSync(staged, { force: true })
    rollbackReplacement(targetRoot, journal, change, relPath)
    throw error
  }
  mainLog.info(`Replaced ${relPath} with ${fileName} (${change.toVersion ?? 'a newer build'})`)
}

/**
 * Post-verification after every review: the folder must not hold two jars of
 * the same mod. A leftover (the old file a failed install left behind, or a
 * copy saved under another name) moves to the trash and is reported; the
 * newest build always stays.
 */
async function removeLeftoverCopies(
  instance: Instance,
  instanceId: string,
  targetRoot: string,
  journal: JournalEntry,
  report: ModToolReport
): Promise<void> {
  const leftovers = await findLeftoverCopies(instance, targetRoot)
  if (!leftovers.length) return
  mainLog.warn(`Found ${leftovers.length} leftover copy(ies) in ${instance.name}; resolving them`)
  for (const entry of leftovers) {
    try {
      const moved = moveToTrash(targetRoot, journal.id, entry.relPath)
      if (!moved) continue
      journal.moved.push({ from: entry.relPath, to: path.relative(targetRoot, moved).replace(/\\/g, '/') })
      const items = await listContent(instanceId, 'mod')
      const row = items.find((item) => item.relPath === entry.relPath)
      if (row) {
        journal.content?.push({ ...row })
        await deleteContentEntry(instanceId, row.key)
      }
      report.removed.push({
        fileName: entry.fileName,
        name: entry.fileName,
        detail: `Leftover copy; ${entry.kept} is kept.`
      })
      mainLog.info(`Moved the leftover ${entry.relPath} to the trash (${entry.kept} is kept)`)
    } catch (error) {
      mainLog.warn(`Could not move the leftover ${entry.relPath} to the trash`, error)
    }
  }
}

/**
 * Cleans what an interrupted operation leaves behind: staging folders from a
 * crash and journals whose files are no longer in the trash. Nothing can be
 * restored from those, so the history row stops offering Undo instead of
 * failing at the end and deleting the only copy left.
 */
export function cleanupModToolsState(instanceId: string): void {
  const root = instanceRoot(instanceId)
  const staging = path.join(root, STAGING_DIR)
  try {
    for (const name of fs.readdirSync(staging)) {
      const dir = path.join(staging, name)
      try {
        if (Date.now() - fs.statSync(dir).mtimeMs > STAGING_MAX_AGE_MS) {
          fs.rmSync(dir, { recursive: true, force: true })
          mainLog.info(`Removed the abandoned staging folder ${name}`)
        }
      } catch {
        // a folder removed by another call is simply gone
      }
    }
  } catch {
    // no staging folder: nothing to clean
  }

  const journalDir = path.join(root, JOURNAL_DIR)
  let files: string[]
  try {
    files = fs.readdirSync(journalDir).filter((name) => name.endsWith('.json'))
  } catch {
    return
  }
  const manifest = readManifest(root, instanceId)
  let changed = false
  for (const name of files) {
    const id = name.replace(/\.json$/, '')
    const entry = readJournal(root, id)
    if (!entry) {
      fs.rmSync(path.join(journalDir, name), { force: true })
      continue
    }
    if (!entry.moved.length) continue
    const restorable = entry.moved.some((move) => fs.existsSync(safeRel(root, move.to)))
    if (restorable) continue
    fs.rmSync(path.join(journalDir, name), { force: true })
    removeTrash(root, id)
    const index = manifest.history.findIndex((item) => item.id === id)
    if (index >= 0 && manifest.history[index].canUndo) {
      manifest.history[index] = { ...manifest.history[index], canUndo: false }
      changed = true
    }
    mainLog.warn(`Operation ${id} has no files left in the trash; Undo was disabled for it`)
  }
  if (changed) writeManifest(root, manifest)
}

/** Best-effort file name for a change that only carries a URL. */
function fileNameFromUrl(url: string): string {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop()
    return last ? decodeURIComponent(last) : 'mod.jar'
  } catch {
    return 'mod.jar'
  }
}

function extractOverride(
  change: ModChange,
  plan: ModPlan,
  targetRoot: string,
  journal: JournalEntry
): void {
  const archive = plan.target?.archivePath
  const relPath = change.relPath
  if (!archive || !relPath || !fs.existsSync(archive)) throw new Error('The pack archive is no longer available.')
  const zip = new AdmZip(archive)
  const entry = zip.getEntry(`overrides/${relPath}`) ?? zip.getEntry(`client-overrides/${relPath}`)
  if (!entry) throw new Error('The file is missing from the pack archive.')
  const dest = safeRel(targetRoot, relPath)
  ensureDir(path.dirname(dest))
  const tmp = `${dest}.part`
  fs.writeFileSync(tmp, entry.getData())
  fs.renameSync(tmp, dest)
  journal.created.push(relPath.replace(/\\/g, '/'))
}

function copyFolders(root: string, targetRoot: string, target: ModPlanTarget): void {
  const folders: [string[] | undefined, string][] = [
    [target.copyWorlds ? ['saves'] : undefined, 'saves'],
    [target.copyConfig ? ['config', 'options.txt', 'servers.dat'] : undefined, 'config'],
    [target.copyResourcepacks ? ['resourcepacks'] : undefined, 'resourcepacks'],
    [target.copyShaders ? ['shaderpacks'] : undefined, 'shaderpacks']
  ]
  for (const [names] of folders) {
    for (const name of names ?? []) {
      const source = path.join(root, name)
      if (!fs.existsSync(source)) continue
      try {
        fs.cpSync(source, path.join(targetRoot, name), { recursive: true, force: true })
      } catch (error) {
        mainLog.warn(`Could not copy ${name} to the new instance`, error)
      }
    }
  }
}

export async function undoModTools(instanceId: string, reportId: string): Promise<ModToolReport> {
  const root = instanceRoot(instanceId)
  const entry = readJournal(root, reportId)
  if (!entry) throw new Error('There is nothing to undo for this operation.')
  const taskId = crypto.randomUUID()
  const controller = new AbortController()
  tasks.set(taskId, controller)
  try {
    progress(taskId, instanceId, 'undo', { stage: 'undo', current: 0, total: 1, detail: 'Restoring files...' })
    if (entry.targetInstanceId) {
      const created = getInstance(entry.targetInstanceId)
      if (created) await deleteInstance(entry.targetInstanceId)
    }
    const result = undoJournal(root, entry)
    if (result.restored < entry.moved.length) {
      // A file that could not be restored is still the only copy in the trash,
      // so the trash is kept and the report keeps its Undo button.
      invalidateUpdateCheck(instanceId)
      invalidateRecentScan(instanceId)
      throw new Error(
        'Some files could not be restored. They are still in the instance trash; close the game and try again.'
      )
    }
    // The jars are back; the index has to follow or the tab keeps the build
    // that was just reverted.
    if (entry.content?.length) restoreContentRows(instanceId, entry.content)
    removeTrash(root, reportId)
    invalidateUpdateCheck(instanceId)
    invalidateRecentScan(instanceId)
    const manifest = readManifest(root, instanceId)
    writeManifest(root, {
      ...manifest,
      history: manifest.history.map((item) => (item.id === reportId ? { ...item, canUndo: false } : item))
    })
    const report: ModToolReport = {
      id: crypto.randomUUID(),
      planId: reportId,
      instanceId,
      action: (entry.action as ModToolAction) ?? 'clean',
      appliedAt: Date.now(),
      removed: [],
      updated: [],
      added: [],
      replaced: [],
      skipped: [],
      failed: [],
      unresolved: [],
      canUndo: false
    }
    report.added.push({
      fileName: `${result.restored} file(s)`,
      detail: `${result.restored} restored from the trash, ${result.removed} new file(s) removed.`
    })
    finish(taskId, instanceId, 'undo', 'The previous mod set was restored.')
    return report
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Undo failed'
    finish(taskId, instanceId, 'undo', message, true)
    throw error
  } finally {
    tasks.delete(taskId)
  }
}

export function modToolHistory(instanceId: string): ModToolHistoryEntry[] {
  const instance = requireInstance(instanceId)
  const manifest = readManifest(instanceRoot(instanceId), instanceId)
  return manifest.history.map((report) => ({
    id: report.id,
    action: report.action,
    at: report.appliedAt,
    summary: `${report.removed.length} removed, ${report.updated.length} updated, ${report.added.length} added`,
    canUndo: report.canUndo
  }))
}

/** Enables or disables one mod by renaming its jar, like the Mods tab always has. */
export function setModEnabled(instanceId: string, relPath: string, enabled: boolean): void {
  const instance = requireInstance(instanceId)
  if (isRunning(instanceId)) throw new Error('Stop the game before changing mods.')
  const root = instanceRoot(instanceId)
  const safe = safeRel(root, relPath)
  const disabled = `${safe}.disabled`
  if (enabled) {
    if (!fs.existsSync(disabled)) throw new Error('This mod is already enabled or its file is missing.')
    fs.renameSync(disabled, safe)
  } else {
    if (!fs.existsSync(safe)) throw new Error('This mod is already disabled or its file is missing.')
    fs.renameSync(safe, disabled)
  }
  legacyToggleContent(instanceId, relPath, enabled)
  invalidateUpdateCheck(instanceId)
  mainLog.info(`Mod tools: ${enabled ? 'enabled' : 'disabled'} ${relPath} in ${instance.name}`)
}

/**
 * The content index stores the same jar under a different key. Keeping it in
 * sync avoids showing the file twice in the old views.
 */
function legacyToggleContent(instanceId: string, relPath: string, enabled: boolean): void {
  try {
    const key = `local:mods:${path.basename(relPath)}`
    toggleContent(instanceId, key, enabled)
  } catch (error) {
    mainLog.warn('Could not update the content index for the toggled mod', error)
  }
}

export function clearModToolsCache(): void {
  clearModToolCaches()
  mainLog.info('Mod tools caches cleared')
}
