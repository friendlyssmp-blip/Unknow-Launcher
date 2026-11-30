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
import { getContentFile, getContentFiles, findCompatibleFile } from '../providers'
import { pool } from '../net'
import { hashFiles } from './hash'
import { getCachedHash, hashKey, setCachedHash, cachedApi } from './cache'
import { identifyFiles } from './identify'
import { parseModFile } from './metadata'
import { readManifest, writeManifest } from './manifest'
import { channelAllows, compareVersions, fileMatchesTarget, loaderAccepts, mcCompatibility } from './versions'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Reads the whole mods folder once and produces the model both features use:
 * metadata, identity, duplicates, updates, compatibility and the health score.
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

/**
 * Reading a jar is CPU work in the main process. One turn of the event loop
 * between two files keeps IPC, timers and the window alive, so a large mods
 * folder no longer freezes the launcher for seconds.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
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
  const toHash: string[] = []
  const manifests = readManifest(root, instance.id)

  let lastReport = Date.now()
  for (let index = 0; index < names.length; index += 1) {
    abortIfCancelled(signal)
    const fileName = names[index]
    const relPath = path.join('mods', fileName).replace(/\\/g, '/')
    const full = path.join(modsDir, fileName)
    let stat: fs.Stats | null = null
    try {
      stat = fs.statSync(full)
    } catch {
      continue
    }
    const parsed = parseModFile(full, instance.loader)
    const entry: ModFileInfo = {
      relPath,
      fileName,
      enabled: !fileName.endsWith('.disabled'),
      sizeBytes: stat.size,
      modified: stat.mtimeMs,
      meta: parsed.meta,
      iconUrl: parsed.iconUrl,
      broken: parsed.broken,
      pinned: Boolean(manifests.mods[relPath]?.pinned),
      copyCount: 1,
      missing: [],
      conflicts: [],
      flags: []
    }
    const cached = getCachedHash(hashKey(full, stat.size, stat.mtimeMs))
    if (cached) entry.hashes = cached
    else toHash.push(full)
    files.push(entry)

    if (Date.now() - lastReport >= PROGRESS_MS) {
      lastReport = Date.now()
      onProgress?.({
        stage: 'scan',
        current: index + 1,
        total: Math.max(1, names.length),
        detail: `Reading mod files (${index + 1}/${names.length})...`
      })
    }
    await yieldToEventLoop()
  }

  // Sources already in the manifest are instant; hashing and the network are
  // not. Emit what the disk says right now so the table never waits on them.
  for (const file of files) {
    if (!file.source) file.source = manifests.mods[file.relPath]?.source
  }
  const emitPartial = (phase: ScanPartial['phase'], done: number, total: number, checked: string[]): void => {
    if (!onFiles) return
    try {
      onFiles({ phase, done, total, checked, files: files.map((file) => ({ ...file })) })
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
  emitPartial('local', 0, identifiable.length, [])

  if (toHash.length) {
    const hashed = await hashFiles(toHash, (done, total) =>
      onProgress?.({
        stage: 'scan',
        current: done,
        total: Math.max(1, total),
        detail: `Hashing mod files (${done}/${total})...`
      }),
      signal
    )
    for (const file of files) {
      const full = path.join(root, file.relPath)
      const hashes = hashed.get(full)
      if (hashes) {
        file.hashes = hashes
        setCachedHash(hashKey(full, file.sizeBytes, file.modified), hashes)
      }
    }
  }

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
  // Identification may have found more sources, so the first paint is repeated
  // with the real list of mods that have somewhere to check. The list has to
  // be rebuilt here: mods identified just now used to be skipped entirely.
  identifiable = identifiableFiles()
  emitPartial('local', identifiable.length, identifiable.length, [])

  // Newer builds, respecting the release channel. Bounded concurrency keeps a
  // 200-mod folder from opening 200 sockets, and every answer is streamed.
  if (settings.modtoolsCheckUpdates && identifiable.length) {
    const checked = new Set<string>()
    let lastEmit = 0
    const flush = (): void => {
      lastEmit = Date.now()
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
      if (Date.now() - lastEmit > 800) flush()
    })
    flush()
  }
  abortIfCancelled(signal)

  markDuplicates(files)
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
      pinned: previous?.pinned,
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

/** Flags shared by the scan and the Mods tab so both always agree. */
export function flagsFor(file: ModFileInfo): ModFlag[] {
  const flags: ModFlag[] = []
  if (file.broken) flags.push('broken')
  if (file.duplicateOf) flags.push('duplicate')
  if (file.compatibility === 'incompatible') flags.push('incompatible')
  if (file.conflicts.length) flags.push('conflict')
  const outdated = isOutdated(file)
  if (outdated) flags.push('outdated')
  if (file.source?.confidence === 'none' || !file.source) flags.push('local')
  if (file.pinned) flags.push('pinned')
  const problems = flags.filter((flag) => ['broken', 'duplicate', 'incompatible', 'conflict', 'outdated'].includes(flag))
  if (!problems.length) flags.push('up-to-date')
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
      sha1: installed.sha1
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
    sha1: best.sha1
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
 * Two jars of a family that declare different mod ids are different mods, so
 * they are never treated as copies of each other. A jar without metadata joins
 * the biggest group of its family.
 */
function splitByIdentity(list: ModFileInfo[]): ModFileInfo[][] {
  const ids = new Set(
    list.map((file) => file.meta.modId?.toLowerCase()).filter((id): id is string => Boolean(id))
  )
  if (ids.size < 2) return [list]
  const buckets = new Map<string, ModFileInfo[]>()
  for (const file of list) {
    const id = file.meta.modId?.toLowerCase() ?? ''
    const bucket = buckets.get(id) ?? []
    bucket.push(file)
    buckets.set(id, bucket)
  }
  const loose = buckets.get('') ?? []
  buckets.delete('')
  if (loose.length) {
    const target = [...buckets.values()].sort((a, b) => b.length - a.length)[0]
    target.push(...loose)
  }
  return [...buckets.values()]
}

/**
 * Keeps the newest build of each mod and flags the rest. Files are joined by
 * any identity they share: the provider project, the mod id inside the jar or
 * the file name without its version. That last key is what pairs the two dirty
 * spellings of one build (0.167.0-26.3 and 0.167.0+26.3), while the mod id
 * still pairs copies saved under a different file name.
 */
function markDuplicates(files: ModFileInfo[]): void {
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
    const project = file.source && file.source.confidence !== 'none' ? file.source.projectId : undefined
    const keys = [
      project ? `p:${project.toLowerCase()}` : null,
      file.meta.modId ? `m:${file.meta.modId.toLowerCase()}` : null,
      `f:${fileFamily(file.fileName)}`
    ].filter((key): key is string => Boolean(key))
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
  for (const list of groups.values()) {
    for (const group of splitByIdentity(list)) flagDuplicates(group)
  }
}

function flagDuplicates(list: ModFileInfo[]): void {
  if (list.length < 2) return
  {
    const sorted = [...list].sort((a, b) => {
      const byVersion = compareVersions(b.meta.version ?? '0', a.meta.version ?? '0')
      if (byVersion !== 0) return byVersion
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
      return b.modified - a.modified
    })
    const keep = sorted[0]
    keep.copyCount = list.length
    for (const file of sorted.slice(1)) {
      file.duplicateOf = keep.fileName
      file.copyCount = list.length
    }
  }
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
  'unverified',
  'local',
  'pinned',
  'healthy'
]

/** Buckets that do not lower the score. */
export const HEALTH_OK: ModHealthCategory[] = ['healthy', 'local', 'pinned']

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
  if (file.compatibility === 'incompatible') return 'incompatible'
  if (file.conflicts.length) return 'broken'
  if (file.missing.length) return 'missing_deps'
  // A pinned mod is left alone on purpose: its lock is not a problem.
  if (file.pinned) return 'pinned'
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
    case 'outdated':
      return file.latest ? `Update available: ${file.latest.versionName}.` : 'A newer build is available.'
    case 'unverified':
      return 'No Minecraft version evidence in the jar.'
    case 'local':
      return 'Local file: not published on CurseForge or Modrinth.'
    case 'pinned':
      return 'Pinned: never updated or removed automatically.'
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
    pinned: files.filter((file) => file.pinned).length,
    // UI badge: every mod without a problem, so local and pinned count here.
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
 * Everything the \"Ver detalle técnico\" view shows: why a verdict was reached,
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
      pinned: file.pinned,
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
): Promise<{ url: string; sha1?: string; size: number; fileName: string } | null> {
  try {
    const key = `mod-file:${provider}:${projectId}:${versionId}`
    const file = await cachedApi(key, () => getContentFile(provider, projectId, versionId))
    if (!file.url) return null
    return { url: file.url, sha1: file.sha1, size: file.size, fileName: file.fileName }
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
