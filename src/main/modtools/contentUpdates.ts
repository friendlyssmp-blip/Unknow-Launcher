import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_SETTINGS } from '../../shared/defaults'
import { envFromFlags, envFromRaw } from '../../shared/contentEnv'
import { fileNameLabel, usableName } from '../../shared/contentName'
import type {
  ContentApplyProgress,
  ContentApplyResult,
  ContentDependencyInstallResult,
  ContentDependents,
  ContentType,
  ContentUpdateProgress,
  ContentUpdateReport,
  ContentUpdateRow,
  ContentEnvironment,
  ContentFile,
  Instance,
  InstalledContent,
  ModMetadata,
  Provider
} from '../../shared/types'
import { FABRIC_API_LOCKED_MESSAGE, isFabricApiIdentity, isFabricFamily } from '../../shared/fabricApi'
import { mainLog } from '../logger'
import { downloadToFile, fetchWithRetry, pool, sha1File } from '../net'
import { ensureDir } from '../paths'
import { getInstance, instanceRoot, listContent, recordContentUpdate } from '../instances'
import { pauseContentWatch, resumeContentWatch } from '../contentWatch'
import { CF_PROXY, cfProxyBlocked, findCompatibleFile, getContentFiles, markCfProxyDown, searchContent } from '../providers'
import { settingsStore } from '../store'
import { parseJar } from './jar'
import { storeIcon } from './iconCache'
import { hashFiles, type FileHashes } from './hash'
import { channelAllows, fileMatchesTarget, providerLoaderTag } from './versions'
import { modToolScan } from './index'
import { scanInstanceMods } from './scan'

/**
 * One update path for every installed content type. A .jar in `mods/` and a
 * .zip in `resourcepacks/`, `shaderpacks/` or `datapacks/` are treated the
 * same way: hash the file, ask the providers which build that hash belongs to,
 * compare it with the newest compatible build, and -- only when the user asks
 * for it -- download, verify and swap the file in one atomic rename.
 *
 * The folder is the only source of truth: rows are rebuilt from disk on every
 * check, so a stale index can never show a file that is no longer there.
 */

type ContentKind = 'mod' | 'resourcepack' | 'shader' | 'datapack'

const MODRINTH = 'https://api.modrinth.com/v2'
const USER_AGENT = 'UnknowLauncher/0.9.9 (github.com/friendlyssmp-blip/Unknow-Launcher)'
/** A finished check is reused for this long unless the user forces a new one. */
export const CONTENT_UPDATE_TTL_MS = 10 * 60 * 1000
const ERROR_TTL_MS = 30 * 1000
/** Modrinth and CurseForge accept at most 100 hashes per request. */
const BATCH = 100
/** Parallel downloads while running "Update all". */
const APPLY_CONCURRENCY = 3
const INDEX_LOOKUPS = 6
const REQUEST_TIMEOUT_MS = 20_000

const FOLDERS: Record<ContentKind, string> = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
  datapack: 'datapacks'
}

export function contentKindOf(type: ContentType): ContentKind {
  if (type === 'mod' || type === 'resourcepack' || type === 'shader' || type === 'datapack') return type
  throw new Error('This content type has no installed files to update.')
}

function folderOf(kind: ContentKind): string {
  return FOLDERS[kind]
}

function patternOf(kind: ContentKind): RegExp {
  return kind === 'mod' ? /\.jar(\.disabled)?$/i : /\.zip(\.disabled)?$/i
}

function extensionOf(kind: ContentKind): string {
  // Shader packs are distributed as .zip and loaded from the same folder, so
  // only the mods folder uses .jar.
  return kind === 'mod' ? '.jar' : '.zip'
}

function normalize(value: string): string {
  return value.replace(/\\/g, '/').toLowerCase()
}

function withoutDisabled(fileName: string): string {
  return fileName.replace(/\.disabled$/i, '')
}

function requireInstance(instanceId: string): Instance {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  return instance
}

interface CachedCheck {
  at: number
  report: ContentUpdateReport
}

const checks = new Map<string, CachedCheck>()
const running = new Map<string, Promise<ContentUpdateReport>>()

function cacheKey(instanceId: string, type: ContentType): string {
  return `${instanceId}|${type}`
}

/** Called after a file was replaced, enabled or deleted: the next read is fresh. */
export function invalidateContentUpdates(instanceId: string, type?: ContentType): void {
  for (const key of [...checks.keys()]) {
    if (type ? key === cacheKey(instanceId, type) : key.startsWith(`${instanceId}|`)) checks.delete(key)
  }
}

export function clearContentUpdateCache(): void {
  checks.clear()
}

interface MrVersion {
  id: string
  project_id: string
  version_number: string
  version_type: string
  game_versions: string[]
  loaders: string[]
  date_published: string
  changelog?: string
  /** Modrinth publishes the side per version; it fills a silent jar. */
  client_side?: string
  server_side?: string
  files: { filename: string; url: string; size: number; primary?: boolean; hashes: { sha1: string; sha512: string } }[]
}

interface LatestInfo {
  provider: Provider
  projectId: string
  versionId: string
  versionName: string
  fileName: string
  downloadUrl: string
  sha1?: string
  size: number
  releaseType: string
  date?: string
  changelog?: string
  /** Only Modrinth publishes this per version. */
  environment?: ContentEnvironment
}

interface FileOnDisk {
  relPath: string
  fileName: string
  enabled: boolean
  full: string
  size: number
  modified: number
  indexRow?: InstalledContent
  hashes?: FileHashes
  meta?: ModMetadata
  iconUrl?: string
}

async function postJson<T>(url: string, body: unknown, retries = 2, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const response = await fetchWithRetry(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': USER_AGENT
      },
      body: JSON.stringify(body)
    },
    retries,
    timeoutMs
  )
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

/** Every jar or zip in the content folder, sorted like Explorer. */
function readFolder(root: string, folder: string, pattern: RegExp): string[] {
  try {
    return fs
      .readdirSync(path.join(root, folder))
      .filter((name) => pattern.test(name) && !name.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

/**
 * Name, version, author and icon come from the content index when the launcher
 * installed the file, and from the jar manifest when it was copied by hand.
 * The metadata cache is keyed by path + size + mtime, so an update is read
 * again and an unchanged jar is never parsed twice.
 */
const metadataCache = new Map<string, { size: number; modified: number; meta: ModMetadata; iconUrl?: string }>()

function metadataFor(instance: Instance, file: { full: string; size: number; modified: number }): {
  meta?: ModMetadata
  iconUrl?: string
} {
  const cached = metadataCache.get(file.full)
  if (cached && cached.size === file.size && cached.modified === file.modified) {
    return { meta: cached.meta, iconUrl: cached.iconUrl }
  }
  try {
    const parsed = parseJar(file.full, instance.loader)
    const iconUrl = parsed.icon ? storeIcon(parsed.icon.bytes) : undefined
    if (metadataCache.size > 400) metadataCache.clear()
    metadataCache.set(file.full, { size: file.size, modified: file.modified, meta: parsed.meta, iconUrl })
    return { meta: parsed.meta, iconUrl }
  } catch (error) {
    mainLog.warn(`Could not read the metadata of ${path.basename(file.full)}`, error)
    return {}
  }
}

function peopleLabel(authors: string[] | undefined): string | undefined {
  if (!authors?.length) return undefined
  return authors.length > 1 ? `${authors[0]} +${authors.length - 1}` : authors[0]
}

/**
 * The environment comes from the jar first (fabric.mod.json, quilt.mod.json or
 * the `side` key of mods.toml) and from the provider when the jar says
 * nothing. Both are recorded as "unknown" when neither knows, with the source
 * kept so the file details can say where the answer came from.
 */
function environmentOf(
  kind: ContentKind,
  meta: ModMetadata | undefined,
  indexed?: ContentEnvironment
): { environment: ContentEnvironment; source: 'jar' | 'provider' | 'none' } {
  if (kind !== 'mod') return { environment: 'client', source: 'provider' }
  const fromJar = envFromRaw(meta?.environment)
  if (fromJar !== 'unknown') return { environment: fromJar, source: 'jar' }
  if (indexed && indexed !== 'unknown') return { environment: indexed, source: 'provider' }
  return { environment: 'unknown', source: 'none' }
}

function baseRow(instance: Instance, kind: ContentKind, file: FileOnDisk): ContentUpdateRow {
  const index = file.indexRow
  const installerName = index && index.author && index.author !== 'Local file' ? index.author : undefined
  const installerVersion =
    index && index.versionName && index.versionName !== 'Local file' ? index.versionName : undefined
  const environment = environmentOf(kind, file.meta, index?.environment)
  return {
    relPath: file.relPath,
    fileName: file.fileName,
    key: index?.key,
    // Never the Minecraft version and never a `${placeholder}`: an imported
    // pack used to show "1.20.1" as the name of a mod.
    name: usableName(index?.name) ?? usableName(file.meta?.name) ?? fileNameLabel(file.fileName),
    author: installerName ?? peopleLabel(file.meta?.authors),
    version: installerVersion ?? file.meta?.version,
    enabled: file.enabled,
    iconUrl: index?.iconUrl ?? file.iconUrl,
    environment: environment.environment,
    environmentSource: environment.source,
    status: 'checking',
    provider: index?.provider,
    projectId: index?.projectId,
    versionId: index?.versionId,
    detail: 'Checking the providers…',
    compatibility: 'unknown'
  }
}

/**
 * Batched Modrinth lookup. `version_files/update` answers with the newest
 * build compatible with the instance's Minecraft version (and loader, for
 * mods), keyed by the SHA-1 that was sent -- one request per 100 files
 * instead of one per mod.
 */
async function modrinthLatest(
  files: { relPath: string; sha1: string }[],
  type: ContentType,
  mcVersion: string,
  loader: Instance['loader']
): Promise<Map<string, MrVersion>> {
  const found = new Map<string, MrVersion>()
  for (let start = 0; start < files.length; start += BATCH) {
    const chunk = files.slice(start, start + BATCH)
    const body: Record<string, unknown> = {
      hashes: chunk.map((file) => file.sha1),
      algorithm: 'sha1',
      game_versions: [mcVersion]
    }
    // Resource packs, shaders and data packs are not published per loader;
    // sending a loader tag would filter every answer out.
    if (type === 'mod') body.loaders = [providerLoaderTag(loader)]
    const answer = await postJson<Record<string, MrVersion>>(`${MODRINTH}/version_files/update`, body)
    for (const file of chunk) {
      const version = answer[file.sha1]
      if (version) found.set(file.relPath, version)
    }
  }
  return found
}

interface FingerprintAnswer {
  data?: {
    exactMatches?: {
      file?: {
        modId?: number
        id?: number
        fileName?: string
        hashes?: { value: string; algo: number }[]
      }
    }[]
  }
}

/**
 * CurseForge fallback: the murmur2 fingerprint names the exact file and its
 * project. The newest compatible build is then read from that project.
 */
async function curseforgeMatches(
  files: { relPath: string; fileName: string; sha1?: string; murmur2?: number }[]
): Promise<Map<string, { projectId: string; fileId: string }>> {
  const found = new Map<string, { projectId: string; fileId: string }>()
  if (cfProxyBlocked()) return found
  const hashable = files.filter((file) => typeof file.murmur2 === 'number')
  const bySha1 = new Map<string, string>()
  for (const file of hashable) if (file.sha1) bySha1.set(file.sha1.toLowerCase(), file.relPath)

  for (let start = 0; start < hashable.length; start += BATCH) {
    const chunk = hashable.slice(start, start + BATCH)
    let answer: FingerprintAnswer
    try {
      answer = await postJson<FingerprintAnswer>(
        `${CF_PROXY}/fingerprints`,
        {
          fingerprints: chunk.map((file) => ({ fileId: 0, fingerprint: file.murmur2 ?? 0 })),
          gameId: 432
        },
        0,
        5000
      )
    } catch (error) {
      markCfProxyDown()
      throw error
    }
    for (const match of answer.data?.exactMatches ?? []) {
      const file = match.file
      if (!file?.modId || !file.id) continue
      // The answer does not echo the fingerprint, so the file it describes is
      // matched back by SHA-1 first and by file name second.
      const hash = file.hashes?.find((entry) => entry.algo === 1)?.value
      const relPath =
        (hash ? bySha1.get(hash.toLowerCase()) : undefined) ??
        chunk.find((entry) => entry.fileName === file.fileName)?.relPath
      if (!relPath) continue
      found.set(relPath, { projectId: String(file.modId), fileId: String(file.id) })
    }
  }
  return found
}

function mrLatest(version: MrVersion): LatestInfo | null {
  const file = version.files.find((entry) => entry.primary) ?? version.files[0]
  if (!file?.url) return null
  return {
    provider: 'modrinth',
    projectId: version.project_id,
    versionId: version.id,
    versionName: version.version_number,
    fileName: file.filename,
    downloadUrl: file.url,
    sha1: file.hashes.sha1,
    size: file.size,
    releaseType: version.version_type,
    date: version.date_published,
    changelog: version.changelog,
    environment: envFromFlags(version.client_side, version.server_side)
  }
}

/**
 * Resource packs, shaders and data packs are not published per loader: the
 * loader tag in their builds is "minecraft", "iris" or "optifine", so filtering
 * by the instance loader hid every pack update.
 */
async function packLatest(
  projectId: string,
  mcVersion: string,
  channel: 'release' | 'beta' | 'alpha'
): Promise<ContentFile | null> {
  const files = await getContentFiles('curseforge', projectId, mcVersion)
  const compatible = files
    .filter((file) => fileMatchesTarget(file.gameVersions, [], mcVersion, 'vanilla'))
    .filter((file) => channelAllows(channel, file.releaseType))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  return compatible[0] ?? null
}

function cfLatest(file: ContentFile, projectId: string): LatestInfo {
  return {
    provider: 'curseforge',
    projectId,
    versionId: file.id,
    versionName: file.name || file.fileName,
    fileName: file.fileName,
    downloadUrl: file.url,
    sha1: file.sha1,
    size: file.size,
    releaseType: file.releaseType,
    date: file.date,
    changelog: file.changelog
  }
}

function sameBuild(file: FileOnDisk, latest: LatestInfo): boolean {
  if (file.hashes?.sha1 && latest.sha1) {
    return file.hashes.sha1.toLowerCase() === latest.sha1.toLowerCase()
  }
  return Boolean(file.indexRow?.versionId) && file.indexRow?.versionId === latest.versionId
}

/**
 * Fills one row with the newest build. A build whose hash or version id is
 * the installed one is "Up to date"; anything else offers "Update". No row is
 * ever marked outdated by comparing display names, which is what used to flag
 * every mod as outdated.
 */
function applyLatest(
  row: ContentUpdateRow,
  file: FileOnDisk,
  latest: LatestInfo,
  channel: 'release' | 'beta' | 'alpha'
): void {
  row.provider = latest.provider
  // A file whose jar said nothing gets the side the provider publishes.
  if (row.environment === 'unknown' && latest.environment && latest.environment !== 'unknown') {
    row.environment = latest.environment
    row.environmentSource = 'provider'
  }
  row.projectId = latest.projectId
  row.versionId = latest.versionId
  row.latestFileName = latest.fileName
  row.latestVersion = latest.versionName
  row.downloadUrl = latest.downloadUrl
  row.sha1 = latest.sha1
  row.size = latest.size

  const upToDate = sameBuild(file, latest)
  const allowed = channelAllows(channel, latest.releaseType)
  if (upToDate) {
    row.status = 'up-to-date'
    row.detail = 'This is the newest compatible build.'
    row.downloadUrl = undefined
    row.sha1 = undefined
    return
  }
  if (!allowed) {
    row.status = 'up-to-date'
    row.detail = `The newest build is a ${latest.releaseType}; the update channel is ${channel}.`
    row.downloadUrl = undefined
    row.sha1 = undefined
    return
  }
  row.status = 'update'
  row.detail = `${row.version ?? 'Installed'} → ${latest.versionName} (${latest.releaseType})`
}

async function checkOnce(
  instanceId: string,
  type: ContentType,
  onPartial?: (event: ContentUpdateProgress) => void
): Promise<ContentUpdateReport> {
  const instance = requireInstance(instanceId)
  const kind = contentKindOf(type)
  const folder = folderOf(kind)
  const root = instanceRoot(instanceId)
  const settings = { ...DEFAULT_SETTINGS, ...settingsStore.get() }
  const channel = settings.modtoolsChannel ?? 'release'
  const warnings: string[] = []

  const names = readFolder(root, folder, patternOf(kind))
  if (!names.length) warnings.push(`This instance has no ${folder} folder yet.`)
  const indexRows = await listContent(instanceId, type).catch(() => [] as InstalledContent[])
  const indexed = new Map<string, InstalledContent>()
  for (const row of indexRows) {
    indexed.set(normalize(row.relPath), row)
    indexed.set(normalize(row.fileName), row)
  }

  const files: FileOnDisk[] = names.map((fileName) => {
    const relPath = `${folder}/${fileName}`
    const full = path.join(root, folder, fileName)
    let size = 0
    let modified = 0
    try {
      const stat = fs.statSync(full)
      size = stat.size
      modified = stat.mtimeMs
    } catch {
      // A file removed between readdir and stat has no size yet.
    }
    const indexRow = indexed.get(normalize(relPath)) ?? indexed.get(normalize(fileName))
    return {
      relPath,
      fileName,
      enabled: !/\.disabled$/i.test(fileName),
      full,
      size,
      modified,
      indexRow
    }
  })

  // Mods copied by hand have no content row: read their manifest once for
  // the name, version, author and icon the table shows.
  if (kind === 'mod') {
    for (const file of files) {
      // Author and environment only exist inside the jar, so every mod is read
      // once (cached by path + size + mtime). The yield between two jars
      // keeps the window answering during the first check.
      const meta = metadataFor(instance, file)
      file.meta = meta.meta
      file.iconUrl = meta.iconUrl
      await new Promise((resolve) => setImmediate(resolve))
    }
  }

  const rows = files.map((file) => baseRow(instance, kind, file))
  const byPath = new Map(rows.map((row) => [row.relPath, row]))
  const emit = (checked: number, total: number): void => {
    if (!onPartial) return
    try {
      onPartial({
        instanceId,
        type,
        rows: rows.map((row) => ({ ...row })),
        checked,
        total,
        at: Date.now()
      })
    } catch (error) {
      mainLog.warn('Could not stream the content update rows', error)
    }
  }
  emit(0, Math.max(1, files.length))

  let fatal: string | null = null
  try {
    const hashed = await hashFiles(files.map((file) => file.full))
    for (const file of files) file.hashes = hashed.get(file.full)
  } catch (error) {
    // Hashing is the only step that cannot fall back: without it every file
    // would be reported as local.
    fatal = error instanceof Error ? error.message : 'The files could not be hashed.'
    warnings.push(fatal)
  }

  const withSha1 = files.filter(
    (file): file is FileOnDisk & { hashes: FileHashes } => Boolean(file.hashes?.sha1)
  )

  let modrinth = new Map<string, MrVersion>()
  let modrinthFailed = false
  if (!fatal && withSha1.length) {
    try {
      modrinth = await modrinthLatest(
        withSha1.map((file) => ({ relPath: file.relPath, sha1: file.hashes.sha1 })),
        type,
        instance.mcVersion,
        instance.loader
      )
    } catch (error) {
      modrinthFailed = true
      warnings.push(
        `Modrinth lookup failed: ${error instanceof Error ? error.message : 'unknown error'}`
      )
    }
  }

  // The CurseForge proxy is a community mirror: when only it fails, the
  // files Modrinth already answered keep their status and the rest say why.
  let curseforge = new Map<string, { projectId: string; fileId: string }>()
  let curseforgeFailed = false
  if (!fatal) {
    const remaining = files.filter((file) => !modrinth.has(file.relPath) && file.hashes?.sha1)
    if (remaining.length) {
      try {
        curseforge = await curseforgeMatches(
          remaining.map((file) => ({
            relPath: file.relPath,
            fileName: file.fileName,
            sha1: file.hashes?.sha1,
            murmur2: file.hashes?.murmur2
          }))
        )
      } catch (error) {
        curseforgeFailed = true
        warnings.push(
          `CurseForge lookup failed: ${error instanceof Error ? error.message : 'unknown error'}`
        )
      }
    }
  }
  const providerError =
    fatal ??
    (modrinthFailed && curseforgeFailed
      ? 'Neither provider could be reached. Retry the check.'
      : null)

  // CurseForge answers name the installed build; the newest compatible build
  // of the same project is what the row offers.
  const cfLatestByPath = new Map<string, LatestInfo | null>()
  if (curseforge.size) {
    const entries = files.filter((file) => curseforge.has(file.relPath))
    await pool(entries, INDEX_LOOKUPS, async (file) => {
      const match = curseforge.get(file.relPath)
      if (!match) return
      try {
        const build =
          kind === 'mod'
            ? await findCompatibleFile('curseforge', match.projectId, instance.mcVersion, instance.loader)
            : await packLatest(match.projectId, instance.mcVersion, channel)
        cfLatestByPath.set(file.relPath, build ? cfLatest(build, match.projectId) : null)
      } catch (error) {
        mainLog.warn(`Could not read the CurseForge builds of ${file.fileName}`, error)
      }
    })
  }

  for (const file of files) {
    const row = byPath.get(file.relPath)
    if (!row) continue
    const modrinthBuild = modrinth.get(file.relPath)
    const latest = modrinthBuild ? mrLatest(modrinthBuild) : cfLatestByPath.get(file.relPath)
    if (latest) {
      applyLatest(row, file, latest, channel)
      if (row.status === 'update') {
        mainLog.info(
          `Update available for ${file.fileName}: installed SHA-1 ${file.hashes?.sha1 ?? 'unknown'} → ${row.latestFileName} (SHA-1 ${row.sha1 ?? 'unknown'})`
        )
      }
      continue
    }
    if (fatal || (modrinthFailed && curseforgeFailed)) {
      row.status = 'error'
      row.detail = 'The providers could not be reached. Retry the check.'
      continue
    }
    if (modrinthFailed) {
      row.status = 'unknown'
      row.detail = 'Modrinth could not be reached, so this file could not be checked.'
      continue
    }
    if (file.indexRow?.provider && file.indexRow.projectId) {
      // Identified by an earlier scan, but neither provider answered for this
      // exact hash: nothing newer can be proven, so the row stays honest.
      row.status = 'unknown'
      row.provider = file.indexRow.provider
      row.projectId = file.indexRow.projectId
      row.versionId = file.indexRow.versionId
      row.detail = 'This build was not found on the providers. Check it again later.'
      continue
    }
    row.status = 'local'
    row.detail = 'Not published on CurseForge or Modrinth.'
  }

  const report: ContentUpdateReport = {
    instanceId,
    type,
    checkedAt: Date.now(),
    cacheTtlMs: CONTENT_UPDATE_TTL_MS,
    rows,
    updates: rows.filter((row) => row.status === 'update').length,
    error: providerError ?? undefined,
    warnings
  }
  mainLog.info(
    `Content updates for ${instance.name} (${kind}): ${report.updates} available of ${rows.length} file(s)` +
      (providerError ? `; ${providerError}` : '')
  )
  return report
}

/**
 * Reads the folder and checks the providers. Concurrent callers join the
 * running check instead of hashing the same folder twice; `force` ignores the
 * cached result (the refresh button).
 */
export async function contentUpdatesCheck(
  instanceId: string,
  type: ContentType,
  force = false,
  onPartial?: (event: ContentUpdateProgress) => void
): Promise<ContentUpdateReport> {
  const key = cacheKey(instanceId, type)
  const cached = checks.get(key)
  if (!force && cached) {
    const ttl = cached.report.error ? ERROR_TTL_MS : CONTENT_UPDATE_TTL_MS
    if (Date.now() - cached.at < ttl) return cached.report
  }
  const active = running.get(key)
  if (active) return active

  const work = checkOnce(instanceId, type, onPartial)
    .then((report) => {
      checks.set(key, { at: Date.now(), report })
      return report
    })
    .catch((error) => {
      const instance = getInstance(instanceId)
      const message = error instanceof Error ? error.message : 'The update check failed.'
      mainLog.warn(`Content update check failed for ${instanceId}`, error)
      const report: ContentUpdateReport = {
        instanceId,
        type,
        checkedAt: Date.now(),
        cacheTtlMs: CONTENT_UPDATE_TTL_MS,
        rows: [],
        updates: 0,
        error: message,
        warnings: instance ? [] : ['Instance not found']
      }
      checks.set(key, { at: Date.now(), report })
      return report
    })
    .finally(() => {
      if (running.get(key) === work) running.delete(key)
    })
  running.set(key, work)
  return work
}

/* ------------------------------ applying ------------------------------ */

function sanitizeFileName(value: string): string {
  const base = path.basename(value.replace(/\\/g, '/'))
  const cleaned = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim()
  return cleaned.replace(/^\.+/, '') || 'download'
}

function ensureExtension(fileName: string, extension: string): string {
  const base = withoutDisabled(fileName)
  if (base.toLowerCase().endsWith(extension)) return base
  return `${base}${extension}`
}

/** Turns a Windows sharing violation into the sentence the user needs. */
function lockedError(name: string, error: unknown): Error {
  const code = (error as NodeJS.ErrnoException).code
  if (code && ['EBUSY', 'EPERM', 'EACCES'].includes(code)) {
    return new Error(`“${name}” is open. Close Minecraft and try again.`)
  }
  return new Error(error instanceof Error ? error.message : `“${name}” could not be replaced.`)
}

function progressEvent(
  instanceId: string,
  type: ContentType,
  row: ContentUpdateRow,
  index: number,
  total: number,
  state: ContentApplyProgress['state'],
  detail?: string
): ContentApplyProgress {
  return {
    instanceId,
    type,
    relPath: row.relPath,
    name: row.name,
    index,
    total,
    state,
    detail
  }
}

/**
 * The actual replacement, in an order that never leaves two builds in the
 * folder and never leaves the instance without its file:
 *
 * 1. download to a hidden `.jar.tmp` inside the content folder,
 * 2. verify size and SHA-1 against the provider,
 * 3. move the installed file out of the folder (to `.unknow-tmp`),
 * 4. rename the verified temp file into its final name,
 * 5. drop the backup, or put it back if anywhere in 3-4 failed.
 *
 * A disabled file stays disabled: the new build gets `.jar.disabled`.
 */
async function replaceOne(
  instance: Instance,
  kind: ContentKind,
  root: string,
  row: ContentUpdateRow
): Promise<{ relPath: string; previousRelPath: string; fileName: string; name: string; version?: string }> {
  if (row.status !== 'update' || !row.downloadUrl) {
    throw new Error(row.detail ?? 'This file has no newer compatible build.')
  }
  const folder = folderOf(kind)
  const extension = extensionOf(kind)
  const published = ensureExtension(row.latestFileName ?? row.fileName, extension)
  const clean = sanitizeFileName(published)
  const disabled = /\.disabled$/i.test(row.relPath) || !row.enabled
  const finalName = disabled ? `${clean}.disabled` : clean
  const finalRel = `${folder}/${finalName}`
  const oldPath = path.join(root, row.relPath)
  const finalPath = path.join(root, finalRel)
  const tmpName = `.${clean}.${crypto.randomUUID().slice(0, 8)}${extension}.tmp`
  const tmpPath = path.join(root, folder, tmpName)

  // 1. Download next to the folder, never directly over the installed file.
  try {
    await downloadToFile(row.downloadUrl, tmpPath, {
      sha1: row.sha1,
      size: row.size,
      label: row.name,
      detail: row.latestVersion,
      kind: kind === 'mod' ? 'mod' : 'asset'
    })
  } catch (error) {
    // A failed transfer leaves a hidden `.jar.tmp.part`: remove both so a
    // retry never resumes from a half-written build.
    fs.rmSync(tmpPath, { force: true })
    fs.rmSync(`${tmpPath}.part`, { force: true })
    throw error
  }

  // 2. The provider may serve an error page with HTTP 200: verify explicitly.
  try {
    const stat = fs.statSync(tmpPath)
    if (!stat.isFile() || stat.size === 0) throw new Error('the download is empty')
    if (row.size && stat.size !== row.size) {
      throw new Error(`the download is ${stat.size} bytes, the provider says ${row.size}`)
    }
    if (row.sha1) {
      const actual = await sha1File(tmpPath)
      if (actual.toLowerCase() !== row.sha1.toLowerCase()) {
        throw new Error('the download does not match the provider checksum')
      }
    }
  } catch (error) {
    fs.rmSync(tmpPath, { force: true })
    throw error
  }

  // 3. The old build leaves the folder before the new one enters it.
  const backupDir = path.join(root, '.unknow-tmp', 'updates', crypto.randomUUID())
  const backupPath = path.join(backupDir, path.basename(oldPath))
  let moved = false
  try {
    if (fs.existsSync(oldPath)) {
      ensureDir(backupDir)
      fs.renameSync(oldPath, backupPath)
      moved = true
    }
  } catch (error) {
    fs.rmSync(tmpPath, { force: true })
    throw lockedError(row.name, error)
  }

  // 4. One rename inside the instance: the folder never sees a partial file.
  try {
    ensureDir(path.dirname(finalPath))
    if (finalPath !== oldPath && fs.existsSync(finalPath)) fs.rmSync(finalPath, { force: true })
    fs.renameSync(tmpPath, finalPath)
    fs.accessSync(finalPath)
  } catch (error) {
    fs.rmSync(tmpPath, { force: true })
    if (moved) {
      try {
        fs.renameSync(backupPath, oldPath)
      } catch (restore) {
        mainLog.error(`Could not put ${row.relPath} back after a failed update`, restore)
      }
    }
    throw lockedError(row.name, error)
  }

  // 5. Only now is the old build disposable.
  try {
    fs.rmSync(backupDir, { recursive: true, force: true })
  } catch (error) {
    mainLog.warn(`Could not remove the backup of ${row.relPath}`, error)
  }

  recordContentUpdate(instance.id, {
    relPath: finalRel,
    fileName: finalName,
    previousRelPath: row.relPath,
    previousFileName: row.fileName,
    versionId: row.versionId,
    versionName: row.latestVersion,
    provider: row.provider,
    projectId: row.projectId,
    enabled: row.enabled
  })
  mainLog.info(`Replaced ${row.relPath} with ${finalRel} (${row.latestVersion ?? 'a newer build'})`)
  return {
    relPath: finalRel,
    previousRelPath: row.relPath,
    fileName: finalName,
    name: row.name,
    version: row.latestVersion
  }
}

function cleanupUpdateTemp(root: string): void {
  try {
    fs.rmSync(path.join(root, '.unknow-tmp', 'updates'), { recursive: true, force: true })
  } catch {
    // A locked leftover is retried on the next run.
  }
}

/**
 * Applies the selected updates with three downloads at a time. Every file
 * reports its own outcome: a locked jar never hides behind a success toast
 * for the other ten.
 */
export async function applyContentUpdates(
  instanceId: string,
  type: ContentType,
  relPaths: string[],
  onProgress?: (event: ContentApplyProgress) => void
): Promise<ContentApplyResult> {
  const instance = requireInstance(instanceId)
  const kind = contentKindOf(type)
  const report = await contentUpdatesCheck(instanceId, type)
  const wanted = new Set(relPaths.map(normalize))
  const rows = report.rows.filter((row) => wanted.has(normalize(row.relPath)))
  const result: ContentApplyResult = {
    instanceId,
    type,
    updated: [],
    failed: [],
    missing: [],
    cancelled: false
  }
  const root = instanceRoot(instanceId)
  const queue = rows.filter((row) => row.status === 'update')

  for (const row of rows) {
    if (row.status !== 'update') {
      result.failed.push({
        relPath: row.relPath,
        fileName: row.fileName,
        name: row.name,
        error: row.detail ?? 'This file has no newer compatible build.'
      })
    }
  }

  if (queue.length) {
    // The watcher must not report our own renames as outside changes.
    pauseContentWatch(instanceId)
    let done = 0
    try {
      await pool(queue, APPLY_CONCURRENCY, async (row) => {
        const index = done + 1
        onProgress?.(progressEvent(instanceId, type, row, index, queue.length, 'downloading'))
        try {
          const updated = await replaceOne(instance, kind, root, row)
          result.updated.push(updated)
        } catch (error) {
          const message = error instanceof Error ? error.message : 'The file could not be replaced.'
          mainLog.warn(`Could not update ${row.relPath}`, error)
          result.failed.push({
            relPath: row.relPath,
            fileName: row.fileName,
            name: row.name,
            error: message
          })
          onProgress?.(progressEvent(instanceId, type, row, index, queue.length, 'error', message))
        } finally {
          done += 1
          // The completed count is what the toolbar shows ("Updating 4/11").
          onProgress?.(progressEvent(instanceId, type, row, done, queue.length, 'done'))
        }
      })
    } finally {
      resumeContentWatch(instanceId)
      cleanupUpdateTemp(root)
      invalidateContentUpdates(instanceId, type)
    }
  }

  // A required dependency that shipped with the modpack was fine; a build
  // downloaded from the provider may need something that is not installed.
  // The scan knows every bundled jar, so it is the only honest answer. The
  // UI asks before installing them, never silently.
  if (kind === 'mod' && result.updated.length && !result.cancelled) {
    try {
      const settings = { ...DEFAULT_SETTINGS, ...settingsStore.get(), modtoolsCheckUpdates: false }
      const scan = await scanInstanceMods(instance, root, settings)
      const missing = new Map<string, Set<string>>()
      for (const updated of result.updated) {
        const file = scan.files.find(
          (entry) => normalize(entry.relPath) === normalize(updated.relPath)
        )
        if (!file?.missing.length) continue
        for (const dependency of file.missing) {
          const id = dependency.modId
          const owners = missing.get(id) ?? new Set<string>()
          owners.add(updated.name)
          missing.set(id, owners)
        }
      }
      result.missing = [...missing].map(([modId, owners]) => ({
        modId,
        requiredBy: [...owners]
      }))
      if (result.missing.length) {
        mainLog.info(
          `The updated mods require ${result.missing.map((entry) => entry.modId).join(', ')}; the user is asked before they are installed`
        )
      }
    } catch (error) {
      mainLog.warn('Could not check the dependencies of the updated mods', error)
    }
  }

  mainLog.info(
    `Content updates applied to ${instance.name}: ${result.updated.length} updated, ${result.failed.length} failed` +
      (result.missing.length ? `, ${result.missing.length} missing dependency(ies)` : '')
  )
  return result
}

/**
 * Installs the required dependencies the user confirmed after an update. Each
 * one is resolved by its mod id on both providers, downloaded to a hidden temp
 * file in `mods/`, verified and renamed in. A dependency is never installed
 * twice: the same build already on disk is skipped.
 */
export async function installMissingDependencies(
  instanceId: string,
  modIds: string[]
): Promise<ContentDependencyInstallResult> {
  const instance = requireInstance(instanceId)
  const root = instanceRoot(instanceId)
  const folder = folderOf('mod')
  const result: ContentDependencyInstallResult = { instanceId, installed: [], failed: [] }
  const unique = [...new Set(modIds.map((id) => id.trim()).filter(Boolean))]
  if (!unique.length) return result

  pauseContentWatch(instanceId)
  try {
    for (const modId of unique) {
      let temporary: string | null = null
      try {
        const results = await searchContent({
          provider: 'both',
          type: 'mod',
          query: modId,
          mcVersion: instance.mcVersion,
          loader: instance.loader,
          offset: 0,
          limit: 6
        })
        const normalizeId = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')
        const hit = results.hits.find(
          (entry) =>
            normalizeId(entry.slug) === normalizeId(modId) ||
            normalizeId(entry.name) === normalizeId(modId)
        )
        if (!hit) throw new Error('No project with this id was found on CurseForge or Modrinth.')
        const build = await findCompatibleFile(
          hit.provider,
          hit.id,
          instance.mcVersion,
          instance.loader
        )
        if (!build) throw new Error('No build for this Minecraft version was found.')
        const fileName = sanitizeFileName(ensureExtension(build.fileName, '.jar'))
        const target = path.join(root, folder, fileName)
        temporary = path.join(root, folder, `.${fileName}.${crypto.randomUUID().slice(0, 8)}.jar.tmp`)
        await downloadToFile(build.url, temporary, {
          sha1: build.sha1,
          size: build.size,
          label: hit.name,
          detail: build.name || fileName,
          kind: 'mod'
        })
        if (build.size && fs.statSync(temporary).size !== build.size) {
          throw new Error('The download does not match the size the provider published.')
        }
        if (build.sha1) {
          const actual = await sha1File(temporary)
          if (actual.toLowerCase() !== build.sha1.toLowerCase()) {
            throw new Error('The download does not match the provider checksum.')
          }
        }
        // Another copy with the same bytes is already installed.
        if (fs.existsSync(target)) {
          fs.rmSync(temporary, { force: true })
          temporary = null
          result.installed.push({
            modId,
            name: hit.name,
            fileName,
            version: build.name || fileName
          })
          continue
        }
        fs.renameSync(temporary, target)
        temporary = null
        recordContentUpdate(instanceId, {
          relPath: `${folder}/${fileName}`,
          fileName,
          provider: hit.provider,
          projectId: hit.id,
          versionId: build.id,
          versionName: build.name || fileName,
          enabled: true
        })
        result.installed.push({
          modId,
          name: hit.name,
          fileName,
          version: build.name || fileName
        })
        mainLog.info(`Installed the missing dependency ${hit.name} (${fileName})`)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The dependency could not be installed.'
        mainLog.warn(`Could not install the dependency ${modId}`, error)
        result.failed.push({ modId, error: message })
      } finally {
        if (temporary) {
          fs.rmSync(temporary, { force: true })
          fs.rmSync(`${temporary}.part`, { force: true })
        }
      }
    }
  } finally {
    resumeContentWatch(instanceId)
    invalidateContentUpdates(instanceId, 'mod')
  }
  return result
}

/* --------------------------- enable / disable --------------------------- */

/**
 * Toggles a file by renaming it like the game does: `.jar` ⇄ `.jar.disabled`
 * (and `.zip` ⇄ `.zip.disabled` for packs). A file that is open in Minecraft
 * reports the reason instead of failing silently.
 */
export function setContentEnabled(
  instanceId: string,
  type: ContentType,
  relPath: string,
  enabled: boolean
): void {
  const instance = requireInstance(instanceId)
  const kind = contentKindOf(type)
  const root = instanceRoot(instanceId)
  const folder = folderOf(kind)
  const base = relPath.replace(/\\/g, '/').replace(/\.disabled$/i, '')
  if (!enabled && isFabricFamily(instance.loader) && isFabricApiIdentity({ relPath: base })) {
    throw new Error(FABRIC_API_LOCKED_MESSAGE)
  }
  const active = path.join(root, base)
  const disabled = `${active}.disabled`
  const from = enabled ? disabled : active
  const to = enabled ? active : disabled
  if (!fs.existsSync(from)) {
    // Already in the requested state (another click, or the game just renamed
    // it): nothing to do and nothing to report.
    if (fs.existsSync(to)) return
    throw new Error('This file is no longer in the folder. Refresh the list.')
  }
  try {
    fs.renameSync(from, to)
  } catch (error) {
    throw lockedError(path.basename(from), error)
  }
  const nextName = path.basename(to)
  recordContentUpdate(instanceId, {
    relPath: path.posix.join(folder, nextName),
    fileName: nextName,
    previousRelPath: path.posix.join(folder, path.basename(from)),
    previousFileName: path.basename(from),
    enabled
  })
  invalidateContentUpdates(instanceId, type)
  mainLog.info(`${enabled ? 'Enabled' : 'Disabled'} ${nextName} in ${instance.name}`)
}

/** Mods that declare the selected jar as a required dependency. */
export async function contentDependents(
  instanceId: string,
  type: ContentType,
  relPath: string
): Promise<ContentDependents> {
  if (type !== 'mod') return { modName: '', dependents: [] }
  try {
    const scan = await modToolScan(instanceId)
    const fileName = relPath.replace(/\.disabled$/i, '')
    const target = scan.files.find(
      (file) =>
        file.relPath === relPath ||
        file.relPath === fileName ||
        file.fileName === relPath ||
        file.fileName === fileName
    )
    if (!target) return { modName: '', dependents: [] }
    const ids = new Set(
      [
        target.meta.modId,
        ...target.meta.provides,
        ...(target.meta.nested?.flatMap((nested) => nested.provides) ?? [])
      ].filter((value): value is string => Boolean(value))
    )
    const dependents = scan.files
      .filter(
        (file) =>
          file.relPath !== target.relPath &&
          file.meta.depends.some((dependency) => dependency.type !== 'optional' && ids.has(dependency.modId))
      )
      .map((file) => file.meta.name ?? file.fileName)
      .slice(0, 12)
    return { modName: target.meta.name ?? target.fileName, dependents }
  } catch (error) {
    mainLog.warn('Could not check which mods depend on this file', error)
    return { modName: '', dependents: [] }
  }
}

