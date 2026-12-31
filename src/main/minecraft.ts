import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import AdmZip from 'adm-zip'
import { ASSETS_DIR, DATA_DIR, LIBRARIES_DIR, LOGS_DIR, VERSIONS_DIR, cacheDir, ensureDir } from './paths'
import { downloadToFile, fetchJson, pool, sha1File, verifySha1 } from './net'
import { mainLog } from './logger'
import type { Account, Instance, JavaInfo, LogLine, PlayEvent, ProgressInfo, VersionSummary } from '../shared/types'
import { ensureJava } from './java'

interface Rule {
  action: 'allow' | 'disallow'
  os?: { name?: string; arch?: string; version?: string }
  features?: Record<string, boolean>
}

interface LibraryDownload {
  path: string
  sha1: string
  size: number
  url: string
}

interface Library {
  name: string
  rules?: Rule[]
  natives?: Record<string, string>
  extract?: { exclude?: string[] }
  downloads?: {
    artifact?: LibraryDownload
    classifiers?: Record<string, LibraryDownload>
  }
  url?: string
  sha1?: string
  size?: number
}

export interface VersionJson {
  id: string
  type: string
  inheritsFrom?: string
  mainClass: string
  assets: string
  assetIndex?: { id: string; sha1: string; size: number; url: string; totalSize?: number }
  downloads?: { client: LibraryDownload; server?: LibraryDownload }
  libraries: Library[]
  arguments?: { game: (string | { rules?: Rule[]; value: string | string[] })[]; jvm: (string | { rules?: Rule[]; value: string | string[] })[] }
  minecraftArguments?: string
  javaVersion?: { component: string; majorVersion: number }
  logging?: { client?: { argument: string; file: { id: string; sha1: string; size: number; url: string } } }
  releaseTime?: string
  time?: string
}

interface ManifestEntry {
  id: string
  type: string
  url: string
  time: string
  releaseTime: string
}

interface Manifest {
  latest: { release: string; snapshot: string }
  versions: ManifestEntry[]
}

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const RESOURCES_URL = 'https://resources.download.minecraft.net'
const MANIFEST_TTL = 30 * 60 * 1000

let manifestCache: Manifest | null = null

export async function getManifest(force = false): Promise<Manifest> {
  if (!force && manifestCache) return manifestCache
  const cacheFile = path.join(cacheDir(), 'version_manifest_v2.json')
  if (!force && fs.existsSync(cacheFile)) {
    try {
      const stat = fs.statSync(cacheFile)
      if (Date.now() - stat.mtimeMs < MANIFEST_TTL) {
        manifestCache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as Manifest
        return manifestCache
      }
    } catch {
      // ignore corrupt cache
    }
  }
  try {
    const manifest = await fetchJson<Manifest>(MANIFEST_URL, {}, 1, 15000)
    ensureDir(cacheDir())
    fs.writeFileSync(cacheFile, JSON.stringify(manifest))
    manifestCache = manifest
    return manifest
  } catch (error) {
    if (fs.existsSync(cacheFile)) {
      manifestCache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as Manifest
      return manifestCache
    }
    throw error
  }
}

export async function listVersions(type: 'release' | 'snapshot' | 'all' = 'all'): Promise<VersionSummary[]> {
  const manifest = await getManifest()
  return manifest.versions
    .filter((version) => (type === 'all' ? true : version.type === type))
    .map((version) => ({ id: version.id, type: version.type as VersionSummary['type'], releaseTime: version.releaseTime }))
}

export async function fetchVersionJson(id: string): Promise<VersionJson> {
  const manifest = await getManifest()
  const entry = manifest.versions.find((version) => version.id === id)
  if (!entry) throw new Error(`Minecraft version ${id} not found`)
  const json = await fetchJson<VersionJson>(entry.url)
  const dir = ensureDir(path.join(VERSIONS_DIR, id))
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(json, null, 2))
  return json
}

export async function getVersionJson(id: string): Promise<VersionJson> {
  const local = path.join(VERSIONS_DIR, id, `${id}.json`)
  if (fs.existsSync(local)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(local, 'utf-8')) as VersionJson
      if (parsed.id === id) return parsed
    } catch {
      // fall through to refetch
    }
  }
  return fetchVersionJson(id)
}

function ruleMatches(rule: Rule): boolean {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== 'windows') return false
    if (rule.os.arch && rule.os.arch !== 'x86' && process.arch === 'x64') return false
  }
  if (rule.features) {
    for (const [feature, expected] of Object.entries(rule.features)) {
      const actual = feature === 'has_custom_resolution' || feature === 'is_demo_user' ? false : false
      if (actual !== expected) return false
    }
  }
  return true
}

export function isAllowed(rules?: Rule[], features: Record<string, boolean> = {}): boolean {
  if (!rules || rules.length === 0) return true
  let allowed = false
  for (const rule of rules) {
    let matches = true
    if (rule.os?.name && rule.os.name !== 'windows') matches = false
    if (rule.os?.arch) {
      const arch = rule.os.arch
      if (arch === 'x86' && process.arch !== 'ia32') matches = false
      if (arch === 'x86_64' && process.arch !== 'x64') matches = false
      if (arch === 'arm64' && process.arch !== 'arm64') matches = false
    }
    if (rule.features) {
      for (const [key, value] of Object.entries(rule.features)) {
        if ((features[key] ?? false) !== value) matches = false
      }
    }
    if (matches) allowed = rule.action === 'allow'
  }
  return allowed
}

function libraryRelativePath(name: string): string {
  const [group, artifact, version, classifier] = name.split(':')
  const groupPath = group.replace(/\./g, '/')
  const suffix = classifier ? `-${classifier}` : ''
  return `${groupPath}/${artifact}/${version}/${artifact}-${version}${suffix}.jar`
}

export function libraryPath(library: Library): string {
  return path.join(LIBRARIES_DIR, library.downloads?.artifact?.path ?? libraryRelativePath(library.name))
}

/**
 * A natives-only library has classifiers but no main artifact, so its bare
 * Maven coordinate does not exist. 1.12.2 ships lwjgl-platform and
 * jinput-platform exactly like that; asking libraries.minecraft.net for the
 * .jar returned HTTP 404 and Play failed on the libraries step. Only the
 * classifier archives are real for these entries.
 */
function nativeOnly(library: Library): boolean {
  if (library.downloads?.artifact) return false
  const classifiers = library.downloads?.classifiers
  return Boolean(library.natives) && Boolean(classifiers && Object.keys(classifiers).length)
}

function mavenUrl(base: string, relative: string): string {
  // "https://maven.legacyfabric.net" and ".../v2" both appear without a slash;
  // joining them naively produced …netnet/… and a 404.
  return `${base.endsWith('/') ? base : `${base}/`}${relative}`
}

async function downloadLibraries(json: VersionJson, onProgress?: (info: ProgressInfo) => void): Promise<{ archive: string; exclude: string[] }[]> {
  const nativesFiles: { archive: string; exclude: string[] }[] = []
  const libraries = (json.libraries ?? []).filter((library) => isAllowed(library.rules))
  let completed = 0
  let lastReport = 0
  // 8 at most: the target disk is a HDD and more parallel writes just thrash.
  await pool(libraries, 8, async (library) => {
    try {
      const artifact = library.downloads?.artifact
      if (artifact) {
        const dest = path.join(LIBRARIES_DIR, artifact.path)
        if (!artifact.url) {
          // Forge ships patched jars with an empty URL; the installer or the
          // legacy profile wrote the file already.
          if (!fs.existsSync(dest) || (artifact.sha1 && !(await verifySha1(dest, artifact.sha1)))) {
            throw new Error(
              `The library ${path.basename(artifact.path)} is missing. Reinstall the loader.`
            )
          }
        } else {
          await downloadToFile(artifact.url, dest, {
            sha1: artifact.sha1,
            size: artifact.size,
            label: `Library ${path.basename(artifact.path)}`,
            detail: 'Minecraft library',
            kind: 'library'
          })
        }
      } else if (library.name.includes(':') && !nativeOnly(library)) {
        const rel = libraryRelativePath(library.name)
        const dest = path.join(LIBRARIES_DIR, rel)
        if (!fs.existsSync(dest) || (library.sha1 && !(await verifySha1(dest, library.sha1)))) {
          const bases = [
            library.url ?? 'https://libraries.minecraft.net/',
            'https://libraries.minecraft.net/',
            'https://maven.minecraftforge.net/'
          ].filter((base, index, list) => base && list.indexOf(base) === index)
          let lastError: unknown
          for (const base of bases) {
            const url = mavenUrl(base, rel)
            mainLog.info(`Library ${library.name} from ${url}`)
            try {
              await downloadToFile(url, dest, {
                sha1: library.sha1,
                label: `Library ${path.basename(rel)}`,
                detail: 'Minecraft library',
                kind: 'library'
              })
              lastError = undefined
              break
            } catch (error) {
              lastError = error
            }
          }
          if (lastError) throw lastError
        }
      }

      if (library.natives) {
        const classifierKey = library.natives['windows']?.replace('${arch}', process.arch === 'x64' ? '64' : '32')
        const classifier = classifierKey ? library.downloads?.classifiers?.[classifierKey] : undefined
        if (classifier) {
          const archive = path.join(LIBRARIES_DIR, classifier.path)
          await downloadToFile(classifier.url, archive, {
            sha1: classifier.sha1,
            size: classifier.size,
            label: `Native ${path.basename(classifier.path)}`,
            detail: 'Windows native',
            kind: 'library'
          })
          nativesFiles.push({ archive, exclude: library.extract?.exclude ?? [] })
        }
      }
    } catch (error) {
      mainLog.warn(`Library ${library.name} could not be installed`, error)
      throw error
    } finally {
      completed++
      if (onProgress && Date.now() - lastReport > 250) {
        lastReport = Date.now()
        onProgress({ stage: 'libraries', current: completed, total: libraries.length })
      }
    }
  })
  onProgress?.({ stage: 'libraries', current: libraries.length, total: libraries.length })
  return nativesFiles
}

async function downloadClient(json: VersionJson, onProgress?: (info: ProgressInfo) => void): Promise<string> {
  if (!json.downloads?.client) throw new Error('Version has no client download')
  const dir = ensureDir(path.join(VERSIONS_DIR, json.id))
  const jar = path.join(dir, `${json.id}.jar`)
  await downloadToFile(json.downloads.client.url, jar, {
    sha1: json.downloads.client.sha1,
    size: json.downloads.client.size,
    label: `Minecraft ${json.id}`,
    detail: 'Game client',
    kind: 'game',
    onProgress: (received, total) => onProgress?.({ stage: 'client', current: received, total })
  })
  return jar
}

async function downloadAssets(json: VersionJson, onProgress?: (info: ProgressInfo) => void): Promise<void> {
  if (!json.assetIndex) return
  const indexDir = ensureDir(path.join(ASSETS_DIR, 'indexes'))
  const indexPath = path.join(indexDir, `${json.assetIndex.id}.json`)
  await downloadToFile(json.assetIndex.url, indexPath, {
    sha1: json.assetIndex.sha1,
    size: json.assetIndex.size,
    label: `Asset index ${json.assetIndex.id}`,
    detail: 'Game assets',
    kind: 'asset'
  })
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as { objects: Record<string, { hash: string; size: number }> }
  const entries = Object.entries(index.objects)
  let done = 0
  let lastReport = 0
  await pool(entries, 8, async ([assetName, entry]) => {
    const prefix = entry.hash.slice(0, 2)
    const dest = path.join(ASSETS_DIR, 'objects', prefix, entry.hash)
    if (fs.existsSync(dest)) {
      const stat = fs.statSync(dest)
      if (stat.size === entry.size) {
        done++
        return
      }
    }
    await downloadToFile(`${RESOURCES_URL}/${prefix}/${entry.hash}`, dest, {
      size: entry.size,
      label: `Asset ${path.posix.basename(assetName)}`,
      detail: 'Game asset',
      kind: 'asset'
    })
    done++
    if (onProgress && Date.now() - lastReport > 300) {
      lastReport = Date.now()
      onProgress({ stage: 'assets', current: done, total: entries.length })
    }
  })
  onProgress?.({ stage: 'assets', current: entries.length, total: entries.length })
}

async function downloadLogging(json: VersionJson): Promise<void> {
  const config = json.logging?.client?.file
  if (!config) return
  const dir = ensureDir(path.join(ASSETS_DIR, 'log_configs'))
  await downloadToFile(config.url, path.join(dir, config.id), {
    sha1: config.sha1,
    size: config.size,
    label: 'Logging configuration',
    detail: 'Game files',
    kind: 'game'
  })
}

export interface InstalledVersion {
  json: VersionJson
  clientJar: string
  nativesDir: string
  classpath: string[]
}

export async function ensureVersionInstalled(
  versionId: string,
  onProgress?: (info: ProgressInfo) => void
): Promise<InstalledVersion> {
  const json = await resolveVersion(versionId)
  onProgress?.({ stage: 'client', current: 0, total: 1, detail: `Preparing ${versionId}` })
  const clientJar = await downloadClient(json, onProgress)
  const nativesArchives = await downloadLibraries(json, onProgress)
  await downloadAssets(json, onProgress)
  await downloadLogging(json)

  const nativesDir = ensureDir(path.join(VERSIONS_DIR, versionId, 'natives'))
  for (const { archive, exclude } of nativesArchives) {
    try {
      const zip = new AdmZip(archive)
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory) continue
        if (entry.entryName.startsWith('META-INF/')) continue
        if (exclude.some((prefix) => entry.entryName.startsWith(prefix))) continue
        const target = path.join(nativesDir, path.basename(entry.entryName))
        fs.writeFileSync(target, entry.getData())
      }
    } catch (error) {
      mainLog.warn(`Failed to extract natives from ${archive}`, error)
    }
  }

  // Fabric, Quilt and NeoForge ship plain Maven libraries without a
  // downloads.artifact entry. They are downloaded above, but they must also be
  // on the classpath or the game fails with NoClassDefFoundError.
  const classpath: string[] = []
  for (const library of json.libraries ?? []) {
    if (!isAllowed(library.rules)) continue
    const artifact = library.downloads?.artifact
    const entry = path.join(LIBRARIES_DIR, artifact?.path ?? libraryRelativePath(library.name))
    if (artifact || fs.existsSync(entry)) classpath.push(entry)
  }
  classpath.push(clientJar)

  return { json, clientJar, nativesDir, classpath }
}

export async function resolveVersion(id: string, depth = 0): Promise<VersionJson> {
  if (depth > 3) throw new Error('Version inheritance is too deep')
  const json = await getVersionJson(id)
  if (!json.inheritsFrom) return json
  const parent = await resolveVersion(json.inheritsFrom, depth + 1)
  return mergeVersions(parent, json)
}

/**
 * Group and artifact, without the version: a loader that ships its own LWJGL
 * replaces the game's copy instead of adding a second jar. Matching on the
 * full name kept both 2.9.2 and 2.9.4 on the classpath.
 */
function libraryCoordinate(name: string): string {
  const [group, artifact, , classifier] = name.split(':')
  return `${group}:${artifact}${classifier ? `:${classifier}` : ''}`
}

function mergeVersions(parent: VersionJson, child: VersionJson): VersionJson {
  const libraries = [...parent.libraries]
  for (const library of child.libraries) {
    const existingIndex = libraries.findIndex(
      (entry) => libraryCoordinate(entry.name) === libraryCoordinate(library.name)
    )
    if (existingIndex >= 0) libraries[existingIndex] = library
    else libraries.push(library)
  }
  return {
    ...parent,
    ...child,
    id: child.id,
    inheritsFrom: undefined,
    libraries,
    mainClass: child.mainClass || parent.mainClass,
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets || parent.assets,
    downloads: child.downloads ?? parent.downloads,
    javaVersion: child.javaVersion ?? parent.javaVersion,
    // Old profiles (Forge 1.8.9–1.12.2, Legacy Fabric) use minecraftArguments.
    // An empty arguments object here used to shadow it and start Java with no
    // --username, --gameDir or --assetIndex at all.
    arguments:
      parent.arguments || child.arguments
        ? {
            game: [...(parent.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
            jvm: [...(parent.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])]
          }
        : undefined,
    minecraftArguments: child.minecraftArguments ?? parent.minecraftArguments
  }
}

export function requiredJavaMajor(json: VersionJson): number {
  if (json.javaVersion?.majorVersion) return json.javaVersion.majorVersion
  const versionId = json.inheritsFrom ?? json.id
  // Calendar releases (26.x) need Java 25; 1.20.5 through 1.21.x need 21.
  if (/^2\d\./.test(versionId)) return 25
  if (versionId.startsWith('1.20.5') || versionId.startsWith('1.20.6') || versionId.startsWith('1.21')) return 21
  if (versionId.startsWith('1.17')) return 16
  if (versionId.startsWith('1.18') || versionId.startsWith('1.19') || versionId.startsWith('1.20')) return 17
  return 8
}

function splitLegacyArguments(input: string): string[] {
  const args: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (const char of input) {
    if (quote) {
      if (char === quote) quote = null
      else current += char
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (/\s/.test(char)) {
      if (current) {
        args.push(current)
        current = ''
      }
    } else {
      current += char
    }
  }
  if (current) args.push(current)
  return args
}

function substitute(value: string, vars: Record<string, string>): string {
  return value.replace(/\$\{([^}]+)\}/g, (_, key: string) => vars[key] ?? `\${${key}}`)
}

function expandArguments(
  args: (string | { rules?: Rule[]; value: string | string[] })[],
  vars: Record<string, string>,
  features: Record<string, boolean>
): string[] {
  const output: string[] = []
  for (const arg of args) {
    if (typeof arg === 'string') {
      output.push(substitute(arg, vars))
      continue
    }
    if (!isAllowed(arg.rules, features)) continue
    const values = Array.isArray(arg.value) ? arg.value : [arg.value]
    for (const value of values) output.push(substitute(value, vars))
  }
  return output
}

export interface LaunchResult {
  process: ChildProcess
  createdAt: number
}

export interface RunningGame {
  pid?: number
  kill: () => void
  alive: () => boolean
}

/** Games owned or adopted by the launcher, keyed by instance id. */
export const runningProcesses = new Map<string, RunningGame>()

/** Games outlive the launcher, so their PIDs survive an update restart. */
const RUNNING_FILE = path.join(DATA_DIR, 'running-games.json')

type RunningRecord = Record<string, { pid: number; startedAt: number }>

/**
 * The running monitor asks for this every four seconds, so the file is only
 * read again when its date changed. Reading it on every tick was idle disk
 * traffic the user could feel.
 */
let runningCache: { mtimeMs: number; records: RunningRecord } | null = null

function readRunningRecords(): RunningRecord {
  try {
    if (!fs.existsSync(RUNNING_FILE)) {
      runningCache = null
      return {}
    }
    const mtimeMs = fs.statSync(RUNNING_FILE).mtimeMs
    if (runningCache && runningCache.mtimeMs === mtimeMs) return runningCache.records
    const records = JSON.parse(fs.readFileSync(RUNNING_FILE, 'utf-8')) as RunningRecord
    runningCache = { mtimeMs, records }
    return records
  } catch {
    return {}
  }
}

function writeRunningRecords(records: RunningRecord): void {
  try {
    fs.writeFileSync(RUNNING_FILE, JSON.stringify(records, null, 2))
    runningCache = null
  } catch (error) {
    mainLog.warn('Could not persist the running game list', error)
  }
}

export function rememberRunningGame(instanceId: string, pid: number): void {
  const records = { ...readRunningRecords() }
  records[instanceId] = { pid, startedAt: Date.now() }
  writeRunningRecords(records)
}

export function forgetRunningGame(instanceId: string): void {
  const records = { ...readRunningRecords() }
  if (!(instanceId in records)) return
  delete records[instanceId]
  writeRunningRecords(records)
}

export function recordedRunningGames(): { instanceId: string; pid: number }[] {
  return Object.entries(readRunningRecords()).map(([instanceId, entry]) => ({ instanceId, pid: entry.pid }))
}

/** True while the PID exists, even if the launcher did not spawn it. */
export function isPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Kills the whole Java process tree so the game window really closes. */
export function killProcessTree(pid: number): void {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined)
    return
  }
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    // already gone
  }
}

/** Re-attaches a game that kept running after the launcher restarted. */
export function adoptRunningGame(instanceId: string, pid: number): RunningGame {
  const game: RunningGame = {
    pid,
    kill: () => killProcessTree(pid),
    alive: () => isPidAlive(pid)
  }
  runningProcesses.set(instanceId, game)
  return game
}

export interface LaunchOptions {
  instance: Instance
  account: Account
  java: JavaInfo
  onLog?: (line: LogLine) => void
  logPath: string
  minRamMb: number
  maxRamMb: number
  jvmArgs?: string
  resolution: { width: number; height: number }
  fullscreen: boolean
  autoJoin?: string
  gameDir: string
  /** Loopback bridge injected with -javaagent; never installed into the instance. */
  agent?: { jar: string; port: number; token: string }
}

export async function buildLaunchCommand(opts: LaunchOptions): Promise<{ command: string; args: string[]; cwd: string }> {
  const versionId = opts.instance.loaderVersion
    ? `${opts.instance.mcVersion}-${opts.instance.loader}-${opts.instance.loaderVersion}`
    : opts.instance.mcVersion
  const installed = await ensureVersionInstalled(versionId)
  const json = installed.json

  const assetsIndex = json.assetIndex?.id ?? json.assets ?? 'legacy'
  const versionName = versionId
  const uuid = opts.account.uuid.replace(/-/g, '')
  const accessToken = opts.account.accessToken || '0'

  const vars: Record<string, string> = {
    auth_player_name: opts.account.username,
    version_name: versionName,
    game_directory: opts.gameDir,
    assets_root: ASSETS_DIR,
    assets_index_name: assetsIndex,
    auth_uuid: uuid,
    auth_access_token: accessToken,
    auth_session: accessToken,
    clientid: 'unknowlauncher',
    auth_xuid: opts.account.xuid ?? '',
    user_type: opts.account.type === 'microsoft' ? 'msa' : 'legacy',
    version_type: json.type,
    user_properties: '{}',
    natives_directory: installed.nativesDir,
    launcher_name: 'UnknowLauncher',
    launcher_version: '0.1.0',
    classpath: installed.classpath.join(';'),
    classpath_separator: ';',
    library_directory: LIBRARIES_DIR,
    resolution_width: String(opts.resolution.width),
    resolution_height: String(opts.resolution.height),
    launcher_assets: '0'
  }

  const features = { has_custom_resolution: true, is_demo_user: false, has_quick_plays_support: false }

  const jvmArgs: string[] = [
    `-Xms${opts.minRamMb}M`,
    `-Xmx${opts.maxRamMb}M`,
    `-Djava.library.path=${installed.nativesDir}`,
    '-Dminecraft.launcher.brand=unknow-launcher',
    '-Dminecraft.launcher.version=0.1.0'
  ]

  if (opts.jvmArgs?.trim()) {
    jvmArgs.push(...opts.jvmArgs.trim().split(/\s+/))
  }

  if (opts.agent) {
    // The jar lives in the launcher's resources, not in the instance's mods.
    jvmArgs.push(
      `-javaagent:${opts.agent.jar}`,
      `-Dunknow.agent.port=${opts.agent.port}`,
      `-Dunknow.agent.instance=${opts.instance.id}`
    )
  }

  if (json.arguments?.jvm) {
    jvmArgs.push(...expandArguments(json.arguments.jvm, vars, features))
  } else {
    jvmArgs.push('-cp', vars.classpath)
  }

  if (json.logging?.client) {
    const logConfig = path.join(ASSETS_DIR, 'log_configs', json.logging.client.file.id)
    jvmArgs.push(substitute(json.logging.client.argument, { path: logConfig }))
  }

  const gameArgs: string[] = []
  if (json.arguments?.game?.length) {
    gameArgs.push(...expandArguments(json.arguments.game, vars, features))
  } else if (json.minecraftArguments) {
    gameArgs.push(...splitLegacyArguments(substitute(json.minecraftArguments, vars)))
  }

  if (opts.fullscreen) gameArgs.push('--fullscreen')
  if (opts.autoJoin) {
    const [host, port] = opts.autoJoin.split(':')
    gameArgs.push('--server', host)
    gameArgs.push('--port', port || '25565')
  }

  const classpathIndex = jvmArgs.findIndex((arg) => arg === '-cp' || arg === '-classpath')
  if (classpathIndex >= 0) {
    jvmArgs[classpathIndex + 1] = installed.classpath.join(';')
  }

  return {
    command: opts.java.path,
    args: [...jvmArgs, json.mainClass, ...gameArgs],
    cwd: opts.gameDir
  }
}

export function offlineUuid(name: string): string {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x30
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export async function launchInstance(
  opts: LaunchOptions,
  emit: (event: PlayEvent) => void
): Promise<void> {
  const { command, args, cwd } = await buildLaunchCommand(opts)
  ensureDir(LOGS_DIR)
  const logStream = fs.createWriteStream(opts.logPath, { flags: 'a' })
  logStream.write(`\n=== Launch ${new Date().toISOString()} ===\n`)
  // Never write the Minecraft access token (or session id) into the log file.
  const token = opts.account.accessToken
  const safeArgs = token ? args.map((arg) => (arg === token ? '<redacted>' : arg)) : args
  logStream.write(`> ${command} ${safeArgs.join(' ')}\n\n`)

  emit({ instanceId: opts.instance.id, status: 'launching', message: 'Starting Minecraft...' })

  const child = spawn(command, args, {
    cwd,
    env: {
      ...process.env,
      ...opts.instance.settings.env,
      // The token never appears on the command line or in the launch log.
      ...(opts.agent ? { UNKNOW_AGENT_PORT: String(opts.agent.port), UNKNOW_AGENT_TOKEN: opts.agent.token } : {})
    },
    // A separate process group keeps Minecraft alive when the launcher
    // restarts for an update; the hidden console flag avoids a black window.
    detached: true,
    windowsHide: true
  })
  if (child.pid) rememberRunningGame(opts.instance.id, child.pid)
  runningProcesses.set(opts.instance.id, {
    pid: child.pid,
    kill: () => (child.pid ? killProcessTree(child.pid) : child.kill()),
    alive: () => child.exitCode === null && child.signalCode === null
  })

  // Last error-looking line of this run, so a non-zero exit can say why.
  let lastError = ''
  const forward = (chunk: Buffer, stream: 'stdout' | 'stderr'): void => {
    const text = chunk.toString('utf-8')
    logStream.write(text)
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      if (/\b(error|exception|fatal|caused by)\b/i.test(line) && !/^WARNING:/i.test(line)) {
        lastError = line.replace(/^\[[^\]]+\]\s*(\[[^\]]+\]:?\s*)?/, '').trim()
      }
      opts.onLog?.({ stream, line, time: Date.now() })
    }
  }

  child.stdout?.on('data', (chunk: Buffer) => forward(chunk, 'stdout'))
  child.stderr?.on('data', (chunk: Buffer) => forward(chunk, 'stderr'))
  child.on('spawn', () => emit({ instanceId: opts.instance.id, status: 'running' }))
  child.on('error', (error) => {
    logStream.write(`\n[launcher] ${error.message}\n`)
    opts.onLog?.({ stream: 'system', line: error.message, time: Date.now() })
    emit({ instanceId: opts.instance.id, status: 'crashed', message: error.message })
    logStream.end()
    runningProcesses.delete(opts.instance.id)
    forgetRunningGame(opts.instance.id)
  })
  child.on('exit', (code) => {
    logStream.write(`\n[launcher] Process exited with code ${code}\n`)
    runningProcesses.delete(opts.instance.id)
    forgetRunningGame(opts.instance.id)
    const detail = lastError ? `: ${lastError.slice(0, 180)}` : ''
    emit({
      instanceId: opts.instance.id,
      status: code === 0 ? 'exited' : 'crashed',
      message: code === 0 ? 'Game closed' : `Game exited with code ${code}${detail}`
    })
    logStream.end()
  })
  mainLog.info(`Launched ${opts.instance.name} (${command})`)
}

export async function verifyInstanceFiles(instance: Instance): Promise<{ checked: number; removed: number }> {
  const versionId = instance.loaderVersion
    ? `${instance.mcVersion}-${instance.loader}-${instance.loaderVersion}`
    : instance.mcVersion
  let removed = 0
  const json = await resolveVersion(versionId)
  for (const library of json.libraries ?? []) {
    const artifact = library.downloads?.artifact
    if (!artifact) continue
    const file = path.join(LIBRARIES_DIR, artifact.path)
    if (fs.existsSync(file)) {
      const ok = await verifySha1(file, artifact.sha1)
      if (!ok) {
        fs.rmSync(file, { force: true })
        removed++
      }
    }
  }
  return { checked: json.libraries?.length ?? 0, removed }
}

export { sha1File }
