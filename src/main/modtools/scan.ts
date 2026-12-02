import type {
  AppSettings,
  Instance,
  ModDiagnosis,
  ModDependency,
  ModFileInfo,
  ModFlag,
  ModHealthCategory,
  ModHealthIssue,
  ModScanResult,
  ModScanSummary,
  ModSource
} from '../../shared/types'
import { mainLog } from '../logger'
import { getContentFile, getContentFiles, findCompatibleFile, projectLogo } from '../providers'
import { pool } from '../net'
import { Worker } from 'node:worker_threads'
import { getCachedHash, hashKey, setCachedHash, cachedApi } from './cache'
import { identifyFiles } from './identify'
import { storeIcon } from './iconCache'
import { readManifest, writeManifest } from './manifest'
import { rememberScan } from './recent'
import { channelAllows, compareVersions, fileMatchesTarget, loaderAccepts, mcCompatibility } from './versions'
import type { ScannedFile } from './scanWorker'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Reads the whole mods folder once and produces the model both features use:
 * metadata, identity, duplicates, updates, compatibility and the health score.
 *
 * The expensive half — opening 70 jars, reading their manifests and hashing
 * them — runs in a worker thread. The main process only coordinates: it never
 * parses a zip or hashes a jar, so the window keeps answering while a check
 * runs.
 */

export interface ScanProgress {
  stage: string
  current: number
  total: number
  detail?: string
}

/** Rows the Mods tab can paint before the whole check finishes. */
export interface ScanPartial {
  phase: 'local' | 'updates'
  files: ModFileInfo[]
  done: number
  total: number
  /** relPaths whose newest build is already resolved. */
  checked: string[]
}

/** How many provider file listings are allowed to run at the same time. */
const UPDATE_CONCURRENCY = 6

/**
 * The dialog shows a Cancel button that aborts a task, but the scan never read
 * that signal: the work ran to the end and the click did nothing. Every phase
 * checks it now, so cancelling stops hashing and the provider calls.
 */
function abortIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Cancelled')
}

const MOD_PATTERN = /\.jar(\.disabled)?$/i

/** Milliseconds between progress reports while the folder is read. */
const PROGRESS_MS = 200

/** The compiled worker sits next to the bundled main entry. */
function workerFile(): string | null {
  if (typeof __dirname !== 'string') return null
  const candidates = [
    path.join(__dirname, 'modtools', 'scanWorker.js'),
    path.join(__dirname, 'scanWorker.js')
  ]
  return candidates.find((entry) => fs.existsSync(entry)) ?? null
}

interface WorkerScan {
  files: ScannedFile[]
  /** False when the worker could not be used; the caller reads inline. */
  ok: boolean
}

/**
 * Asks the worker for every jar. Each file arrives on its own so the caller
 * can paint while the rest is read. A worker problem (missing bundle, crash)
 * returns `ok: false` and the caller falls back to reading here.
 */
function scanWithWorker(
  modsDir: string,
  loader: Instance['loader'],
  onProgress?: (info: ScanProgress) => void,
  signal?: AbortSignal
): Promise<WorkerScan> {
  const file = workerFile()
  if (!file) return Promise.resolve({ files: [], ok: false })
  return new Promise<WorkerScan>((resolve) => {
    const files: ScannedFile[] = []
    let settled = false
    let worker: Worker | null = null
    const onAbort = (): void => finish({ files: [], ok: false })
    const finish = (result: WorkerScan): void => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      void worker?.terminate().catch(() => undefined)
      resolve(result)
    }
    try {
      worker = new Worker(file)
    } catch (error) {
      mainLog.warn('The scan worker could not start; reading jars in the main process', error)
      resolve({ files: [], ok: false })
      return
    }
    worker.on('message', (message: { type: string; file?: ScannedFile; done?: number; total?: number; detail?: string; error?: string }) => {
      if (message.type === 'file' && message.file) {
        files.push(message.file)
        return
      }
      if (message.type === 'progress') {
        onProgress?.({
          stage: 'scan',
          current: message.done ?? 0,
          total: Math.max(1, message.total ?? 0),
          detail: message.detail
        })
        return
      }
      if (message.type === 'done') finish({ files, ok: true })
      if (message.type === 'error') {
        mainLog.warn(`The scan worker failed: ${message.error ?? 'unknown error'}`)
        finish({ files: [], ok: false })
      }
    })
    worker.on('error', (error) => {
      mainLog.warn('The scan worker crashed; reading jars in the main process', error)
      finish({ files: [], ok: false })
    })
    worker.on('exit', () => finish({ files, ok: files.length > 0 }))
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.postMessage({ id: 1, op: 'parse', modsDir, loader })
  })
}

/** Reads the folder in the main process; only used if the worker is missing. */
async function scanInline(
  names: string[],
  modsDir: string,
  loader: Instance['loader'],
  onProgress?: (info: ScanProgress) => void,
  signal?: AbortSignal
): Promise<ScannedFile[]> {
  const { computeHashes, parseJar } = await import('./jar')
  const files: ScannedFile[] = []
  let lastReport = Date.now()
  for (let index = 0; index < names.length; index += 1) {
    abortIfCancelled(signal)
    const fileName = names[index]
    const full = path.join(modsDir, fileName)
    let stat: fs.Stats | null = null
    try {
      stat = fs.statSync(full)
    } catch {
      continue
    }
    const parsed = parseJar(full, loader)
    files.push({
      relPath: path.join('mods', fileName).replace(/\\/g, '/'),
      fileName,
      enabled: !fileName.endsWith('.disabled'),
      sizeBytes: stat.size,
      modified: stat.mtimeMs,
      meta: parsed.meta,
      icon: parsed.icon ? { bytes: parsed.icon.bytes, ext: parsed.icon.ext } : undefined,
      hashes: computeHashes(full),
      broken: parsed.broken
    })
    if (Date.now() - lastReport >= PROGRESS_MS) {
      lastReport = Date.now()
      onProgress?.({
        stage: 'scan',
        current: index + 1,
        total: Math.max(1, names.length),
        detail: `Reading mod files (${index + 1}/${names.length})...`
      })
    }
    await new Promise((resolve) => setImmediate(resolve))
  }
  return files
}

export async function scanInstanceMods(
  instance: Instance,
  root: string,
  settings: AppSettings,
  onProgress?: (info: ScanProgress) => void,
  onFiles?: (partial: ScanPartial) => void,
  signal?: AbortSignal
): Promise<ModScanResult> {
  const modsDir = path.join(root, 'mods')
  const warnings: string[] = []
  let names: string[] = []
  try {
    names = fs
      .readdirSync(modsDir)
      .filter((name) => MOD_PATTERN.test(name) && !name.endsWith('.part') && !name.startsWith('.'))
  } catch {
    warnings.push('This instance has no mods folder yet.')
  }
  names.sort((a, b) => a.localeCompare(b))
  abortIfCancelled(signal)

  onProgress?.({ stage: 'scan', current: 0, total: Math.max(1, names.length), detail: 'Reading mod files...' })

  const files: ModFileInfo[] = []
  const manifests = readManifest(root, instance.id)

  if (names.length) {
    const worker = await scanWithWorker(modsDir, instance.loader, onProgress, signal)
    abortIfCancelled(signal)
    const scanned = worker.ok ? worker.files : await scanInline(names, modsDir, instance.loader, onProgress, signal)
    for (const entry of scanned) {
      const full = path.join(root, entry.relPath)
      const cached = getCachedHash(hashKey(full, entry.sizeBytes, entry.modified))
      if (entry.hashes) {
        setCachedHash(hashKey(full, entry.sizeBytes, entry.modified), { ...entry.hashes, size: entry.sizeBytes })
      }
      files.push({
        relPath: entry.relPath,
        fileName: entry.fileName,
        enabled: entry.enabled,
        sizeBytes: entry.sizeBytes,
        modified: entry.modified,
        meta: entry.meta,
        iconUrl: entry.icon ? storeIcon(entry.icon.bytes) : undefined,
        broken: entry.broken,
        hashes: entry.hashes ?? cached,
        copyCount: 1,
        missing: [],
        conflicts: [],
        flags: []
      })
    }
  }

  // Sources already in the manifest are instant; hashing and the network are
  // not. Emit what the disk says right now so the table never waits on them.
  for (const file of files) {
    if (!file.source) file.source = manifests.mods[file.relPath]?.source
  }
  let lastEmit = 0
  const emitPartial = (phase: ScanPartial['phase'], done: number, total: number, checked: string[]): void => {
    if (!onFiles) return
    // Ten updates per second at most: each one repaints the table.
    const now = Date.now()
    if (now - lastEmit < 100) return
    lastEmit = now
    try {
      // The arrays are read-only for the listener, so no copy is made.
      onFiles({ phase, done, total, checked, files })
    } catch (error) {
      mainLog.warn('Could not stream the mod scan', error)
    }
  }
  // Rebuilt every time it is read: identification below can add sources, and a
  // list taken once left those new sources out of the update check.
  const identifiableFiles = (): ModFileInfo[] =>
    files.filter(
      (file) => file.source?.provider && file.source.projectId && file.source.confidence !== 'none'
    )
  let identifiable = identifiableFiles()
  lastEmit = 0
  emitPartial('local', 0, identifiable.length, [])

  abortIfCancelled(signal)

  // Online identity: hashes first, then id/name with an explicit confidence.
  const unknown = files.filter((file) => !manifests.mods[file.relPath]?.source?.provider)
  if (unknown.length) {
    onProgress?.({ stage: 'identify', current: 0, total: unknown.length, detail: 'Looking mods up online...' })
    try {
      const sources = await identifyFiles(
        unknown.map((file) => ({
          relPath: file.relPath,
          fileName: file.fileName,
          name: file.meta.name ?? file.meta.modId ?? file.fileName,
          modId: file.meta.modId,
          sha1: file.hashes?.sha1,
          sha512: file.hashes?.sha512,
          murmur2: file.hashes?.murmur2
        })),
        instance.mcVersion,
        instance.loader,
        (done, total) =>
          onProgress?.({
            stage: 'identify',
            current: done,
            total: Math.max(1, total),
            detail: `Looking mods up online (${done}/${total})...`
          }),
        signal
      )
      for (const file of files) {
        const source = sources.get(file.relPath)
        if (source) file.source = source
      }
    } catch (error) {
      // A cancelled scan is not a lookup failure: it must reach the caller.
      abortIfCancelled(signal)
      warnings.push(
        `Online lookup failed: ${error instanceof Error ? error.message : 'unknown error'}. Local data only.`
      )
    }
  }
  abortIfCancelled(signal)
  for (const file of files) {
    if (!file.source) file.source = manifests.mods[file.relPath]?.source
  }

  // A jar without an icon of its own gets the project logo, so the generated
  // letter stays the last resort instead of the first answer.
  const iconless = files.filter(
    (file) => !file.iconUrl && file.source?.provider && file.source.projectId && file.source.confidence !== 'none'
  )
  if (iconless.length) {
    await pool(iconless.slice(0, 24), 3, async (file) => {
      const source = file.source
      if (!source?.provider || !source.projectId) return
      try {
        const logo = await projectLogo(source.provider, source.projectId)
        if (logo) file.iconUrl = logo
      } catch (error) {
        mainLog.warn(`Could not use the project logo for ${file.fileName}`, error)
      }
    })
  }

  // Identification may have found more sources, so the first paint is repeated
  // with the real list of mods that have somewhere to check. The list has to
  // be rebuilt here: mods identified just now used to be skipped entirely.
  identifiable = identifiableFiles()
  lastEmit = 0
  emitPartial('local', identifiable.length, identifiable.length, [])

  // Newer builds, respecting the release channel. Bounded concurrency keeps a
  // 200-mod folder from opening 200 sockets, and every answer is streamed.
  if (settings.modtoolsCheckUpdates && identifiable.length) {
    const checked = new Set<string>()
    let lastStream = 0
    const flush = (): void => {
      lastStream = Date.now()
      emitPartial('updates', checked.size, identifiable.length, [...checked])
    }
    await pool(identifiable, UPDATE_CONCURRENCY, async (file) => {
      // Returning instead of throwing: the other workers in the batch would
      // leave an unhandled rejection behind, and the check after the pool stops
      // the scan anyway.
      if (signal?.aborted) return
      const source = file.source as ModSource
      try {
        file.latest = await latestBuild(source, instance.mcVersion, instance.loader, settings.modtoolsChannel)
      } catch (error) {
        mainLog.warn(`Could not check updates for ${file.fileName}`, error)
      }
      checked.add(file.relPath)
      onProgress?.({
        stage: 'updates',
        current: checked.size,
        total: Math.max(1, identifiable.length),
        detail: `Checking builds (${checked.size}/${identifiable.length})...`
      })
      // Every flush copies the whole list to the renderer: on a big folder a
      // faster drip was pure IPC traffic and memory churn.
      if (Date.now() - lastStream > 800) flush()
    })
    flush()
  }
  abortIfCancelled(signal)

  markDuplicates(files)
  logIdentityDiscrepancies(files)
  markCompatibility(files, instance)
  markDependencies(files)

  for (const file of files) {
    file.flags = flagsFor(file)
  }

  const summary = summarizeMods(files)

  // Persist what was learned so the next scan skips the network.
  const mods = { ...manifests.mods }
  for (const file of files) {
    const previous = mods[file.relPath]
    mods[file.relPath] = {
      size: file.sizeBytes,
      mtimeMs: file.modified,
      sha1: file.hashes?.sha1,
      sha512: file.hashes?.sha512,
      murmur2: file.hashes?.murmur2,
      meta: file.meta,
      source: file.source,
      userModified: previous?.userModified
    }
  }
  for (const relPath of Object.keys(mods)) {
    if (!files.some((file) => file.relPath === relPath)) delete mods[relPath]
  }
  writeManifest(root, { ...manifests, mods })

  mainLog.info(
    `Mod scan for ${instance.name}: ${summary.total} mods, ${summary.duplicates} duplicates, ${summary.outdated} outdated, ${summary.incompatible} incompatible, ${summary.unknown} unknown, health ${summary.health ?? '—'}`
  )
  mainLog.info(
    `Health buckets for ${instance.name}: ${HEALTH_ORDER.map((category) => `${category}=${summary.categories[category]}`).join(', ')}`
  )

  const checkedLatest = Boolean(settings.modtoolsCheckUpdates && identifiable.length)
  rememberScan(
    instance.id,
    {
      instanceId: instance.id,
      mcVersion: instance.mcVersion,
      loader: instance.loader,
      files,
      summary,
      warnings,
      origin: instance.modpack
        ? {
            provider: instance.modpack.provider,
            projectId: instance.modpack.projectId,
            versionId: instance.modpack.versionId,
            packVersion: instance.modpack.packVersion,
            name: instance.modpack.name,
            importedAt: instance.modpack.importedAt
          }
        : null,
      scannedAt: Date.now()
    },
    checkedLatest
  )

  return {
    instanceId: instance.id,
    mcVersion: instance.mcVersion,
    loader: instance.loader,
    files,
    summary,
    warnings,
    origin: instance.modpack
      ? {
          provider: instance.modpack.provider,
          projectId: instance.modpack.projectId,
          versionId: instance.modpack.versionId,
          packVersion: instance.modpack.packVersion,
          name: instance.modpack.name,
          importedAt: instance.modpack.importedAt
        }
      : null,
    scannedAt: Date.now()
  }
}

/**
 * A local-only read of the mods folder, used to verify a replacement. It never
 * asks a provider, so it works offline and cannot block the main process. It
 * returns the redundant copies still in `mods/`, never the kept build and
 * never a disabled, broken or local file.
 */
export async function findLeftoverCopies(
  instance: Instance,
  root: string
): Promise<{ relPath: string; fileName: string; kept: string }[]> {
  const modsDir = path.join(root, 'mods')
  let names: string[]
  try {
    names = fs.readdirSync(modsDir).filter((name) => MOD_PATTERN.test(name) && !name.startsWith('.'))
  } catch {
    return []
  }
  if (names.length < 2) return []
  const worker = await scanWithWorker(modsDir, instance.loader)
  const scanned = worker.ok ? worker.files : await scanInline(names, modsDir, instance.loader)
  const files: ModFileInfo[] = scanned.map((entry) => ({
    relPath: entry.relPath,
    fileName: entry.fileName,
    enabled: entry.enabled,
    sizeBytes: entry.sizeBytes,
    modified: entry.modified,
    meta: entry.meta,
    broken: entry.broken,
    hashes: entry.hashes,
    copyCount: 1,
    missing: [],
    conflicts: [],
    flags: []
  }))
  markDuplicates(files)
  return files
    .filter((file) => Boolean(file.duplicateOf) && file.enabled && !file.broken)
    .map((file) => ({ relPath: file.relPath, fileName: file.fileName, kept: file.duplicateOf as string }))
}

/** Flags shared by the scan and the Mods tab so both always agree. */
export function flagsFor(file: ModFileInfo): ModFlag[] {
  const flags: ModFlag[] = []
  if (file.broken) flags.push('broken')
  if (file.duplicateOf) flags.push('duplicate')
  if (file.disabledCopyOf) flags.push('disabled')
  if (file.compatibility === 'incompatible') flags.push('incompatible')
  if (file.conflicts.length) flags.push('conflict')
  const outdated = isOutdated(file)
  if (outdated) flags.push('outdated')
  if (file.source?.confidence === 'none' || !file.source) flags.push('local')
  const problems = flags.filter((flag) => ['broken', 'duplicate', 'incompatible', 'conflict', 'outdated'].includes(flag))
  if (!problems.length && !file.disabledCopyOf) flags.push('up-to-date')
  return [...new Set(flags)]
}

/**
 * Outdated is decided by identity, not by comparing version names: the same
 * build (version id or SHA-1) is up to date even when its display name is
 * "[1.21.1] Fabric API 0.116.18+1.21.1" and the provider calls it something
 * else. That string comparison was flagging every installed mod as outdated.
 */
export function isOutdated(file: ModFileInfo): boolean {
  if (!file.latest) return false
  if (file.source?.versionId && file.latest.versionId === file.source.versionId) return false
  if (file.hashes?.sha1 && file.latest.sha1 && file.latest.sha1.toLowerCase() === file.hashes.sha1.toLowerCase()) {
    return false
  }
  // Without any identity at all there is nothing to compare safely.
  if (!file.source?.versionId && !file.latest.sha1) return false
  return true
}

async function latestBuild(
  source: ModSource,
  mcVersion: string,
  loader: Instance['loader'],
  channel: AppSettings['modtoolsChannel']
): Promise<ModFileInfo['latest']> {
  const key = `mod-files:${source.provider}:${source.projectId}:${mcVersion}:${loader}:${channel}`
  const files = await cachedApi(key, () => getContentFiles(source.provider, source.projectId, mcVersion, loader))
  const compatible = files
    .filter((file) => fileMatchesTarget(file.gameVersions, file.loaders, mcVersion, loader))
    .filter((file) => channelAllows(channel, file.releaseType))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  // The installed build may still be the newest one even when its version name
  // does not look like the provider's.
  const installed = source.versionId ? files.find((file) => file.id === source.versionId) : undefined
  const best = compatible[0] ?? installed
  if (!best) return undefined
  if (installed && compatible[0] && new Date(installed.date).getTime() >= new Date(best.date).getTime()) {
    return {
      provider: source.provider,
      projectId: source.projectId,
      versionId: installed.id,
      versionName: installed.name || installed.fileName,
      fileName: installed.fileName,
      releaseType: installed.releaseType,
      date: installed.date,
      sha1: installed.sha1,
      size: installed.size,
      changelog: installed.changelog
    }
  }
  return {
    provider: source.provider,
    projectId: source.projectId,
    versionId: best.id,
    versionName: best.name || best.fileName,
    fileName: best.fileName,
    releaseType: best.releaseType,
    date: best.date,
    sha1: best.sha1,
    size: best.size,
    changelog: best.changelog
  }
}

/**
 * The same mod is often saved twice with different separators — 0.167.0-26.3
 * and 0.167.0+26.3 — so copies are grouped by the file name without its
 * version, not by the raw name.
 */
function fileFamily(fileName: string): string {
  const base = fileName.replace(/\.jar(\.disabled)?$/i, '').toLowerCase()
  const cut = base.search(/[-_+ ]v?\d/)
  return (cut > 0 ? base.slice(0, cut) : base).replace(/[-_+ ]+$/, '') || base
}

/**
 * The second opinion: the provider matched a jar by hash, and the jar declares
 * a mod id. When one provider project is installed as two different mod ids,
 * the metadata and the API disagree, so the case is logged and the two jars
 * stay separate mods instead of being merged into one.
 */
function logIdentityDiscrepancies(files: ModFileInfo[]): void {
  const byProject = new Map<string, Set<string>>()
  for (const file of files) {
    const project = file.source?.projectId
    const id = file.meta.modId?.trim().toLowerCase()
    if (!project || !file.source?.provider || !id) continue
    const key = `${file.source.provider}:${project}`
    const ids = byProject.get(key) ?? new Set<string>()
    ids.add(id)
    byProject.set(key, ids)
  }
  for (const [key, ids] of byProject) {
    if (ids.size < 2) continue
    mainLog.warn(
      `The provider project ${key} is installed as ${[...ids].join(', ')}; the API and the jars disagree, so they are kept as separate mods`
    )
  }
}

/** How the launcher recognises a mod: its own id plus the loader it was built for. */
export interface ModIdentity {
  /** Lowercased mod id declared inside the jar, when it declares one. */
  modId?: string
  /** Loader tags the jar declares, used by the technical detail. */
  loaders: string[]
  /** Stable key used to group copies: `m:<id>`, or `f:<family>` without metadata. */
  key: string
}

export function modIdentity(file: ModFileInfo): ModIdentity {
  const modId = file.meta.modId?.trim().toLowerCase() || undefined
  const loaders = [...new Set(file.meta.loaders.map((loader) => loader.toLowerCase()))].sort()
  return { modId, loaders, key: modId ? `m:${modId}` : `f:${fileFamily(file.fileName)}` }
}

/**
 * Two jars are the same mod when they declare the same mod id, or when their
 * bytes are identical (an exact copy). The provider project is not an identity:
 * the same jar can be matched by CurseForge or by Modrinth depending on which
 * hash answered first, and that is how the installer wrote a second copy next
 * to the one it was replacing.
 *
 * A jar with no metadata falls back to its file name without the version, so
 * `0.167.0-26.3` and `0.167.0+26.3` still pair. Those loose files only join
 * a family that holds a single mod id; with two ids they are left alone.
 */
export function duplicateGroups(files: ModFileInfo[]): ModFileInfo[][] {
  const parent = new Map<ModFileInfo, ModFileInfo>()
  const find = (file: ModFileInfo): ModFileInfo => {
    let current = file
    let root = parent.get(current) ?? current
    while (root !== current) {
      current = root
      root = parent.get(current) ?? current
    }
    return root
  }
  const union = (a: ModFileInfo, b: ModFileInfo): void => {
    const rootA = find(a)
    const rootB = find(b)
    if (rootA !== rootB) parent.set(rootB, rootA)
  }

  const byKey = new Map<string, ModFileInfo>()
  for (const file of files) {
    parent.set(file, file)
    // Both keys are added for every file: the family pairs the dirty
    // spellings of one build, and the id pairs copies saved under another
    // name. `splitByIdentity` then keeps different ids apart.
    const keys = [`f:${fileFamily(file.fileName)}`]
    const modId = modIdentity(file).modId
    if (modId) keys.push(`m:${modId}`)
    const hash = file.hashes?.sha1?.toLowerCase() ?? file.hashes?.sha512?.toLowerCase()
    if (hash) keys.push(`h:${hash}`)
    for (const key of keys) {
      const seen = byKey.get(key)
      if (seen) union(seen, file)
      else byKey.set(key, file)
    }
  }

  const groups = new Map<ModFileInfo, ModFileInfo[]>()
  for (const file of files) {
    const root = find(file)
    const list = groups.get(root) ?? []
    list.push(file)
    groups.set(root, list)
  }
  const result: ModFileInfo[][] = []
  for (const list of groups.values()) result.push(...splitByIdentity(list))
  return result
}

/**
 * Splits one family by the mod id it declares. Two ids mean two different
 * mods, and a jar without metadata is never attached to one of them by a
 * shared file-name prefix: that false duplicate could delete a real mod.
 */
function splitByIdentity(list: ModFileInfo[]): ModFileInfo[][] {
  const identified = list.filter((file) => file.meta.modId)
  const loose = list.filter((file) => !file.meta.modId)
  if (!identified.length) return [list]
  const buckets = new Map<string, ModFileInfo[]>()
  for (const file of identified) {
    const id = file.meta.modId?.toLowerCase() ?? ''
    const bucket = buckets.get(id) ?? []
    bucket.push(file)
    buckets.set(id, bucket)
  }
  if (buckets.size === 1) {
    // The family holds a single id, so the jar without metadata is its copy.
    const only = [...buckets.values()][0]
    only.push(...loose)
    return [only]
  }
  return [...buckets.values(), ...loose.map((file) => [file])]
}

function markDuplicates(files: ModFileInfo[]): void {
  for (const group of duplicateGroups(files)) flagDuplicates(group)
}

function flagDuplicates(list: ModFileInfo[]): void {
  if (list.length < 2) return
  const enabled = list.filter((file) => file.enabled)
  const disabled = list.filter((file) => !file.enabled)
  if (enabled.length && disabled.length) {
    // A `.jar.disabled` next to its active jar is a deliberate copy of the
    // mod: it is reported as a disabled copy, never as a duplicate, so Clean
    // cannot delete a mod the user switched off.
    const keeper = pickKeeper(enabled)
    keeper.copyCount = list.length
    for (const file of disabled) {
      file.disabledCopyOf = keeper.fileName
      file.copyCount = list.length
    }
    flagDuplicates(enabled)
    flagDuplicates(disabled)
    return
  }
  const keeper = pickKeeper(list)
  keeper.copyCount = list.length
  for (const file of list) {
    if (file === keeper) continue
    file.duplicateOf = keeper.fileName
    file.copyCount = list.length
  }
}

/** Newest build wins, an enabled copy wins a tie, then the newest file. */
function pickKeeper(list: ModFileInfo[]): ModFileInfo {
  return [...list].sort((a, b) => {
    const byVersion = compareVersions(b.meta.version ?? '0', a.meta.version ?? '0')
    if (byVersion !== 0) return byVersion
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
    return b.modified - a.modified
  })[0]
}

function markCompatibility(files: ModFileInfo[], instance: Instance): void {
  for (const file of files) {
    if (!loaderAccepts(instance.loader, file.meta.loaders)) {
      file.compatibility = 'incompatible'
      file.mcEvidence = 'none'
      file.compatibilityDetail = `Built for ${file.meta.loaders.join('/')}, not for ${instance.loader}.`
      file.incompatible = file.compatibilityDetail
      continue
    }
    const verdict = mcCompatibility(instance.mcVersion, file.meta)
    file.compatibility = verdict.verdict
    file.mcEvidence = verdict.evidence
    file.compatibilityDetail = verdict.detail
    // Only a definite answer is an incompatibility; "unknown" stays visible
    // but is never preselected for removal.
    file.incompatible = verdict.verdict === 'incompatible' ? verdict.detail : undefined
  }
}

const BASE_IDS = new Set([
  'minecraft',
  'java',
  'fabricloader',
  'fabric-loader',
  'quilt_loader',
  'quilt-loader',
  'forge',
  'neoforge',
  'javafml',
  'lowcodefml',
  'mixinextras'
])

/**
 * Ids the launcher can consider installed: the mod itself, its `provides`
 * aliases and every jar it bundles in META-INF/jars. Missing dependencies that
 * are really nested jars (Fabric API's modules) were the second half of the bug.
 */
export function availableIds(files: ModFileInfo[]): Map<string, ModFileInfo> {
  const present = new Map<string, ModFileInfo>()
  for (const file of files) {
    const ids = [file.meta.modId, ...file.meta.provides]
    for (const nested of file.meta.nested ?? []) ids.push(nested.modId, ...nested.provides)
    for (const id of ids) {
      if (id) present.set(id.toLowerCase(), file)
    }
  }
  return present
}

function markDependencies(files: ModFileInfo[]): void {
  const present = availableIds(files)
  for (const file of files) {
    file.missing = []
    file.conflicts = []
    for (const dependency of file.meta.depends) {
      if (!dependency.modId) continue
      if (dependency.type !== 'required' || BASE_IDS.has(dependency.modId.toLowerCase())) continue
      if (present.has(dependency.modId.toLowerCase())) continue
      file.missing.push(dependency)
    }
    for (const broken of file.meta.breaks) {
      const target = present.get(broken.modId.toLowerCase())
      if (target) {
        file.conflicts.push({
          modId: broken.modId,
          reason: `${file.meta.name ?? file.fileName} declares it is incompatible with ${broken.modId}.`
        })
      }
    }
  }
}

/** Presentation order of the health buckets: problems first, then the rest. */
export const HEALTH_ORDER: ModHealthCategory[] = [
  'incompatible',
  'missing_deps',
  'broken',
  'duplicate',
  'outdated',
  'disabled',
  'unverified',
  'local',
  'healthy'
]

/**
 * Buckets that do not lower the score. A disabled copy is deliberate, so it is
 * listed in grey and never counted as a problem.
 */
export const HEALTH_OK: ModHealthCategory[] = ['healthy', 'local', 'disabled']

/**
 * Exactly one category per mod, in priority order. Real problems win over
 * "just outdated", a pin wins over an update nobody wants, and the default is
 * `healthy` so a mod can never fall outside every bucket.
 *
 * `unverified` is only "no information", so it is shown in grey and counted
 * separately; it never makes a mod look broken.
 */
export function classifyMod(file: ModFileInfo): ModHealthCategory {
  if (file.broken) return 'broken'
  if (file.duplicateOf) return 'duplicate'
  if (file.disabledCopyOf) return 'disabled'
  if (file.compatibility === 'incompatible') return 'incompatible'
  if (file.conflicts.length) return 'broken'
  if (file.missing.length) return 'missing_deps'
  if (file.flags.includes('outdated') || isOutdated(file)) return 'outdated'
  if (file.compatibility === 'unknown') return 'unverified'
  if (!file.source || file.source.confidence === 'none') return 'local'
  return 'healthy'
}

/** Human sentence for the "why is this not 100%?" list. */
export function healthReason(file: ModFileInfo, category: ModHealthCategory): string {
  switch (category) {
    case 'incompatible':
      return file.incompatible ?? file.compatibilityDetail ?? 'Incompatible with this instance.'
    case 'missing_deps':
      return `Missing ${file.missing.map((dependency) => dependency.modId).join(', ')}.`
    case 'broken':
      return file.broken ?? file.conflicts[0]?.reason ?? 'The jar could not be read or conflicts with another mod.'
    case 'duplicate':
      return `Duplicate of ${file.duplicateOf}.`
    case 'disabled':
      return `Disabled copy of ${file.disabledCopyOf}.`
    case 'outdated':
      return file.latest ? `Update available: ${file.latest.versionName}.` : 'A newer build is available.'
    case 'unverified':
      return 'No Minecraft version evidence in the jar.'
    case 'local':
      return 'Local file: not published on CurseForge or Modrinth.'
    default:
      return 'No problems found.'
  }
}

/**
 * Health = mods without problems / total. `categories` always sums to `total`:
 * a mismatch is a bug in classifyMod, so it is logged and repaired instead of
 * silently distorting the percentage (the old 3-of-4 = 75% display).
 */
export function summarizeMods(files: ModFileInfo[]): ModScanSummary {
  const categories = Object.fromEntries(HEALTH_ORDER.map((category) => [category, 0])) as Record<
    ModHealthCategory,
    number
  >
  const issues: ModHealthIssue[] = []
  for (const file of files) {
    const category = classifyMod(file)
    categories[category] += 1
    if (!HEALTH_OK.includes(category)) {
      issues.push({
        name: file.meta.name ?? file.fileName,
        fileName: file.fileName,
        category,
        reason: healthReason(file, category)
      })
    }
  }

  const counted = HEALTH_ORDER.reduce((total, category) => total + categories[category], 0)
  if (counted !== files.length) {
    // Never let a classification bug hide inside the percentage.
    mainLog.error(
      `Health invariant broken: ${counted} classified vs ${files.length} mods. ` +
        files
          .filter((file) => !HEALTH_ORDER.includes(classifyMod(file)))
          .map((file) => file.fileName)
          .join(', ')
    )
    const missing = files.length - counted
    if (missing > 0) {
      categories.unverified += missing
      mainLog.error(`${missing} mod(s) had no bucket and were counted as unverified.`)
    }
  }

  const withoutProblems = HEALTH_ORDER.filter((category) => HEALTH_OK.includes(category)).reduce(
    (total, category) => total + categories[category],
    0
  )
  const ordered = [...issues].sort((a, b) => {
    const rank = (category: ModHealthCategory): number => {
      const problem = ['incompatible', 'missing_deps', 'broken', 'duplicate']
      return problem.includes(category) ? 0 : category === 'outdated' ? 1 : 2
    }
    return rank(a.category) - rank(b.category) || a.name.localeCompare(b.name)
  })

  return {
    total: files.length,
    duplicates: files.filter((file) => file.duplicateOf).length,
    outdated: files.filter((file) => file.flags.includes('outdated') || isOutdated(file)).length,
    incompatible: files.filter((file) => file.compatibility === 'incompatible').length,
    broken: files.filter((file) => file.broken).length,
    missing: files.reduce((total, file) => total + file.missing.length, 0),
    conflicts: files.reduce((total, file) => total + file.conflicts.length, 0),
    local: files.filter((file) => !file.source || file.source.confidence === 'none').length,
    // UI badge: every mod without a problem, so local files count here.
    // `categories.healthy` stays the pure "published and fine" bucket.
    healthy: withoutProblems,
    unknown: files.filter((file) => file.compatibility === 'unknown').length,
    upToDate: files.filter((file) => file.flags.includes('up-to-date')).length,
    categories,
    issues: ordered,
    health: files.length ? Math.round((withoutProblems / files.length) * 100) : undefined
  }
}

/**
 * Everything the "Ver detalle técnico" view shows: why a verdict was reached,
 * where each dependency was found and which jars were read from inside the mod.
 */
export function diagnoseScan(scan: ModScanResult): ModDiagnosis {
  const present = availableIds(scan.files)
  return {
    instanceId: scan.instanceId,
    mcVersion: scan.mcVersion,
    loader: scan.loader,
    scannedAt: scan.scannedAt,
    summary: scan.summary,
    warnings: scan.warnings,
    mods: scan.files.map((file) => ({
      relPath: file.relPath,
      fileName: file.fileName,
      name: file.meta.name ?? file.fileName,
      modId: file.meta.modId,
      version: file.meta.version,
      loaders: file.meta.loaders,
      mcRange: file.meta.mcRange,
      mcVersions: file.meta.mcVersions,
      compatibility: file.compatibility ?? 'unknown',
      mcEvidence: file.mcEvidence ?? 'none',
      compatibilityDetail: file.compatibilityDetail ?? 'No compatibility evidence.',
      provides: file.meta.provides,
      nested: (file.meta.nested ?? []).slice(0, 40).map((nested) => ({
        modId: nested.modId,
        provides: nested.provides,
        mcRange: nested.mcRange
      })),
      dependencies: file.meta.depends.map((dependency) => diagnosisDependency(dependency, present, file)),
      flags: file.flags,
      enabled: file.enabled,
      source: file.source,
      latest: file.latest,
      sha1: file.hashes?.sha1
    }))
  }
}

function diagnosisDependency(
  dependency: ModDependency,
  present: Map<string, ModFileInfo>,
  owner: ModFileInfo
): ModDiagnosis['mods'][number]['dependencies'][number] {
  const id = dependency.modId?.toLowerCase()
  const note = dependency.type === 'optional' ? 'Optional' : dependency.range ? `Range ${dependency.range}` : undefined
  if (!id || BASE_IDS.has(id)) {
    return { modId: dependency.modId, range: dependency.range, type: dependency.type, status: 'ignored', note: 'Provided by the game or the loader.' }
  }
  const found = present.get(id)
  if (!found) {
    return { modId: dependency.modId, range: dependency.range, type: dependency.type, status: 'missing', note }
  }
  const nested = found.meta.nested?.some((entry) => entry.modId?.toLowerCase() === id || entry.provides.some((alias) => alias.toLowerCase() === id))
  const sameFile = found.relPath === owner.relPath
  return {
    modId: dependency.modId,
    range: dependency.range,
    type: dependency.type,
    status: 'found',
    foundIn: sameFile ? `${owner.fileName} (bundled)` : nested ? `${found.fileName} (bundled)` : found.fileName,
    note: nested ? 'Bundled in META-INF/jars.' : sameFile ? 'Shipped inside this jar.' : note
  }
}

/** Fetch the full file record for a replacement, used while planning. */
export async function resolveBuild(
  provider: 'curseforge' | 'modrinth',
  projectId: string,
  versionId: string
): Promise<{ url: string; sha1?: string; size: number; fileName: string; changelog?: string } | null> {
  try {
    const key = `mod-file:${provider}:${projectId}:${versionId}`
    const file = await cachedApi(key, () => getContentFile(provider, projectId, versionId))
    if (!file.url) return null
    return { url: file.url, sha1: file.sha1, size: file.size, fileName: file.fileName, changelog: file.changelog }
  } catch (error) {
    mainLog.warn(`Could not resolve ${provider} ${projectId}/${versionId}`, error)
    return null
  }
}

/** Latest compatible build of a project, used to install a missing dependency. */
export async function compatibleBuild(
  provider: 'curseforge' | 'modrinth',
  projectId: string,
  mcVersion: string,
  loader: Instance['loader'],
  channel: AppSettings['modtoolsChannel']
) {
  try {
    const files = await cachedApi(
      `mod-files:${provider}:${projectId}:${mcVersion}:${loader}`,
      () => getContentFiles(provider, projectId, mcVersion, loader)
    )
    const compatible = files
      .filter((file) => fileMatchesTarget(file.gameVersions, file.loaders, mcVersion, loader))
      .filter((file) => channelAllows(channel, file.releaseType))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    if (compatible[0]) return compatible[0]
    return await findCompatibleFile(provider, projectId, mcVersion, loader)
  } catch (error) {
    mainLog.warn(`Could not find a build for ${provider} ${projectId}`, error)
    return null
  }
}
