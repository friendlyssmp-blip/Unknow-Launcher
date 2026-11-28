import type {
  AppSettings,
  Instance,
  ModFileInfo,
  ModFlag,
  ModScanResult,
  ModScanSummary,
  ModSource
} from '../../shared/types'
import { mainLog } from '../logger'
import { getContentFile, getContentFiles, findCompatibleFile } from '../providers'
import { hashFiles } from './hash'
import { getCachedHash, hashKey, setCachedHash, cachedApi } from './cache'
import { identifyFiles } from './identify'
import { parseModFile } from './metadata'
import { readManifest, writeManifest } from './manifest'
import { channelAllows, compareVersions, isMcCompatible, loaderAccepts } from './versions'
import { fileMatchesTarget } from './versions'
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

const MOD_PATTERN = /\.jar(\.disabled)?$/i

export async function scanInstanceMods(
  instance: Instance,
  root: string,
  settings: AppSettings,
  onProgress?: (info: ScanProgress) => void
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

  onProgress?.({ stage: 'scan', current: 0, total: Math.max(1, names.length), detail: 'Reading mod files...' })

  const files: ModFileInfo[] = []
  const toHash: string[] = []
  const manifests = readManifest(root, instance.id)

  for (const fileName of names) {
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
  }

  if (toHash.length) {
    const hashed = await hashFiles(toHash, (done, total) =>
      onProgress?.({
        stage: 'scan',
        current: done,
        total: Math.max(1, total),
        detail: `Hashing mod files (${done}/${total})...`
      })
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
          })
      )
      for (const file of files) {
        const source = sources.get(file.relPath)
        if (source) file.source = source
      }
    } catch (error) {
      warnings.push(
        `Online lookup failed: ${error instanceof Error ? error.message : 'unknown error'}. Local data only.`
      )
    }
  }
  for (const file of files) {
    if (!file.source) file.source = manifests.mods[file.relPath]?.source
  }

  // Newer builds, respecting the release channel.
  if (settings.modtoolsCheckUpdates) {
    const identifiable = files.filter((file) => file.source?.provider && file.source.projectId)
    await Promise.all(
      identifiable.map(async (file, index) => {
        const source = file.source as ModSource
        try {
          file.latest = await latestBuild(source, instance.mcVersion, instance.loader, settings.modtoolsChannel)
        } catch (error) {
          mainLog.warn(`Could not check updates for ${file.fileName}`, error)
        }
        onProgress?.({
          stage: 'updates',
          current: index + 1,
          total: Math.max(1, identifiable.length),
          detail: `Checking builds (${index + 1}/${identifiable.length})...`
        })
      })
    )
  }

  markDuplicates(files)
  markCompatibility(files, instance)
  markDependencies(files)

  for (const file of files) {
    const flags: ModFlag[] = []
    if (file.broken) flags.push('broken')
    if (file.duplicateOf) flags.push('duplicate')
    if (file.incompatible) flags.push('incompatible')
    if (file.conflicts.length) flags.push('conflict')
    if (file.latest && !file.duplicateOf) flags.push('outdated')
    if (file.source?.confidence === 'none' || !file.source) flags.push('local')
    if (file.pinned) flags.push('pinned')
    if (!flags.length) flags.push(file.latest ? 'up-to-date' : 'unique')
    if (file.latest && compareVersions(file.latest.versionName, file.meta.version ?? '0') <= 0) {
      const index = flags.indexOf('outdated')
      if (index >= 0) flags.splice(index, 1)
      flags.push('up-to-date')
    }
    file.flags = [...new Set(flags)]
  }

  const summary = summarize(files)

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
    `Mod scan for ${instance.name}: ${summary.total} mods, ${summary.duplicates} duplicates, ${summary.outdated} outdated, ${summary.incompatible} incompatible, health ${summary.health}`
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

async function latestBuild(
  source: ModSource,
  mcVersion: string,
  loader: Instance['loader'],
  channel: AppSettings['modtoolsChannel']
): Promise<ModFileInfo['latest']> {
  const key = `mod-files:${source.provider}:${source.projectId}:${mcVersion}:${loader}`
  const files = await cachedApi(key, () => getContentFiles(source.provider, source.projectId, mcVersion, loader))
  const compatible = files
    .filter((file) => fileMatchesTarget(file.gameVersions, file.loaders, mcVersion, loader))
    .filter((file) => channelAllows(channel, file.releaseType))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  const best = compatible[0]
  if (!best) return undefined
  return {
    provider: source.provider,
    projectId: source.projectId,
    versionId: best.id,
    versionName: best.name || best.fileName,
    fileName: best.fileName,
    releaseType: best.releaseType,
    date: best.date
  }
}

/** Keeps the newest build of each mod id and flags the rest. */
function markDuplicates(files: ModFileInfo[]): void {
  const groups = new Map<string, ModFileInfo[]>()
  for (const file of files) {
    const key = (file.meta.modId ?? file.fileName.replace(/\.jar(\.disabled)?$/i, '')).toLowerCase()
    const list = groups.get(key) ?? []
    list.push(file)
    groups.set(key, list)
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue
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
      file.incompatible = `Built for ${file.meta.loaders.join('/')}, not for ${instance.loader}.`
      continue
    }
    if (!isMcCompatible(instance.mcVersion, file.meta)) {
      file.incompatible = `No build declared for Minecraft ${instance.mcVersion}.`
    }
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
  'lowcodefml'
])

/** Missing required dependencies and declared conflicts, using `provides` ids. */
function markDependencies(files: ModFileInfo[]): void {
  const present = new Map<string, ModFileInfo>()
  for (const file of files) {
    for (const id of [file.meta.modId, ...file.meta.provides]) {
      if (id) present.set(id.toLowerCase(), file)
    }
  }
  for (const file of files) {
    file.missing = []
    file.conflicts = []
    for (const dependency of file.meta.depends) {
      if (dependency.type !== 'required' || BASE_IDS.has(dependency.modId.toLowerCase())) continue
      const found = present.get(dependency.modId.toLowerCase())
      if (found) continue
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

function summarize(files: ModFileInfo[]): ModScanSummary {
  const summary: ModScanSummary = {
    total: files.length,
    duplicates: files.filter((file) => file.duplicateOf).length,
    outdated: files.filter((file) => file.flags.includes('outdated')).length,
    incompatible: files.filter((file) => file.incompatible).length,
    broken: files.filter((file) => file.broken).length,
    missing: files.reduce((total, file) => total + file.missing.length, 0),
    conflicts: files.reduce((total, file) => total + file.conflicts.length, 0),
    local: files.filter((file) => !file.source || file.source.confidence === 'none').length,
    pinned: files.filter((file) => file.pinned).length,
    health: 100
  }
  const penalty =
    summary.duplicates * 4 +
    summary.incompatible * 10 +
    summary.broken * 8 +
    summary.missing * 6 +
    summary.conflicts * 8 +
    Math.min(summary.outdated, 10) * 1.5
  summary.health = Math.max(0, Math.round(100 - penalty))
  return summary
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
