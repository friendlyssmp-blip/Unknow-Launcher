import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import AdmZip from 'adm-zip'
import { DATA_DIR, LIBRARIES_DIR, RUNTIMES_DIR, VERSIONS_DIR, cacheDir, ensureDir } from './paths'
import { downloadToFile, fetchJson, fetchWithRetry } from './net'
import { ensureJava } from './java'
import { fetchVersionJson } from './minecraft'
import { mainLog } from './logger'
import {
  compareMcVersions,
  forgeArtifact,
  neoForgePrefix,
  parseMcVersion
} from '../shared/mcVersion'
import type { FabricFlavor, Loader, LoaderVersion, ProgressInfo } from '../shared/types'
import { buildLoaderMatrix, suggestedLoaders, suggestionLabel, type LoaderMatrix } from '../shared/loaderMatrix'

const FABRIC_API = 'https://meta.fabricmc.net/v2'
const LEGACY_FABRIC_API = 'https://meta.legacyfabric.net/v2'
const QUILT_API = 'https://meta.quiltmc.org/v3'
// files.minecraftforge.net serves the website and promotions JSON, but its
// /maven-metadata.xml now returns 404. The maven host is the canonical one and
// lists every artifact, including calendar releases such as 26.3-66.1.9.
const FORGE_METADATA = 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml'
const NEOFORGE_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'
// NeoForge 1.20.1 was published under net.neoforged:forge as 1.20.1-47.1.x.
const NEOFORGE_LEGACY_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/forge/maven-metadata.xml'
const METADATA_TIMEOUT = 15000
const METADATA_TTL = 10 * 60 * 1000

/** Metadata is cached on disk so a slow or off-line service still answers. */
function metadataFile(key: string): string {
  return path.join(cacheDir(), 'loaders', `${key}.json`)
}

interface DiskCache<T> {
  at: number
  value: T
}

function readMetadataCache<T>(key: string): DiskCache<T> | null {
  try {
    const file = metadataFile(key)
    if (!fs.existsSync(file)) return null
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as DiskCache<T>
    if (!parsed || typeof parsed.at !== 'number') return null
    return parsed
  } catch {
    return null
  }
}

function writeMetadataCache<T>(key: string, value: T): void {
  try {
    const file = metadataFile(key)
    ensureDir(path.dirname(file))
    fs.writeFileSync(file, JSON.stringify({ at: Date.now(), value }))
  } catch (error) {
    mainLog.warn(`Could not cache loader metadata ${key}`, error)
  }
}

async function cachedJson<T>(key: string, url: string, ttl = METADATA_TTL): Promise<T> {
  const cached = readMetadataCache<T>(key)
  if (cached && Date.now() - cached.at < ttl) return cached.value
  try {
    const value = await fetchJson<T>(url, {}, 1, METADATA_TIMEOUT)
    writeMetadataCache(key, value)
    return value
  } catch (error) {
    if (cached) {
      mainLog.warn(`Using saved loader metadata for ${key} after a failed refresh`, error)
      return cached.value
    }
    throw error
  }
}

async function cachedText(key: string, url: string, ttl = METADATA_TTL): Promise<string> {
  const cached = readMetadataCache<string>(key)
  if (cached && Date.now() - cached.at < ttl) return cached.value
  try {
    const response = await fetchWithRetry(url, {}, 1, METADATA_TIMEOUT)
    if (!response.ok) throw new Error(`Failed to load ${url} (HTTP ${response.status})`)
    const value = await response.text()
    writeMetadataCache(key, value)
    return value
  } catch (error) {
    if (cached) {
      mainLog.warn(`Using saved loader metadata for ${key} after a failed refresh`, error)
      return cached.value
    }
    throw error
  }
}

function isNeoForge1201(mcVersion: string): boolean {
  const parsed = parseMcVersion(mcVersion)
  return parsed?.scheme === 'legacy' && parsed.minor === 20 && parsed.patch === 1
}

/** Forge 1.5.2 and older patch the Minecraft jar itself; this launcher does not. */
export function forgeNeedsJarPatch(mcVersion: string): boolean {
  const parsed = parseMcVersion(mcVersion)
  return parsed?.scheme === 'legacy' && parsed.minor < 6
}

function recommendedFirst(entries: FabricLoaderEntry[]): number {
  const stable = entries.findIndex((entry) => entry.loader.stable)
  return stable >= 0 ? stable : 0
}

/** Metadata services answer 400/404 for a version they do not support. */
function isEmptyMetaAnswer(error: unknown): boolean {
  const status = (error as { failure?: { httpStatus?: number }; status?: number })?.failure?.httpStatus ??
    (error as { status?: number })?.status
  if (status === 400 || status === 404) return true
  const message = error instanceof Error ? error.message : String(error)
  return /HTTP (400|404)\b/.test(message)
}

export const LOADER_NAMES: Record<Loader, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  legacyfabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt'
}

export function loaderDisplayName(loader: Loader): string {
  return LOADER_NAMES[loader] ?? loader
}

interface FabricLoaderEntry {
  loader: { version: string; stable: boolean }
}

async function loadLegacyFabricVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const entries = await cachedJson<FabricLoaderEntry[]>(
    `legacyfabric-${mcVersion}`,
    `${LEGACY_FABRIC_API}/versions/loader/${encodeURIComponent(mcVersion)}`
  )
  const recommended = recommendedFirst(entries)
  return entries.map((entry, index) => ({
    version: entry.loader.version,
    stable: entry.loader.stable,
    recommended: index === recommended,
    legacy: true
  }))
}

async function loadModernFabricVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const entries = await cachedJson<FabricLoaderEntry[]>(
    `fabric-${mcVersion}`,
    `${FABRIC_API}/versions/loader/${encodeURIComponent(mcVersion)}`
  )
  const recommended = recommendedFirst(entries)
  return entries.map((entry, index) => ({
    version: entry.loader.version,
    stable: entry.loader.stable,
    recommended: index === recommended
  }))
}

export interface FabricBranches {
  flavor: FabricFlavor | null
  versions: LoaderVersion[]
}

const fabricBranchCache = new Map<string, { at: number; value: FabricBranches }>()
const FABRIC_BRANCH_TTL = 10 * 60 * 1000

/**
 * Fabric publishes builds from two metadata services: the current one and the
 * one that keeps old Minecraft versions alive. Which of them answers for a
 * version is a fact of the metadata, so both are asked instead of guessing
 * from the version number. The branch is internal: the UI only says "Fabric".
 */
export async function fabricBranches(mcVersion: string): Promise<FabricBranches> {
  const cached = fabricBranchCache.get(mcVersion)
  if (cached && Date.now() - cached.at < FABRIC_BRANCH_TTL) return cached.value
  const [modernResult, legacyResult] = await Promise.allSettled([
    loadModernFabricVersions(mcVersion),
    loadLegacyFabricVersions(mcVersion)
  ])
  // Only a real answer (even an empty one) means "no builds". If both
  // services fail, the caller gets an error and a Retry instead of a lie.
  const modernFailed = modernResult.status === 'rejected' && !isEmptyMetaAnswer(modernResult.reason)
  const legacyFailed = legacyResult.status === 'rejected' && !isEmptyMetaAnswer(legacyResult.reason)
  if (modernFailed && legacyFailed) {
    throw legacyResult.status === 'rejected' && legacyResult.reason instanceof Error
      ? legacyResult.reason
      : new Error(`Could not load Fabric versions for Minecraft ${mcVersion}`)
  }
  const modern = modernResult.status === 'fulfilled' ? modernResult.value : []
  const legacy = legacyResult.status === 'fulfilled' ? legacyResult.value : []
  const value: FabricBranches = modern.length
    ? { flavor: 'modern', versions: modern }
    : legacy.length
      ? { flavor: 'legacy', versions: legacy }
      : { flavor: null, versions: [] }
  fabricBranchCache.set(mcVersion, { at: Date.now(), value })
  mainLog.info(
    `Fabric branches for ${mcVersion}: modern ${modern.length} build(s), legacy ${legacy.length} build(s) → ${value.flavor ?? 'none'}`
  )
  return value
}

/** Which metadata service owns Fabric for this version, or null for no builds. */
export async function fabricFlavorFor(mcVersion: string): Promise<FabricFlavor | null> {
  return (await fabricBranches(mcVersion)).flavor
}

async function loadFabricVersions(mcVersion: string): Promise<LoaderVersion[]> {
  return (await fabricBranches(mcVersion)).versions
}

/** Quilt metadata carries no stable flag; absence of a suffix means stable. */
function compareSemverDesc(a: string, b: string): number {
  const parse = (value: string): { nums: number[]; pre: string } | null => {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(value)
    if (!match) return null
    return { nums: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ?? '' }
  }
  const left = parse(a)
  const right = parse(b)
  if (!left || !right) return b.localeCompare(a, undefined, { numeric: true })
  for (let index = 0; index < 3; index++) {
    if (left.nums[index] !== right.nums[index]) return right.nums[index] - left.nums[index]
  }
  if (left.pre === right.pre) return 0
  if (!left.pre) return -1
  if (!right.pre) return 1
  return right.pre.localeCompare(left.pre, undefined, { numeric: true })
}

async function loadQuiltVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const entries = await cachedJson<FabricLoaderEntry[]>(
    `quilt-${mcVersion}`,
    `${QUILT_API}/versions/loader/${encodeURIComponent(mcVersion)}`
  )
  // Quilt's list is not ordered: the first entry can be an old beta that
  // fails on Windows paths with spaces (0.20.0-beta.9 encoded them as %20).
  // Pick the newest stable build, or the newest beta when none is stable.
  const sorted = [...entries].sort((a, b) => compareSemverDesc(a.loader.version, b.loader.version))
  const stable = sorted.find((entry) => !entry.loader.version.includes('-'))
  const recommendedVersion = (stable ?? sorted[0])?.loader.version
  return sorted.map((entry) => ({
    version: entry.loader.version,
    stable: !entry.loader.version.includes('-'),
    recommended: entry.loader.version === recommendedVersion
  }))
}

function parseMavenVersions(xml: string): string[] {
  const versions: string[] = []
  const regex = /<version>([^<]+)<\/version>/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(xml)) !== null) versions.push(match[1])
  return versions
}

/** Maven listings are large XML files that change slowly: cached in memory and on
 * disk, fetched with a 15-second limit. */
let forgeMavenCache: { at: number; versions: string[] } | null = null
let neoForgeMavenCache: { at: number; versions: string[] } | null = null
let neoForgeLegacyMavenCache: { at: number; versions: string[] } | null = null

async function readMaven(
  key: string,
  url: string,
  memory: { at: number; versions: string[] } | null
): Promise<{ at: number; versions: string[] }> {
  if (memory && Date.now() - memory.at < METADATA_TTL) return memory
  const versions = parseMavenVersions(await cachedText(key, url))
  return { at: Date.now(), versions }
}

async function forgeMavenVersions(): Promise<string[]> {
  forgeMavenCache = await readMaven('forge-maven', FORGE_METADATA, forgeMavenCache)
  return forgeMavenCache.versions
}

async function neoForgeMavenVersions(): Promise<string[]> {
  neoForgeMavenCache = await readMaven('neoforge-maven', NEOFORGE_METADATA, neoForgeMavenCache)
  return neoForgeMavenCache.versions
}

async function neoForgeLegacyMavenVersions(): Promise<string[]> {
  neoForgeLegacyMavenCache = await readMaven(
    'neoforge-1.20.1-maven',
    NEOFORGE_LEGACY_METADATA,
    neoForgeLegacyMavenCache
  )
  return neoForgeLegacyMavenCache.versions
}

let forgePromosCache: { at: number; data: Record<string, string> } | null = null

async function forgePromos(): Promise<Record<string, string>> {
  if (forgePromosCache && Date.now() - forgePromosCache.at < 20 * 60 * 1000) return forgePromosCache.data
  const data = await fetchJson<{ promos: Record<string, string> }>(
    'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json',
    {},
    1,
    METADATA_TIMEOUT
  )
  forgePromosCache = { at: Date.now(), data: data.promos }
  return data.promos
}

async function loadForgeVersions(mcVersion: string): Promise<LoaderVersion[]> {
  if (forgeNeedsJarPatch(mcVersion)) {
    mainLog.info(`Forge builds: Minecraft ${mcVersion} needs the old jar patch; not offered`)
    return []
  }
  const [all, promos] = await Promise.all([
    forgeMavenVersions(),
    forgePromos().catch(() => ({}) as Record<string, string>)
  ])
  // Both schemes publish "<minecraft>-<forge>": "1.21.1-52.1.21" and
  // "26.3-66.1.9" / "26.1.2-64.1.6". The loader version itself never has a
  // dash, so a plain prefix match is enough for both.
  const matching = all
    .filter((version) => version.startsWith(`${mcVersion}-`))
    .map((version) => version.slice(mcVersion.length + 1))
    .filter((version) => version && !version.includes('-'))
    .sort((a, b) => compareMcVersions(b, a))
  mainLog.info(
    `Forge builds: queried ${FORGE_METADATA} (${all.length} entries) — ${matching.length} build(s) for Minecraft ${mcVersion}`
  )
  const latest = promos[`${mcVersion}-latest`]
  const recommended = promos[`${mcVersion}-recommended`]
  const fallback = recommended ?? latest ?? matching[0]
  return matching.map((version) => ({
    version,
    stable: true,
    recommended: version === fallback
  }))
}

async function loadNeoForgeVersions(mcVersion: string): Promise<LoaderVersion[]> {
  if (isNeoForge1201(mcVersion)) {
    const all = await neoForgeLegacyMavenVersions()
    const versions = all
      .filter((version) => version.startsWith(`${mcVersion}-`))
      .map((version) => version.slice(mcVersion.length + 1))
      .filter((version) => version && !version.includes('-'))
      .sort((a, b) => compareMcVersions(b, a))
    mainLog.info(
      `NeoForge builds: queried ${NEOFORGE_LEGACY_METADATA} — ${versions.length} build(s) for Minecraft ${mcVersion}`
    )
    return versions.map((version, index) => ({
      version,
      stable: true,
      recommended: index === 0
    }))
  }
  const prefix = neoForgePrefix(mcVersion)
  if (!prefix) {
    mainLog.info(`NeoForge builds: Minecraft ${mcVersion} predates NeoForge 1.20.1, nothing to query`)
    return []
  }
  const all = await neoForgeMavenVersions()
  const stable = all.filter((version) => version.startsWith(prefix) && !version.includes('-'))
  // Some loader lines only ever published pre-releases; show them instead of “no builds”.
  const candidates = stable.length ? stable : all.filter((version) => version.startsWith(prefix))
  const versions = candidates.sort((a, b) => compareMcVersions(b, a))
  mainLog.info(
    `NeoForge builds: queried ${NEOFORGE_METADATA} with prefix ${prefix} (${all.length} entries) — ${versions.length} build(s) for Minecraft ${mcVersion}`
  )
  return versions.map((version, index) => ({
    version,
    stable: !version.includes('-'),
    recommended: index === 0 && !version.includes('-')
  }))
}

export async function listLoaderVersions(loader: Loader, mcVersion: string): Promise<LoaderVersion[]> {
  const started = Date.now()
  try {
    let versions: LoaderVersion[] = []
    switch (loader) {
      case 'fabric':
        versions = await loadFabricVersions(mcVersion)
        break
      case 'legacyfabric':
        versions = await loadLegacyFabricVersions(mcVersion)
        break
      case 'quilt':
        versions = await loadQuiltVersions(mcVersion)
        break
      case 'forge':
        versions = await loadForgeVersions(mcVersion)
        break
      case 'neoforge':
        versions = await loadNeoForgeVersions(mcVersion)
        break
      default:
        versions = []
    }
    mainLog.info(
      `${loader} versions for Minecraft ${mcVersion}: ${versions.length} build(s) in ${Date.now() - started} ms`
    )
    return versions
  } catch (error) {
    if (isEmptyMetaAnswer(error)) {
      mainLog.info(
        `${loader} versions for Minecraft ${mcVersion}: none (metadata answered that the version is not supported) in ${Date.now() - started} ms`
      )
      return []
    }
    mainLog.warn(
      `Could not load ${loader} versions for Minecraft ${mcVersion} after ${Date.now() - started} ms`,
      error
    )
    throw error
  }
}

const matrixCache = new Map<string, { at: number; value: LoaderMatrix }>()

/**
 * One answer per Minecraft version saying which loaders really have builds.
 * The five metadata services are queried in parallel and cached for ten
 * minutes, so switching versions back and forth stays instant.
 */
export async function loaderMatrix(mcVersion: string): Promise<LoaderMatrix> {
  const cached = matrixCache.get(mcVersion)
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.value
  const count = async (loader: Loader): Promise<number> => {
    try {
      return (await listLoaderVersions(loader, mcVersion)).length
    } catch {
      return 0
    }
  }
  const branches = await fabricBranches(mcVersion).catch(() => ({ flavor: null, versions: [] }) as FabricBranches)
  const [quilt, forge, neoforge] = await Promise.all([
    count('quilt'),
    count('forge'),
    count('neoforge')
  ])
  // The branch that owns this version provides the builds; the other one is
  // never counted in its place.
  const value = buildLoaderMatrix(mcVersion, {
    fabric: branches.flavor === 'modern' ? branches.versions.length : 0,
    legacyfabric: branches.flavor === 'legacy' ? branches.versions.length : 0,
    quilt,
    forge,
    neoforge
  })
  matrixCache.set(mcVersion, { at: Date.now(), value })
  mainLog.info(
    `Loader matrix for ${mcVersion}: ${Object.values(value)
      .filter((entry) => entry.available)
      .map((entry) => `${entry.label}${entry.legacy ? ' (legacy)' : ''}`)
      .join(', ')}`
  )
  return value
}

/**
 * Runs a Forge/NeoForge installer and always settles. The exit code, signal and
 * tail of the output are logged so a stuck or failed install is diagnosable
 * from launcher.log, and 'close' (not 'exit') is used so stdout is complete.
 */
function runInstaller(
  javaPath: string,
  jarPath: string,
  installDir: string,
  label = 'Loader',
  onLine?: (line: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    ensureDir(installDir)
    const profilesFile = path.join(installDir, 'launcher_profiles.json')
    if (!fs.existsSync(profilesFile)) {
      fs.writeFileSync(profilesFile, JSON.stringify({ profiles: {}, settings: {}, version: 3 }, null, 2))
    }
    const started = Date.now()
    mainLog.info(`Running ${label} installer: ${path.basename(jarPath)} (java ${javaPath})`)
    const child = spawn(javaPath, ['-jar', jarPath, '--installClient', installDir], { windowsHide: true })
    let output = ''
    let settled = false
    const settle = (finish: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      finish()
    }
    const append = (chunk: Buffer): void => {
      const text = chunk.toString()
      output += text
      if (!onLine) return
      for (const line of text.split(/\r?\n/)) {
        const clean = line.trim()
        if (clean) onLine(clean)
      }
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    const timer = setTimeout(() => {
      mainLog.warn(`${label} installer timed out after 10 minutes; killing the process`)
      child.kill()
      settle(() => reject(new Error(`${label} installer timed out. Check your Java installation and try again.`)))
    }, 10 * 60 * 1000)
    child.on('error', (error) => {
      mainLog.warn(`${label} installer could not start`, error)
      settle(() => reject(error))
    })
    child.on('close', (code, signal) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1)
      mainLog.info(
        `${label} installer finished with exit code ${code ?? 'null'}${signal ? ` (signal ${signal})` : ''} after ${seconds}s`
      )
      if (output.trim()) mainLog.info(`${label} installer output (tail):\n${output.slice(-2000)}`)
      settle(() => {
        if (code === 0) resolve()
        else reject(new Error(`${label} installer failed (exit ${code ?? signal}).\n${output.slice(-1200)}`))
      })
    })
  })
}

function installDir(): string {
  return path.join(DATA_DIR, 'minecraft')
}

async function installFabricLike(
  loader: 'fabric' | 'legacyfabric' | 'quilt',
  mcVersion: string,
  loaderVersion: string
): Promise<string> {
  const base = loader === 'quilt' ? QUILT_API : loader === 'legacyfabric' ? LEGACY_FABRIC_API : FABRIC_API
  const profile = await fetchJson<Record<string, unknown>>(
    `${base}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`
  )
  const id = `${mcVersion}-${loader}-${loaderVersion}`
  profile.id = id
  profile.inheritsFrom = mcVersion
  const dir = ensureDir(path.join(VERSIONS_DIR, id))
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(profile, null, 2))
  return id
}

/**
 * Forge 1.6–1.12.2 installers do not all accept --installClient (1.8.9 answered
 * "'installClient' is not a recognized option"). Their installer jar already
 * contains the whole profile: install_profile.json with versionInfo (old
 * format) or version.json (1.12.x), plus the Forge jar. Writing that version
 * file and extracting the bundled jars is the entire client install; there are
 * no processors to run before 1.13.
 */
async function installLegacyForge(
  mcVersion: string,
  loaderVersion: string,
  jarPath: string
): Promise<string> {
  const id = `${mcVersion}-forge-${loaderVersion}`
  const existing = path.join(VERSIONS_DIR, id, `${id}.json`)
  if (fs.existsSync(existing)) return id
  if (!fs.existsSync(jarPath)) throw new Error('The Forge installer file is missing.')
  const zip = new AdmZip(jarPath)
  const profileEntry = zip.getEntry('install_profile.json')
  if (!profileEntry) throw new Error('The Forge installer has no install_profile.json.')
  let profile: Record<string, unknown>
  try {
    profile = JSON.parse(profileEntry.getData().toString('utf8')) as Record<string, unknown>
  } catch {
    throw new Error('The Forge install_profile.json cannot be read.')
  }
  const versionEntry = zip.getEntry('version.json')
  let versionJson: Record<string, unknown>
  if (versionEntry) {
    versionJson = JSON.parse(versionEntry.getData().toString('utf8')) as Record<string, unknown>
  } else if (profile.versionInfo && typeof profile.versionInfo === 'object') {
    versionJson = JSON.parse(JSON.stringify(profile.versionInfo)) as Record<string, unknown>
  } else {
    throw new Error('The Forge installer has no version profile to install.')
  }
  const install = (profile.install ?? {}) as { path?: string; filePath?: string }
  const libraries = Array.isArray(versionJson.libraries)
    ? (versionJson.libraries as Record<string, unknown>[])
    : []

  const writeBundled = (entryName: string, relative: string): Buffer => {
    const entry = zip.getEntry(entryName)
    if (!entry) throw new Error(`The Forge installer is missing ${entryName}.`)
    const data = entry.getData()
    const target = path.join(LIBRARIES_DIR, relative)
    ensureDir(path.dirname(target))
    fs.writeFileSync(target, data)
    return data
  }

  // Old format (1.6–1.8.9): the Forge library is the universal jar inside the
  // installer, and the profile only names its Maven coordinate.
  if (install.filePath && install.path) {
    const library = libraries.find((entry) => entry.name === install.path)
    const artifact = (library?.downloads as { artifact?: Record<string, unknown> } | undefined)?.artifact
    if (library && !artifact) {
      const [group, name, version] = install.path.split(':')
      if (group && name && version) {
        const relative = `${group.replace(/\./g, '/')}/${name}/${version}/${install.filePath}`
        const data = writeBundled(install.filePath, relative)
        library.downloads = {
          artifact: {
            path: relative,
            url: '',
            sha1: crypto.createHash('sha1').update(data).digest('hex'),
            size: data.length
          }
        }
      }
    }
  }

  // 1.12.x format: libraries carry a download entry with an empty URL, and
  // the jar sits under maven/ inside the installer.
  for (const library of libraries) {
    const artifact = (library.downloads as { artifact?: Record<string, unknown> } | undefined)?.artifact
    if (!artifact || artifact.url) continue
    const relative = String(artifact.path ?? '')
    if (!relative) continue
    const entry =
      zip.getEntry(`maven/${relative}`) ?? zip.getEntry(path.basename(relative))
    if (!entry) continue
    const data = writeBundled(entry.entryName, relative)
    artifact.sha1 = crypto.createHash('sha1').update(data).digest('hex')
    artifact.size = data.length
  }

  versionJson.id = id
  versionJson.inheritsFrom = mcVersion
  const dir = ensureDir(path.join(VERSIONS_DIR, id))
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(versionJson, null, 2))
  mainLog.info(`Installed legacy Forge ${loaderVersion} for Minecraft ${mcVersion} from the installer profile`)
  return id
}

async function installForge(mcVersion: string, loaderVersion: string, onProgress?: (p: ProgressInfo) => void): Promise<string> {
  const id = `${mcVersion}-forge-${loaderVersion}`
  const existing = path.join(VERSIONS_DIR, id, `${id}.json`)
  if (fs.existsSync(existing)) return id
  if (forgeNeedsJarPatch(mcVersion)) {
    throw new Error(
      `Forge ${loaderVersion} for Minecraft ${mcVersion} is not available: Forge 1.5.2 and older modify the Minecraft jar, which this launcher does not do.`
    )
  }

  // "1.21.1-52.0.0" for legacy releases, "26.1.0.5" for the calendar scheme.
  const artifact = forgeArtifact(mcVersion, loaderVersion)
  const jarName = `forge-${artifact}-installer.jar`
  const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${artifact}/${jarName}`
  const jarPath = path.join(ensureDir(path.join(RUNTIMES_DIR, 'installers')), jarName)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Downloading Forge installer...' })
  mainLog.info(`Forge installer: ${url}`)
  await downloadToFile(url, jarPath, {
    label: `Forge ${loaderVersion} installer`,
    detail: 'Loader installer',
    kind: 'game'
  })

  if (compareMcVersions(mcVersion, '1.13') < 0) {
    onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Installing Forge from its profile...' })
    return installLegacyForge(mcVersion, loaderVersion, jarPath)
  }

  const javaStarted = Date.now()
  const java = await ensureJava(javaMajorFor(mcVersion), null)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Running Forge installer...' })
  await runInstaller(java.path, jarPath, installDir(), 'Forge', (line) =>
    onProgress?.({ stage: 'loader', current: 0, total: 1, detail: `Forge installer: ${line.slice(0, 80)}` })
  )
  mainLog.info(`Forge installer step took ${Date.now() - javaStarted} ms`)

  const installed = path.join(VERSIONS_DIR, id, `${id}.json`)
  if (!fs.existsSync(installed)) {
    const fallback = findInstalledForge(mcVersion, 'forge')
    if (!fallback) throw new Error('Forge installer finished but no version file was found.')
    return fallback
  }
  return id
}

/** Java major Minecraft itself needs, used to run the Forge/NeoForge installer. */
export function javaMajorFor(mcVersion: string): number {
  const parsed = parseMcVersion(mcVersion)
  if (!parsed) return 21
  // Calendar releases (26.x) run Java 25.
  if (parsed.scheme === 'calendar') return parsed.major >= 26 ? 25 : 21
  const minor = parsed.minor
  if (minor >= 21 || (minor === 20 && parsed.patch >= 5)) return 21
  if (minor === 17) return 16
  if (minor >= 18) return 17
  return 8
}

function findInstalledForge(mcVersion: string, loader: 'forge' | 'neoforge'): string | null {
  if (!fs.existsSync(VERSIONS_DIR)) return null
  for (const entry of fs.readdirSync(VERSIONS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (!entry.name.toLowerCase().includes(loader)) continue
    const jsonPath = path.join(VERSIONS_DIR, entry.name, `${entry.name}.json`)
    if (!fs.existsSync(jsonPath)) continue
    try {
      const json = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as { inheritsFrom?: string; id: string }
      if (json.inheritsFrom === mcVersion) return json.id
    } catch {
      continue
    }
  }
  return null
}

async function installNeoForge(mcVersion: string, loaderVersion: string, onProgress?: (p: ProgressInfo) => void): Promise<string> {
  const id = `${mcVersion}-neoforge-${loaderVersion}`
  const existing = path.join(VERSIONS_DIR, id, `${id}.json`)
  if (fs.existsSync(existing)) return id

  const legacy1201 = isNeoForge1201(mcVersion)
  const artifact = legacy1201 ? `${mcVersion}-${loaderVersion}` : loaderVersion
  const jarName = legacy1201
    ? `forge-${artifact}-installer.jar`
    : `neoforge-${loaderVersion}-installer.jar`
  const base = legacy1201
    ? `https://maven.neoforged.net/releases/net/neoforged/forge/${artifact}`
    : `https://maven.neoforged.net/releases/net/neoforged/neoforge/${loaderVersion}`
  const jarPath = path.join(ensureDir(path.join(RUNTIMES_DIR, 'installers')), jarName)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Downloading NeoForge installer...' })
  await downloadToFile(`${base}/${jarName}`, jarPath, {
    label: `NeoForge ${loaderVersion} installer`,
    detail: 'Loader installer',
    kind: 'game'
  })

  const java = await ensureJava(javaMajorFor(mcVersion), null)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Running NeoForge installer...' })
  await runInstaller(java.path, jarPath, installDir(), 'NeoForge', (line) =>
    onProgress?.({ stage: 'loader', current: 0, total: 1, detail: `NeoForge installer: ${line.slice(0, 80)}` })
  )

  const fallback =
    findInstalledForge(mcVersion, 'neoforge') ??
    (legacy1201 ? findInstalledForge(mcVersion, 'forge') : null)
  if (!fallback) throw new Error('NeoForge installer finished but no version file was found.')

  const sourceJson = path.join(VERSIONS_DIR, fallback, `${fallback}.json`)
  const json = JSON.parse(fs.readFileSync(sourceJson, 'utf-8')) as Record<string, unknown>
  json.id = id
  json.inheritsFrom = mcVersion
  const dir = ensureDir(path.join(VERSIONS_DIR, id))
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(json, null, 2))
  return id
}

/**
 * Explains a missing loader using the loaders that really answered the matrix
 * for this version, so it never recommends Quilt or NeoForge for 1.9.
 */
export function noLoaderBuildsMessage(
  loader: Loader,
  mcVersion: string,
  alternatives: Loader[] = []
): string {
  const usable = alternatives.filter((entry) => entry !== 'vanilla' && entry !== loader)
  if (!usable.length) {
    return `${loaderDisplayName(loader)} has no builds for Minecraft ${mcVersion}. Vanilla works, or pick a different Minecraft version.`
  }
  return `${loaderDisplayName(loader)} has no builds for Minecraft ${mcVersion}. Try ${suggestionLabel(
    usable
  )} instead, or pick a different Minecraft version.`
}

export async function installLoader(
  mcVersion: string,
  loader: Loader,
  loaderVersion: string | undefined,
  onProgress?: (p: ProgressInfo) => void
): Promise<string | undefined> {
  if (loader === 'vanilla') return undefined

  // Fabric must be installed from the branch that owns this version, even when
  // an old instance still carries the other label.
  let actual = loader
  if (loader === 'fabric' || loader === 'legacyfabric') {
    const flavor = await fabricFlavorFor(mcVersion)
    if (flavor) actual = flavor === 'legacy' ? 'legacyfabric' : 'fabric'
  }

  let version = loaderVersion
  if (!version) {
    const versions = await listLoaderVersions(actual, mcVersion)
    version = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
  }
  if (!version) {
    const requested = loader === 'legacyfabric' ? 'fabric' : loader
    const matrix = await loaderMatrix(mcVersion)
    throw new Error(
      noLoaderBuildsMessage(requested, mcVersion, suggestedLoaders(matrix))
    )
  }

  await fetchVersionJson(mcVersion).catch(() => undefined)
  const started = Date.now()
  let installed: string | undefined
  switch (actual) {
    case 'fabric':
    case 'legacyfabric':
    case 'quilt':
      installed = await installFabricLike(actual, mcVersion, version)
      break
    case 'forge':
      installed = await installForge(mcVersion, version, onProgress)
      break
    case 'neoforge':
      installed = await installNeoForge(mcVersion, version, onProgress)
      break
    default:
      installed = undefined
  }
  mainLog.info(
    `Loader ${actual} ${version} for Minecraft ${mcVersion} installed in ${Date.now() - started} ms`
  )
  return installed
}

export { LIBRARIES_DIR }
