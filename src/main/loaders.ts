import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DATA_DIR, LIBRARIES_DIR, RUNTIMES_DIR, VERSIONS_DIR, ensureDir } from './paths'
import { downloadToFile, fetchJson, fetchWithRetry } from './net'
import { ensureJava } from './java'
import { fetchVersionJson } from './minecraft'
import { mainLog } from './logger'
import type { Loader, LoaderVersion, ProgressInfo } from '../shared/types'

const FABRIC_API = 'https://meta.fabricmc.net/v2'
const LEGACY_FABRIC_API = 'https://meta.legacyfabric.net/v2'
const QUILT_API = 'https://meta.quiltmc.org/v3'
const FORGE_METADATA = 'https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml'
const NEOFORGE_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'

export const LOADER_NAMES: Record<Loader, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  legacyfabric: 'Legacy Fabric',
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
  const match = /^1\.(\d+)/.exec(mcVersion.trim())
  return match ? Number(match[1]) : null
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
  const matching = all
    .filter((version) => version.startsWith(`${mcVersion}-`))
    .map((version) => version.slice(mcVersion.length + 1))
    .filter((version) => !version.includes('-'))
    .reverse()
  const latest = promos[`${mcVersion}-latest`]
  const recommended = promos[`${mcVersion}-recommended`]
  return matching.map((version) => ({
    version,
    stable: true,
    recommended: version === recommended || (!recommended && version === latest)
  }))
}

function neoForgePrefix(mcVersion: string): string | null {
  const match = mcVersion.match(/^1\.(\d+)(?:\.(\d+))?$/)
  if (!match) return null
  const minor = Number(match[1])
  const patch = Number(match[2] ?? 0)
  if (minor < 20 || (minor === 20 && patch < 2)) return null
  return `${minor}.${patch}.`
}

async function loadNeoForgeVersions(mcVersion: string): Promise<LoaderVersion[]> {
  const prefix = neoForgePrefix(mcVersion)
  if (!prefix) return []
  const xml = await fetchText(NEOFORGE_METADATA)
  const versions = parseMavenVersions(xml)
    .filter((version) => version.startsWith(prefix) && !version.includes('-'))
    .reverse()
  return versions.map((version, index) => ({ version, stable: true, recommended: index === 0 }))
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
    mainLog.warn(`Could not load ${loader} versions`, error)
    return []
  }
}

function runInstaller(javaPath: string, jarPath: string, installDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ensureDir(installDir)
    const profilesFile = path.join(installDir, 'launcher_profiles.json')
    if (!fs.existsSync(profilesFile)) {
      fs.writeFileSync(profilesFile, JSON.stringify({ profiles: {}, settings: {}, version: 3 }, null, 2))
    }
    const child = spawn(javaPath, ['-jar', jarPath, '--installClient', installDir], { windowsHide: true })
    let output = ''
    child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()))
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Loader installer timed out. Check your Java installation.'))
    }, 10 * 60 * 1000)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`Loader installer failed (exit ${code}).\n${output.slice(-1200)}`))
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

  const jarName = `forge-${mcVersion}-${loaderVersion}-installer.jar`
  const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${mcVersion}-${loaderVersion}/${jarName}`
  const jarPath = path.join(ensureDir(path.join(RUNTIMES_DIR, 'installers')), jarName)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Downloading Forge installer...' })
  await downloadToFile(url, jarPath, {
    label: `Forge ${loaderVersion} installer`,
    detail: 'Loader installer',
    kind: 'game'
  })

  const java = await ensureJava(javaMajorFor(mcVersion), null)
  onProgress?.({ stage: 'loader', current: 0, total: 1, detail: 'Running Forge installer...' })
  await runInstaller(java.path, jarPath, installDir())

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
  const minor = minorVersion(mcVersion)
  if (minor === null) return 21
  if (minor >= 21 || (minor === 20 && /^1\.20\.[5-9]/.test(mcVersion))) return 21
  if (minor >= 17) return 17
  if (minor === 16) return 8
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
  await runInstaller(java.path, jarPath, installDir())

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
