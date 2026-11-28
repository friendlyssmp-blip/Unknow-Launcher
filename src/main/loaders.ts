import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DATA_DIR, LIBRARIES_DIR, RUNTIMES_DIR, VERSIONS_DIR, ensureDir } from './paths'
import { downloadToFile, fetchJson, fetchWithRetry } from './net'
import { ensureJava } from './java'
import { fetchVersionJson } from './minecraft'
import { mainLog } from './logger'
import {
  compareMcVersions,
  forgeArtifact,
  legacyMinor,
  neoForgePrefix,
  parseMcVersion
} from '../shared/mcVersion'
import type { Loader, LoaderVersion, ProgressInfo } from '../shared/types'
import { buildLoaderMatrix, type LoaderMatrix } from '../shared/loaderMatrix'

const FABRIC_API = 'https://meta.fabricmc.net/v2'
const LEGACY_FABRIC_API = 'https://meta.legacyfabric.net/v2'
const QUILT_API = 'https://meta.quiltmc.org/v3'
// files.minecraftforge.net serves the website and promotions JSON, but its
// /maven-metadata.xml now returns 404. The maven host is the canonical one and
// lists every artifact, including calendar releases such as 26.3-66.1.9.
const FORGE_METADATA = 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml'
const NEOFORGE_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'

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

function minorVersion(mcVersion: string): number | null {
  return legacyMinor(mcVersion)
}

/** Vanilla Fabric never shipped builds before 1.14, so those versions use Legacy Fabric. */
export function isLegacyFabricEra(mcVersion: string): boolean {
  const minor = minorVersion(mcVersion)
  return minor !== null && minor < 14
}

async function loadLegacyFabricVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const entries = await fetchJson<FabricLoaderEntry[]>(
    `${LEGACY_FABRIC_API}/versions/loader/${encodeURIComponent(mcVersion)}`
  )
  return entries.map((entry, index) => ({
    version: entry.loader.version,
    stable: entry.loader.stable,
    recommended: index === 0,
    legacy: true
  }))
}

async function loadFabricVersions(mcVersion: string): Promise<LoaderVersion[]> {
  if (isLegacyFabricEra(mcVersion)) {
    try {
      const legacy = await loadLegacyFabricVersions(mcVersion)
      if (legacy.length) return legacy
    } catch {
      // fall through to vanilla Fabric, which may still have a build
    }
  }
  const entries = await fetchJson<FabricLoaderEntry[]>(`${FABRIC_API}/versions/loader/${encodeURIComponent(mcVersion)}`)
  return entries.map((entry, index) => ({
    version: entry.loader.version,
    stable: entry.loader.stable,
    recommended: index === 0
  }))
}

async function loadQuiltVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const entries = await fetchJson<FabricLoaderEntry[]>(`${QUILT_API}/versions/loader/${encodeURIComponent(mcVersion)}`)
  return entries.map((entry, index) => ({
    version: entry.loader.version,
    stable: entry.loader.stable,
    recommended: index === 0
  }))
}

function parseMavenVersions(xml: string): string[] {
  const versions: string[] = []
  const regex = /<version>([^<]+)<\/version>/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(xml)) !== null) versions.push(match[1])
  return versions
}

async function fetchText(url: string): Promise<string> {
  const response = await fetchWithRetry(url)
  if (!response.ok) throw new Error(`Failed to load ${url}`)
  return response.text()
}

let forgePromosCache: { at: number; data: Record<string, string> } | null = null

async function forgePromos(): Promise<Record<string, string>> {
  if (forgePromosCache && Date.now() - forgePromosCache.at < 20 * 60 * 1000) return forgePromosCache.data
  const data = await fetchJson<{ promos: Record<string, string> }>(
    'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
  )
  forgePromosCache = { at: Date.now(), data: data.promos }
  return data.promos
}

async function loadForgeVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const [xml, promos] = await Promise.all([
    fetchText(FORGE_METADATA),
    forgePromos().catch(() => ({}) as Record<string, string>)
  ])
  const all = parseMavenVersions(xml)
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
  return matching.map((version) => ({
    version,
    stable: true,
    recommended: version === recommended || (!recommended && version === latest)
  }))
}

async function loadNeoForgeVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const prefix = neoForgePrefix(mcVersion)
  if (!prefix) {
    mainLog.info(`NeoForge builds: Minecraft ${mcVersion} predates NeoForge 1.20.2, nothing to query`)
    return []
  }
  const xml = await fetchText(NEOFORGE_METADATA)
  const all = parseMavenVersions(xml)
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
  try {
    switch (loader) {
      case 'fabric':
        return await loadFabricVersions(mcVersion)
      case 'legacyfabric':
        return await loadLegacyFabricVersions(mcVersion)
      case 'quilt':
        return await loadQuiltVersions(mcVersion)
      case 'forge':
        return await loadForgeVersions(mcVersion)
      case 'neoforge':
        return await loadNeoForgeVersions(mcVersion)
      default:
        return []
    }
  } catch (error) {
    mainLog.warn(`Could not load ${loader} versions for Minecraft ${mcVersion}`, error)
    return []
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
  const [fabric, legacy, quilt, forge, neoforge] = await Promise.all([
    count('fabric'),
    count('legacyfabric'),
    count('quilt'),
    count('forge'),
    count('neoforge')
  ])
  const value = buildLoaderMatrix(mcVersion, {
    // For old versions the Fabric answer already came from Legacy Fabric, so it
    // must not be counted twice.
    fabric: isLegacyFabricEra(mcVersion) && legacy > 0 ? 0 : fabric,
    legacyfabric: legacy,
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
function runInstaller(javaPath: string, jarPath: string, installDir: string, label = 'Loader'): Promise<void> {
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
    child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()))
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

async function installForge(mcVersion: string, loaderVersion: string, onProgress?: (p: ProgressInfo) => void): Promise<string> {
  const id = `${mcVersion}-forge-${loaderVersion}`
  const existing = path.join(VERSIONS_DIR, id, `${id}.json`)
  if (fs.existsSync(existing)) return id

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

  const java = await ensureJava(javaMajorFor(mcVersion), null)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Running Forge installer...' })
  await runInstaller(java.path, jarPath, installDir(), 'Forge')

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
  // Calendar releases (26.x) always target a modern runtime.
  if (parsed.scheme === 'calendar') return 21
  const minor = parsed.minor
  if (minor >= 21 || (minor === 20 && /^1\.20\.[5-9]/.test(mcVersion))) return 21
  if (minor >= 17) return 17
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

  const jarName = `neoforge-${loaderVersion}-installer.jar`
  const url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${loaderVersion}/${jarName}`
  const jarPath = path.join(ensureDir(path.join(RUNTIMES_DIR, 'installers')), jarName)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Downloading NeoForge installer...' })
  await downloadToFile(url, jarPath, {
    label: `NeoForge ${loaderVersion} installer`,
    detail: 'Loader installer',
    kind: 'game'
  })

  const java = await ensureJava(javaMajorFor(mcVersion), null)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Running NeoForge installer...' })
  await runInstaller(java.path, jarPath, installDir(), 'NeoForge')

  const fallback = findInstalledForge(mcVersion, 'neoforge')
  if (!fallback) throw new Error('NeoForge installer finished but no version file was found.')

  const sourceJson = path.join(VERSIONS_DIR, fallback, `${fallback}.json`)
  const json = JSON.parse(fs.readFileSync(sourceJson, 'utf-8')) as Record<string, unknown>
  json.id = id
  json.inheritsFrom = mcVersion
  const dir = ensureDir(path.join(VERSIONS_DIR, id))
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(json, null, 2))
  return id
}

/** Suggests a loader that actually ships builds for this Minecraft version. */
export function loaderSuggestion(loader: Loader, mcVersion: string): string {
  const alternatives: Partial<Record<Loader, string>> = {
    forge: 'NeoForge or Fabric',
    neoforge: 'Forge or Fabric',
    quilt: 'Fabric',
    fabric: 'Quilt or NeoForge',
    legacyfabric: 'Quilt or NeoForge'
  }
  const minor = minorVersion(mcVersion)
  if (loader === 'forge' && minor !== null && minor >= 20) return 'NeoForge or Fabric'
  return alternatives[loader] ?? 'another Minecraft version'
}

export function noLoaderBuildsMessage(loader: Loader, mcVersion: string): string {
  return `${loaderDisplayName(loader)} has no builds for Minecraft ${mcVersion}. Try ${loaderSuggestion(
    loader,
    mcVersion
  )}, or pick a different Minecraft version.`
}

export async function installLoader(
  mcVersion: string,
  loader: Loader,
  loaderVersion: string | undefined,
  onProgress?: (p: ProgressInfo) => void
): Promise<string | undefined> {
  if (loader === 'vanilla') return undefined

  let version = loaderVersion
  if (!version) {
    const versions = await listLoaderVersions(loader, mcVersion)
    version = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
  }
  if (!version) throw new Error(noLoaderBuildsMessage(loader, mcVersion))

  await fetchVersionJson(mcVersion).catch(() => undefined)

  switch (loader) {
    case 'fabric':
    case 'legacyfabric':
    case 'quilt':
      return installFabricLike(loader, mcVersion, version)
    case 'forge':
      return installForge(mcVersion, version, onProgress)
    case 'neoforge':
      return installNeoForge(mcVersion, version, onProgress)
    default:
      return undefined
  }
}

export { LIBRARIES_DIR }
