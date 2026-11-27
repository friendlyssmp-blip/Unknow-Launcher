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
const QUILT_API = 'https://meta.quiltmc.org/v3'
const FORGE_METADATA = 'https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml'
const NEOFORGE_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'

interface FabricLoaderEntry {
  loader: { version: string; stable: boolean }
}

async function loadFabricVersions(mcVersion: string): Promise<LoaderVersion[]> {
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
  loader: 'fabric' | 'quilt',
  mcVersion: string,
  loaderVersion: string
): Promise<string> {
  const base = loader === 'fabric' ? FABRIC_API : QUILT_API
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

  const requiredJava = mcVersion.startsWith('1.17') || mcVersion.startsWith('1.18') ? 17 : mcVersion.startsWith('1.20.5') || mcVersion.startsWith('1.21') ? 21 : 8
  const java = await ensureJava(requiredJava, null)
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

  const java = await ensureJava(21, null)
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
  if (!version) throw new Error(`No ${loader} versions are available for Minecraft ${mcVersion}.`)

  await fetchVersionJson(mcVersion).catch(() => undefined)

  switch (loader) {
    case 'fabric':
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
