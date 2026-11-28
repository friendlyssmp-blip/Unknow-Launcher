import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { exec } from 'node:child_process'
import AdmZip from 'adm-zip'
import { app } from 'electron'
import { BACKUPS_DIR, LOGS_DIR, cacheDir, ensureDir, instanceDir, instancesDir, safeJoin } from './paths'
import { contentStore, getActiveAccount, instancesStore, settingsStore } from './store'
import { downloadToFile, pool, sha1File } from './net'
import { installLoader, listLoaderVersions } from './loaders'
import {
  adoptRunningGame,
  buildLaunchCommand,
  forgetRunningGame,
  isPidAlive,
  launchInstance,
  recordedRunningGames,
  requiredJavaMajor,
  resolveVersion,
  runningProcesses,
  verifyInstanceFiles
} from './minecraft'
import { ensureJava } from './java'
import { ensureValidMinecraftSession } from './auth'
import { applyOfflineSkin } from './skins'
import {
  findCompatibleFile,
  getContentFile,
  getContentFiles,
  getProject,
  searchContent
} from './providers'
import { mainLog } from './logger'
import { closeAgentSession, liveCapabilities, liveLoadMod, openAgentSession, reloadResourcesLive } from './agent'
import { analyzeContentFile } from './modAnalysis'
import type {
  ContentChangeEvent,
  ContentFile,
  ContentType,
  ImportResult,
  Instance,
  InstanceCreateInput,
  InstancePatch,
  InstalledContent,
  JavaProgress,
  Loader,
  LogLine,
  PlayEvent,
  ProgressInfo,
  ScreenshotInfo,
  WorldInfo
} from '../shared/types'
import { DEFAULT_SETTINGS } from '../shared/defaults'

type EventSink = (event: PlayEvent) => void
type LogSink = (event: { instanceId: string; line: LogLine }) => void
type ProgressSink = (info: ProgressInfo & { instanceId?: string }) => void
type ContentSink = (event: ContentChangeEvent) => void

let playSink: EventSink = () => undefined
let logSink: LogSink = () => undefined
let progressSink: ProgressSink = () => undefined
let contentSink: ContentSink = () => undefined

export function setInstanceEvents(sinks: {
  play?: EventSink
  log?: LogSink
  progress?: ProgressSink
  content?: ContentSink
}): void {
  if (sinks.play) playSink = sinks.play
  if (sinks.log) logSink = sinks.log
  if (sinks.progress) progressSink = sinks.progress
  if (sinks.content) contentSink = sinks.content
}

const startTimes = new Map<string, number>()
const logBuffers = new Map<string, LogLine[]>()

const CONTENT_FOLDERS: Record<string, string> = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
  datapack: 'datapacks'
}

function defaultSettings(): Instance['settings'] {
  const settings = settingsStore.get()
  return {
    minRamMb: settings.ramMinMb,
    maxRamMb: settings.ramMaxMb,
    jvmArgs: settings.defaultJvmArgs,
    resolutionWidth: settings.resolutionWidth,
    resolutionHeight: settings.resolutionHeight,
    fullscreen: settings.fullscreen,
    env: {},
    preLaunch: '',
    postExit: '',
    autoJoin: undefined
  }
}

/** Instances between Play and a live process; keeps refresh from flashing Play. */
const launchingInstances = new Set<string>()

export function listInstances(): Instance[] {
  return instancesStore.get().map((instance) => ({
    ...instance,
    status: runningProcesses.has(instance.id)
      ? 'running'
      : launchingInstances.has(instance.id)
        ? 'preparing'
        : 'idle'
  }))
}

function finishRun(id: string, instance: Instance, status: 'idle' | 'exited'): void {
  const started = startTimes.get(id)
  startTimes.delete(id)
  launchingInstances.delete(id)
  runningProcesses.delete(id)
  stopContentWatcher(id)
  closeAgentSession(id)
  forgetRunningGame(id)
  const elapsed = started ? Date.now() - started : 0
  persist({ ...instance, status, playtimeMs: instance.playtimeMs + elapsed })
  playSink({ instanceId: id, status })
}

/**
 * Reconciles the UI with reality: adopts games that survived a launcher restart
 * and clears instances whose process is gone (closed, crashed or killed).
 */
export function reconcileRunningGames(): Instance[] {
  const runningStatuses: Instance['status'][] = ['running', 'launching', 'preparing', 'downloading']
  for (const entry of recordedRunningGames()) {
    const instance = getInstance(entry.instanceId)
    if (!instance) {
      forgetRunningGame(entry.instanceId)
      continue
    }
    const tracked = runningProcesses.get(entry.instanceId)
    if (tracked) {
      if (tracked.alive()) {
        if (!contentWatchers.has(entry.instanceId)) startContentWatcher(entry.instanceId)
        continue
      }
      finishRun(entry.instanceId, instance, 'exited')
      continue
    }
    if (isPidAlive(entry.pid)) {
      adoptRunningGame(entry.instanceId, entry.pid)
      startContentWatcher(entry.instanceId)
      if (instance.status !== 'running') persist({ ...instance, status: 'running' })
      continue
    }
    forgetRunningGame(entry.instanceId)
    if (runningStatuses.includes(instance.status)) finishRun(entry.instanceId, instance, 'idle')
  }
  return listInstances()
}

let runningMonitor: NodeJS.Timeout | null = null

/** Polls adopted games so closing Minecraft outside the launcher still updates the UI. */
export function startRunningMonitor(): void {
  if (runningMonitor) return
  runningMonitor = setInterval(() => reconcileRunningGames(), 4000)
  runningMonitor.unref?.()
}

/* --------------------------- changes while running --------------------------- */

interface PendingRestartState {
  since: number
  keys: string[]
}

function pendingFile(id: string): string {
  return path.join(instanceDir(id), 'pending-restart.json')
}

function readPendingRestart(id: string): PendingRestartState {
  try {
    const file = pendingFile(id)
    if (!fs.existsSync(file)) return { since: 0, keys: [] }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<PendingRestartState>
    return { since: parsed.since ?? 0, keys: Array.isArray(parsed.keys) ? parsed.keys : [] }
  } catch {
    return { since: 0, keys: [] }
  }
}

function writePendingRestart(id: string, state: PendingRestartState): void {
  try {
    ensureDir(instanceDir(id))
    fs.writeFileSync(pendingFile(id), JSON.stringify(state, null, 2))
  } catch (error) {
    mainLog.warn('Could not save the pending restart list', error)
  }
}

function isGameRunning(id: string): boolean {
  const game = runningProcesses.get(id)
  return Boolean(game?.alive())
}

/** Content files changed since the current game process started. */
export function pendingRestartCount(id: string): number {
  return readPendingRestart(id).keys.length
}

function markPendingRestart(id: string, keys: string[], message?: string): void {
  // With the game closed there is nothing to reload: the next Play picks the files up.
  if (!keys.length || !isGameRunning(id)) return
  const state = readPendingRestart(id)
  const merged = new Set([...state.keys, ...keys])
  writePendingRestart(id, { since: state.since || Date.now(), keys: [...merged] })
  contentSink({ instanceId: id, pending: merged.size, message })
}

function clearPendingRestart(id: string): void {
  const state = readPendingRestart(id)
  if (!state.keys.length) return
  writePendingRestart(id, { since: 0, keys: [] })
  contentSink({ instanceId: id, pending: 0 })
}

/* What the live agent attached to the current process; cleared on next start. */

function liveFile(id: string): string {
  return path.join(instanceDir(id), 'live-loaded.json')
}

function readLiveLoaded(id: string): string[] {
  try {
    const file = liveFile(id)
    if (!fs.existsSync(file)) return []
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as unknown
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

function writeLiveLoaded(id: string, keys: string[]): void {
  try {
    ensureDir(instanceDir(id))
    fs.writeFileSync(liveFile(id), JSON.stringify(keys, null, 2))
  } catch (error) {
    mainLog.warn('Could not save the live-loaded list', error)
  }
}

function markLiveLoaded(id: string, keys: string[]): void {
  if (!keys.length) return
  const merged = new Set([...readLiveLoaded(id), ...keys])
  writeLiveLoaded(id, [...merged])
  contentSink({ instanceId: id, pending: readPendingRestart(id).keys.length })
}

function clearLiveLoaded(id: string): void {
  if (!readLiveLoaded(id).length) return
  writeLiveLoaded(id, [])
}

interface ContentWatcher {
  handles: fs.FSWatcher[]
  known: Map<string, Set<string>>
  timers: Map<string, NodeJS.Timeout>
}

const contentWatchers = new Map<string, ContentWatcher>()

const WATCHED_FOLDERS: { name: string; type: ContentType; pattern: RegExp }[] = [
  { name: 'mods', type: 'mod', pattern: /\.jar(\.disabled)?$/i },
  { name: 'resourcepacks', type: 'resourcepack', pattern: /\.zip(\.disabled)?$/i }
]

function folderEntries(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((name) => !name.startsWith('.'))
  } catch {
    return []
  }
}

/**
 * Watches the instance folders while the game runs so jars copied from Explorer
 * appear in the content list and wait for the next start. Never kills the game.
 */
export function startContentWatcher(id: string): void {
  if (contentWatchers.has(id)) return
  const root = instanceDir(id)
  const state: ContentWatcher = { handles: [], known: new Map(), timers: new Map() }
  contentWatchers.set(id, state)

  const check = (folder: (typeof WATCHED_FOLDERS)[number]): void => {
    const dir = path.join(root, folder.name)
    const current = folderEntries(dir)
    const previous = state.known.get(folder.name) ?? new Set<string>()
    const added = current.filter(
      (name) => !previous.has(name) && folder.pattern.test(name) && !name.endsWith('.part')
    )
    state.known.set(folder.name, new Set(current))
    if (!added.length || !isGameRunning(id)) return

    const items = [...contentFor(id)]
    const keys: string[] = []
    for (const name of added) {
      const existing = items.find(
        (entry) => entry.fileName === name || entry.fileName === name.replace(/\.disabled$/i, '')
      )
      if (existing) {
        keys.push(existing.key)
        continue
      }
      const entry: InstalledContent = {
        key: `local:${folder.name}:${name}`,
        provider: 'curseforge',
        projectId: `local:${name}`,
        name: name.replace(/\.disabled$/i, '').replace(/\.(jar|zip)$/i, ''),
        fileName: name,
        relPath: path.join(folder.name, name),
        type: folder.type,
        versionId: '',
        versionName: 'Local file',
        author: 'Local file',
        enabled: !name.endsWith('.disabled'),
        installedAt: Date.now()
      }
      items.push(entry)
      keys.push(entry.key)
    }
    saveContent(id, items)
    markPendingRestart(
      id,
      keys,
      folder.type === 'mod'
        ? 'New mod detected — restart the game to load it.'
        : 'New content detected — restart the game to load it.'
    )
  }

  for (const folder of WATCHED_FOLDERS) {
    const dir = ensureDir(path.join(root, folder.name))
    state.known.set(folder.name, new Set(folderEntries(dir)))
    try {
      const handle = fs.watch(dir, () => {
        if (state.timers.has(folder.name)) return
        const timer = setTimeout(() => {
          state.timers.delete(folder.name)
          check(folder)
        }, 600)
        timer.unref?.()
        state.timers.set(folder.name, timer)
      })
      handle.on('error', () => undefined)
      state.handles.push(handle)
    } catch (error) {
      mainLog.warn(`Could not watch ${folder.name} for new files`, error)
    }
  }
}

export function stopContentWatcher(id: string): void {
  const state = contentWatchers.get(id)
  if (!state) return
  for (const timer of state.timers.values()) clearTimeout(timer)
  for (const handle of state.handles) {
    try {
      handle.close()
    } catch {
      // already closed
    }
  }
  contentWatchers.delete(id)
}

export function getInstance(id: string): Instance | null {
  return instancesStore.get().find((instance) => instance.id === id) ?? null
}

function persist(instance: Instance): void {
  const all = instancesStore.get()
  const index = all.findIndex((entry) => entry.id === instance.id)
  if (index >= 0) all[index] = instance
  else all.push(instance)
  instancesStore.set([...all])
  try {
    fs.writeFileSync(path.join(instanceDir(instance.id), 'instance.json'), JSON.stringify(instance, null, 2))
  } catch {
    // instance folder may not exist yet
  }
}

function setStatus(id: string, status: Instance['status']): void {
  const instance = getInstance(id)
  if (!instance) return
  persist({ ...instance, status })
}

export function instanceFolder(id: string): string {
  return instanceDir(id)
}

export async function createInstance(input: InstanceCreateInput): Promise<Instance> {
  const id = crypto.randomUUID()
  const dir = ensureDir(instanceDir(id))
  for (const folder of ['mods', 'resourcepacks', 'shaderpacks', 'datapacks', 'saves', 'screenshots', 'logs', 'config']) {
    ensureDir(path.join(dir, folder))
  }

  let loaderVersion = input.loaderVersion
  if (input.loader !== 'vanilla' && !loaderVersion) {
    const versions = await listLoaderVersions(input.loader, input.mcVersion)
    loaderVersion = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
  }

  const instance: Instance = {
    id,
    name: input.name.trim() || 'New Instance',
    description: input.description ?? '',
    icon: input.icon,
    group: input.group,
    mcVersion: input.mcVersion,
    loader: input.loader,
    loaderVersion,
    created: Date.now(),
    playtimeMs: 0,
    status: 'idle',
    settings: defaultSettings()
  }
  persist(instance)

  let loaderReady = input.loader === 'vanilla'
  if (input.loader !== 'vanilla') {
    try {
      progressSink({ stage: 'loader', current: 0, total: 1, detail: `Installing ${input.loader}...`, instanceId: id })
      await installLoader(input.mcVersion, input.loader, loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
      loaderReady = true
    } catch (error) {
      mainLog.warn(`Loader install failed for ${instance.name}`, error)
    }
  }

  // Fabric gets a small, curated starter set once its loader is ready.
  if (input.loader === 'fabric' && loaderReady) await installRecommendedFabricMods(instance)
  return instance
}

const FABRIC_RECOMMENDED = ['fabric-api', 'modmenu', 'sodium']

async function installRecommendedFabricMods(instance: Instance): Promise<void> {
  for (const slug of FABRIC_RECOMMENDED) {
    try {
      const project = await getProject('modrinth', slug)
      await installContent(instance.id, 'modrinth', 'mod', project.id)
    } catch (error) {
      // One missing recommendation must never block instance creation.
      mainLog.warn(`Recommended Fabric mod ${slug} could not be installed`, error)
      progressSink({
        stage: 'content',
        current: 1,
        total: 1,
        detail: `Skipped ${slug}: ${error instanceof Error ? error.message : 'install failed'}`,
        instanceId: instance.id
      })
    }
  }
}

export async function updateInstance(id: string, patch: InstancePatch): Promise<Instance> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const updated: Instance = {
    ...instance,
    ...patch,
    settings: { ...instance.settings, ...(patch.settings ?? {}) }
  }
  persist(updated)
  if (patch.mcVersion || patch.loader || patch.loaderVersion) {
    try {
      let loaderVersion = updated.loaderVersion
      if (updated.loader !== 'vanilla' && !loaderVersion) {
        const versions = await listLoaderVersions(updated.loader, updated.mcVersion)
        loaderVersion = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
      }
      await installLoader(updated.mcVersion, updated.loader, loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
      if (loaderVersion !== updated.loaderVersion) persist({ ...updated, loaderVersion })
    } catch (error) {
      mainLog.warn('Could not install loader after version change', error)
    }
  }
  return getInstance(id)!
}

export function deleteInstance(id: string): void {
  const instance = getInstance(id)
  if (!instance) return
  if (runningProcesses.has(id)) throw new Error('Stop the game before deleting this instance.')
  stopContentWatcher(id)
  instancesStore.set(instancesStore.get().filter((entry) => entry.id !== id))
  const content = contentStore.get()
  delete content[id]
  contentStore.set({ ...content })
  fs.rmSync(instanceDir(id), { recursive: true, force: true })
}

export function duplicateInstance(id: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const newId = crypto.randomUUID()
  const source = instanceDir(id)
  const target = ensureDir(instanceDir(newId))
  fs.cpSync(source, target, { recursive: true })
  // Image paths point inside the old folder, so re-target them at the copy.
  const copiedIcon = path.join(target, 'icon.png')
  const copiedBanner = path.join(target, 'banner.png')
  const copy: Instance = {
    ...instance,
    id: newId,
    name: `${instance.name} (Copy)`,
    icon: fs.existsSync(copiedIcon) ? copiedIcon : undefined,
    banner: fs.existsSync(copiedBanner) ? copiedBanner : undefined,
    created: Date.now(),
    playtimeMs: 0,
    lastPlayed: undefined,
    status: 'idle'
  }
  persist(copy)
  const content = contentStore.get()
  contentStore.set({ ...content, [newId]: (content[id] ?? []).map((entry) => ({ ...entry })) })
  return copy
}

export async function playInstance(id: string): Promise<void> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  if (runningProcesses.has(id)) throw new Error('This instance is already running.')

  const account = getActiveAccount()
  if (!account) throw new Error('Add an account before playing.')

  const settings = settingsStore.get()
  let profile = account
  try {
    // Always renew silently before Play so an expired token never blocks the game.
    profile = await ensureValidMinecraftSession(account.id)
  } catch (error) {
    setStatus(id, 'idle')
    throw error
  }

  launchingInstances.add(id)
  setStatus(id, 'preparing')
  try {
    let loaderVersion = instance.loaderVersion
    if (instance.loader !== 'vanilla' && !loaderVersion) {
      const versions = await listLoaderVersions(instance.loader, instance.mcVersion)
      loaderVersion = versions.find((entry) => entry.recommended)?.version ?? versions[0]?.version
      if (loaderVersion) persist({ ...instance, loaderVersion })
    }
    if (instance.loader !== 'vanilla') {
      await installLoader(instance.mcVersion, instance.loader, loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
    }

    const versionJson = await resolveVersion(
      loaderVersion ? `${instance.mcVersion}-${instance.loader}-${loaderVersion}` : instance.mcVersion
    )
    const required = requiredJavaMajor(versionJson)
    const onJavaProgress = (info: JavaProgress): void => progressSink({ ...info, instanceId: id })
    const java = await ensureJava(required, instance.settings.javaPath || settings.javaPath, onJavaProgress)

    setStatus(id, 'downloading')
    const logPath = path.join(instanceDir(id), 'logs', 'launch.log')
    ensureDir(path.dirname(logPath))

    if (instance.settings.preLaunch?.trim()) {
      await new Promise<void>((resolve) => {
        exec(instance.settings.preLaunch, { cwd: instanceDir(id), windowsHide: true }, (_error, stdout, stderr) => {
          if (stdout) logSink({ instanceId: id, line: { stream: 'stdout', line: stdout, time: Date.now() } })
          if (stderr) logSink({ instanceId: id, line: { stream: 'stderr', line: stderr, time: Date.now() } })
          resolve()
        })
      })
    }

    // The bridge is opened before the game starts so the agent has a port to
    // connect back to. Missing agent files simply mean no live updates.
    closeAgentSession(id)
    const agent = await openAgentSession(id)
    const fullInstance = getInstance(id)!
    const base = getInstance(id)!
    // Recommended heap keeps heavy modpacks stable without starving the OS.
    if (fullInstance.settings.autoRam ?? settings.useRecommendedRam) {
      const { recommended } = await suggestedRam(id)
      fullInstance.settings.maxRamMb = recommended
      fullInstance.settings.minRamMb = Math.min(1024, recommended)
    }
    if (profile.type === 'offline') applyOfflineSkin(fullInstance, profile)

    const onLog = (line: LogLine): void => {
      const buffer = logBuffers.get(id) ?? []
      buffer.push(line)
      if (buffer.length > 2000) buffer.splice(0, buffer.length - 2000)
      logBuffers.set(id, buffer)
      logSink({ instanceId: id, line })
    }

    await launchInstance(
      {
        instance: fullInstance,
        account: profile,
        java: { ...java, source: 'detected' },
        minRamMb: fullInstance.settings.minRamMb,
        maxRamMb: fullInstance.settings.maxRamMb,
        jvmArgs: fullInstance.settings.jvmArgs || settings.defaultJvmArgs,
        resolution: {
          width: fullInstance.settings.resolutionWidth,
          height: fullInstance.settings.resolutionHeight
        },
        fullscreen: fullInstance.settings.fullscreen,
        autoJoin: fullInstance.settings.autoJoin,
        logPath,
        gameDir: instanceDir(id),
        onLog,
        agent: agent ?? undefined
      },
      async (event) => {
        playSink(event)
        if (event.status === 'running') {
          launchingInstances.delete(id)
          startTimes.set(id, Date.now())
          // The loader already read the folders, so anything marked before this
          // point is loaded and the pending flags can be cleared.
          clearPendingRestart(id)
          clearLiveLoaded(id)
          startContentWatcher(id)
          persist({ ...base, status: 'running', lastPlayed: Date.now() })
        }
        if (event.status === 'exited' || event.status === 'crashed') {
          launchingInstances.delete(id)
          runningProcesses.delete(id)
          closeAgentSession(id)
          const started = startTimes.get(id)
          startTimes.delete(id)
          const current = getInstance(id) ?? base
          const elapsed = started ? Date.now() - started : 0
          persist({ ...current, status: event.status, playtimeMs: current.playtimeMs + elapsed })
          if (settings.afterLaunch === 'close') {
            // window handling lives in the renderer; nothing to close here
          }
          if (base.settings.postExit?.trim()) {
            exec(base.settings.postExit, { cwd: instanceDir(id), windowsHide: true })
          }
        }
        if (event.status === 'launching' || event.status === 'running') {
          // Keep status in the store until the process exits.
        }
      }
    )
    launchingInstances.delete(id)
  } catch (error) {
    launchingInstances.delete(id)
    closeAgentSession(id)
    setStatus(id, 'crashed')
    const message = error instanceof Error ? error.message : 'Launch failed'
    playSink({ instanceId: id, status: 'crashed', message })
    throw error
  }
}

export async function killInstance(id: string): Promise<void> {
  const game = runningProcesses.get(id)
  if (!game) {
    // Nothing alive: drop stale launch state instead of surfacing an error.
    launchingInstances.delete(id)
    const instance = getInstance(id)
    if (instance && instance.status !== 'idle') persist({ ...instance, status: 'idle' })
    return
  }
  game.kill()
  const deadline = Date.now() + 6000
  while (Date.now() < deadline && game.alive()) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!game.alive()) {
    const instance = getInstance(id)
    if (instance) finishRun(id, instance, 'exited')
  }
}

/**
 * Soft relaunch: stops the game and immediately starts it again with the same
 * instance and account so newly installed mods are loaded by the mod loader.
 */
export async function restartInstance(id: string): Promise<void> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  if (isGameRunning(id)) {
    await killInstance(id)
    if (isGameRunning(id)) throw new Error('Minecraft is still closing. Try again in a moment.')
    // Windows keeps the JVM's file handles briefly after the process exits.
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
  await playInstance(id)
}

export async function repairInstance(id: string): Promise<void> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  setStatus(id, 'preparing')
  try {
    if (instance.loader !== 'vanilla') {
      await installLoader(instance.mcVersion, instance.loader, instance.loaderVersion, (progress) =>
        progressSink({ ...progress, instanceId: id })
      )
    }
    const result = await verifyInstanceFiles(instance)
    mainLog.info(`Repair ${instance.name}: ${result.removed} of ${result.checked} libraries removed`)
    await createBackup(id)
  } finally {
    setStatus(id, 'idle')
  }
}

export function openInstanceFolder(id: string): string {
  return instanceDir(id)
}

/* ------------------------------- content ------------------------------- */

function contentFor(id: string): InstalledContent[] {
  return contentStore.get()[id] ?? []
}

function saveContent(id: string, items: InstalledContent[]): void {
  // Live/pending flags describe the current process and must not go to disk.
  const clean = items.map((item) => {
    const copy = { ...item }
    delete copy.live
    delete copy.liveApplied
    delete copy.pendingRestart
    return copy
  })
  contentStore.set({ ...contentStore.get(), [id]: clean })
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
}

function contentFolder(type: ContentType): string {
  return CONTENT_FOLDERS[type] ?? 'mods'
}

function notifyContentProgress(info: ProgressInfo & { instanceId?: string }): void {
  progressSink(info)
}

async function resolveDependencies(
  instance: Instance,
  file: ContentFile,
  provider: 'curseforge' | 'modrinth',
  providerType: ContentType,
  installed: InstalledContent[],
  visited: Set<string>,
  depth = 0
): Promise<void> {
  if (depth > 2) return
  for (const dependency of file.dependencies) {
    if (dependency.type !== 'required') continue
    const key = `${provider}:${dependency.projectId}`
    if (visited.has(key) || installed.some((entry) => entry.key === key)) continue
    visited.add(key)
    try {
      let depFile: ContentFile | null = null
      if (dependency.versionId) depFile = await getContentFile(provider, dependency.projectId, dependency.versionId)
      else depFile = await findCompatibleFile(provider, dependency.projectId, instance.mcVersion, instance.loader)
      if (!depFile) continue
      let name = depFile.name
      let author = 'Dependency'
      let iconUrl: string | undefined
      let slug: string | undefined
      try {
        const project = await getProject(provider, dependency.projectId)
        name = project.name
        author = project.author
        iconUrl = project.iconUrl
        slug = project.slug
      } catch {
        // keep the file name
      }
      const entry: InstalledContent = {
        key,
        provider,
        projectId: dependency.projectId,
        slug,
        name,
        fileName: sanitizeFileName(depFile.fileName),
        relPath: '',
        type: providerType === 'modpack' ? 'mod' : providerType,
        versionId: depFile.id,
        versionName: depFile.name,
        author,
        iconUrl,
        sha1: depFile.sha1,
        enabled: true,
        installedAt: Date.now(),
        url: depFile.url
      }
      await downloadContentFile(instance, entry, depFile, providerType === 'modpack' ? 'mod' : providerType)
      installed.push(entry)
      await resolveDependencies(instance, depFile, provider, providerType, installed, visited, depth + 1)
    } catch (error) {
      mainLog.warn(`Dependency ${dependency.projectId} could not be installed`, error)
    }
  }
}

async function downloadContentFile(
  instance: Instance,
  entry: InstalledContent,
  file: ContentFile,
  type: ContentType
): Promise<void> {
  if (!file.url) throw new Error(`No download URL for ${file.fileName}`)
  const folder = ensureDir(path.join(instanceDir(instance.id), contentFolder(type)))
  const fileName = sanitizeFileName(file.fileName)
  const dest = path.join(folder, fileName)
  notifyContentProgress({
    stage: 'content',
    current: 0,
    total: file.size || 1,
    detail: `Downloading ${entry.name}`,
    instanceId: instance.id
  })
  await downloadToFile(file.url, dest, {
    sha1: file.sha1,
    size: file.size,
    label: entry.name,
    detail: entry.versionName,
    kind: entry.type === 'mod' ? 'mod' : 'asset',
    iconUrl: entry.iconUrl,
    onProgress: (received, total) =>
      notifyContentProgress({
        stage: 'content',
        current: received,
        total: total || 1,
        detail: `Downloading ${entry.name}`,
        instanceId: instance.id
      })
  })
  entry.fileName = fileName
  entry.relPath = path.relative(instanceDir(instance.id), dest)
  entry.sha1 = file.sha1
  entry.url = file.url
}

/**
 * Applies freshly written files to the process that is already running. Files
 * the loader cannot accept are queued for the next start instead, and the
 * verdict is attached to the entry so the UI can say which one happened.
 */
async function applyLive(instance: Instance, entries: InstalledContent[]): Promise<void> {
  if (!entries.length) return
  const liveKeys: string[] = []
  const pendingKeys: string[] = []
  for (const entry of entries) {
    const absolute = path.join(instanceDir(instance.id), entry.relPath)
    let result = analyzeContentFile(absolute, entry.type, instance.loader)
    if (result.state !== 'restart') {
      if (entry.type === 'mod') {
        const capabilities = await liveCapabilities(instance.id)
        if (!capabilities.includes('load_mod')) {
          result = {
            state: 'restart',
            reason: `This ${instance.loader} version cannot add mods to a running game.`,
            modId: result.modId
          }
        } else {
          result = await liveLoadMod(instance.id, absolute, result.modId ?? entry.projectId)
        }
      } else if (entry.type === 'resourcepack') {
        const reload = await reloadResourcesLive(instance.id)
        if (reload.state !== 'live') result = { state: 'restart', reason: reload.reason }
      }
    }
    entry.live = result
    if (result.state === 'live') liveKeys.push(entry.key)
    else pendingKeys.push(entry.key)
  }
  markLiveLoaded(instance.id, liveKeys)
  markPendingRestart(instance.id, pendingKeys)
}

export async function installContent(
  instanceId: string,
  provider: 'curseforge' | 'modrinth',
  type: ContentType,
  projectId: string,
  fileId?: string
): Promise<InstalledContent[]> {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  const project = await getProject(provider, projectId)
  const file = fileId ? await getContentFile(provider, projectId, fileId) : await findCompatibleFile(provider, projectId, instance.mcVersion, instance.loader)
  if (!file) throw new Error('No compatible file was found for this instance.')

  const items = [...contentFor(instanceId)]
  const previousKeys = new Set(items.map((item) => item.key))

  if (type === 'world') {
    const tempDir = path.join(cacheDir(), 'worlds', crypto.randomUUID())
    ensureDir(tempDir)
    const archive = path.join(tempDir, `${sanitizeFileName(file.fileName)}.zip`)
    await downloadToFile(file.url, archive, {
      sha1: file.sha1,
      label: project.name,
      detail: type === 'world' ? 'World' : 'Modpack',
      kind: 'asset',
      iconUrl: project.iconUrl
    })
    const zip = new AdmZip(archive)
    const saves = ensureDir(path.join(instanceDir(instanceId), 'saves'))
    zip.extractAllTo(saves, true)
    fs.rmSync(tempDir, { recursive: true, force: true })
    return items
  }

  const key = `${provider}:${projectId}`
  const previous = items.find((entry) => entry.key === key)
  const entry: InstalledContent = {
    key,
    provider,
    projectId,
    slug: project.slug,
    name: project.name,
    fileName: sanitizeFileName(file.fileName),
    relPath: '',
    type,
    versionId: file.id,
    versionName: file.name,
    author: project.author,
    iconUrl: project.iconUrl,
    enabled: true,
    installedAt: Date.now(),
    url: file.url
  }
  await downloadContentFile(instance, entry, file, type)

  if (previous) {
    const oldPath = path.join(instanceDir(instanceId), previous.relPath)
    if (oldPath !== path.join(instanceDir(instanceId), entry.relPath)) fs.rmSync(oldPath, { force: true })
    const index = items.findIndex((item) => item.key === key)
    items[index] = entry
  } else {
    items.push(entry)
  }
  saveContent(instanceId, items)

  await resolveDependencies(instance, file, provider, type === 'modpack' ? 'mod' : type, items, new Set([key]))
  saveContent(instanceId, items)
  const touched = items.filter((item) => !previousKeys.has(item.key) || item.key === key)
  if (isGameRunning(instanceId) && type !== 'modpack') {
    await applyLive(instance, touched)
  } else {
    markPendingRestart(instanceId, touched.map((item) => item.key))
  }
  notifyContentProgress({ stage: 'content', current: 1, total: 1, detail: `${project.name} installed`, instanceId })
  return items.filter((item) => item.type === type)
}

export async function listContent(instanceId: string, type: ContentType): Promise<InstalledContent[]> {
  const instance = getInstance(instanceId)
  if (!instance) return []
  if (type === 'world') return []
  const items = contentFor(instanceId)
  const running = isGameRunning(instanceId)
  const pending = new Set(readPendingRestart(instanceId).keys)
  const live = new Set(readLiveLoaded(instanceId))
  return items
    .filter((entry) => entry.type === type)
    .map((entry) => ({
      ...entry,
      pendingRestart: running && pending.has(entry.key),
      liveApplied: running && live.has(entry.key)
    }))
}

export function toggleContent(instanceId: string, key: string, enabled: boolean): void {
  const items = [...contentFor(instanceId)]
  const entry = items.find((item) => item.key === key)
  if (!entry) return
  const currentPath = path.join(instanceDir(instanceId), entry.relPath)
  const disabledPath = `${currentPath}.disabled`
  try {
    if (enabled && fs.existsSync(disabledPath)) {
      fs.renameSync(disabledPath, currentPath)
      entry.enabled = true
    } else if (!enabled && fs.existsSync(currentPath)) {
      fs.renameSync(currentPath, disabledPath)
      entry.enabled = false
    }
  } catch (error) {
    mainLog.warn('Could not toggle content', error)
  }
  saveContent(instanceId, items)
  markPendingRestart(instanceId, [key])
}

export function deleteContentEntry(instanceId: string, key: string): void {
  const items = contentFor(instanceId)
  const entry = items.find((item) => item.key === key)
  if (entry) {
    const file = path.join(instanceDir(instanceId), entry.relPath)
    fs.rmSync(file, { force: true })
    fs.rmSync(`${file}.disabled`, { force: true })
  }
  saveContent(
    instanceId,
    items.filter((item) => item.key !== key)
  )
  markPendingRestart(instanceId, [key])
}

export async function checkContentUpdates(instanceId: string): Promise<InstalledContent[]> {
  const instance = getInstance(instanceId)
  if (!instance) return []
  const items = [...contentFor(instanceId)]
  await pool(
    items.filter((entry) => !entry.projectId.startsWith('local:')),
    4,
    async (entry) => {
      try {
        const latest = await findCompatibleFile(entry.provider, entry.projectId, instance.mcVersion, instance.loader)
        if (latest && latest.id !== entry.versionId) {
          entry.updateFileId = latest.id
          entry.updateVersion = latest.name
        } else {
          entry.updateFileId = undefined
          entry.updateVersion = undefined
        }
      } catch {
        // ignore per-item network errors
      }
    }
  )
  saveContent(instanceId, items)
  return items
}

export async function updateContent(instanceId: string, keys: string[]): Promise<number> {
  const instance = getInstance(instanceId)
  if (!instance) return 0
  const items = [...contentFor(instanceId)]
  const touched: string[] = []
  let updated = 0
  for (const key of keys) {
    const entry = items.find((item) => item.key === key)
    if (!entry?.updateFileId) continue
    const file = await getContentFile(entry.provider, entry.projectId, entry.updateFileId)
    const oldPath = path.join(instanceDir(instanceId), entry.relPath)
    await downloadContentFile(instance, entry, file, entry.type)
    if (oldPath !== path.join(instanceDir(instanceId), entry.relPath)) fs.rmSync(oldPath, { force: true })
    fs.rmSync(`${oldPath}.disabled`, { force: true })
    entry.versionId = file.id
    entry.versionName = file.name
    entry.enabled = true
    entry.updateFileId = undefined
    entry.updateVersion = undefined
    touched.push(key)
    updated++
  }
  saveContent(instanceId, items)
  markPendingRestart(instanceId, touched)
  return updated
}

/* ------------------------------- modpacks ------------------------------- */

interface CfManifest {
  minecraft: { version: string; modLoaders: { id: string; primary: boolean }[] }
  files: { projectID: number; fileID: number; required: boolean }[]
  overrides?: string
  name?: string
  version?: string
  author?: string
}

interface MrIndex {
  formatVersion: number
  game: string
  versionId?: string
  name: string
  summary?: string
  files: { path: string; hashes: { sha1?: string }; downloads: string[]; fileSize: number }[]
  dependencies: Record<string, string>
}

function parseLoaderId(raw: string): { loader: Loader; version: string } {
  const value = raw.toLowerCase()
  const dash = value.indexOf('-')
  const name = dash > 0 ? value.slice(0, dash) : value
  const version = dash > 0 ? raw.slice(dash + 1) : ''
  if (name === 'neoforge') return { loader: 'neoforge', version }
  if (name === 'quilt') return { loader: 'quilt', version }
  if (name === 'fabric') return { loader: 'fabric', version }
  if (name === 'forge') return { loader: 'forge', version }
  return { loader: 'vanilla', version: '' }
}

export async function installModpackFromSource(
  provider: 'curseforge' | 'modrinth',
  sourceDir: string,
  meta: { name: string; summary?: string; icon?: string; group?: string }
): Promise<Instance> {
  if (fs.existsSync(path.join(sourceDir, 'modrinth.index.json'))) {
    const index = JSON.parse(fs.readFileSync(path.join(sourceDir, 'modrinth.index.json'), 'utf-8')) as MrIndex
    const loaderToken =
      index.dependencies['fabric-loader'] !== undefined
        ? { loader: 'fabric' as Loader, version: index.dependencies['fabric-loader'] }
        : index.dependencies['quilt-loader'] !== undefined
          ? { loader: 'quilt' as Loader, version: index.dependencies['quilt-loader'] }
          : index.dependencies['neoforge'] !== undefined
            ? { loader: 'neoforge' as Loader, version: index.dependencies['neoforge'] }
            : index.dependencies['forge'] !== undefined
              ? { loader: 'forge' as Loader, version: index.dependencies['forge'] }
              : { loader: 'vanilla' as Loader, version: '' }
    const mcVersion = index.dependencies.minecraft
    const instance = await createInstance({
      name: meta.name || index.name,
      description: meta.summary ?? index.summary ?? '',
      icon: meta.icon,
      mcVersion,
      loader: loaderToken.loader,
      loaderVersion: loaderToken.version || undefined,
      group: meta.group
    })
    for (const file of index.files) {
      const target = safeJoin(instanceDir(instance.id), file.path)
      const url = file.downloads[0]
      if (!url) continue
      await downloadToFile(url, target, {
        sha1: file.hashes.sha1,
        size: file.fileSize,
        label: path.basename(file.path),
        detail: 'Modpack file',
        kind: 'mod'
      })
    }
    for (const folder of ['overrides', 'client-overrides']) {
      const overrideDir = path.join(sourceDir, folder)
      if (fs.existsSync(overrideDir)) fs.cpSync(overrideDir, instanceDir(instance.id), { recursive: true, force: true })
    }
    persist({
      ...instance,
      modpack: { provider: 'modrinth', projectId: index.name, versionId: index.versionId ?? '' }
    })
    return getInstance(instance.id)!
  }

  if (fs.existsSync(path.join(sourceDir, 'manifest.json'))) {
    const manifest = JSON.parse(fs.readFileSync(path.join(sourceDir, 'manifest.json'), 'utf-8')) as CfManifest
    const primary = manifest.minecraft.modLoaders.find((entry) => entry.primary) ?? manifest.minecraft.modLoaders[0]
    const parsed = primary ? parseLoaderId(primary.id) : { loader: 'vanilla' as Loader, version: '' }
    const instance = await createInstance({
      name: meta.name || manifest.name || 'Imported modpack',
      description: meta.summary ?? '',
      icon: meta.icon,
      mcVersion: manifest.minecraft.version,
      loader: parsed.loader,
      loaderVersion: parsed.version || undefined,
      group: meta.group
    })
    const overridesFolder = manifest.overrides ?? 'overrides'
    const overrideDir = path.join(sourceDir, overridesFolder)
    if (fs.existsSync(overrideDir)) fs.cpSync(overrideDir, instanceDir(instance.id), { recursive: true, force: true })
    const items: InstalledContent[] = []
    for (const entry of manifest.files) {
      try {
        const file = await getContentFile('curseforge', String(entry.projectID), String(entry.fileID))
        const content: InstalledContent = {
          key: `curseforge:${entry.projectID}`,
          provider: 'curseforge',
          projectId: String(entry.projectID),
          name: file.name,
          fileName: sanitizeFileName(file.fileName),
          relPath: '',
          type: 'mod',
          versionId: file.id,
          versionName: file.name,
          author: 'CurseForge',
          enabled: true,
          installedAt: Date.now(),
          url: file.url
        }
        const dest = ensureDir(path.join(instanceDir(instance.id), 'mods'))
        const target = path.join(dest, sanitizeFileName(file.fileName))
        await downloadToFile(file.url, target, {
          sha1: file.sha1,
          size: file.size,
          label: file.name,
          detail: 'CurseForge modpack',
          kind: 'mod'
        })
        content.relPath = path.relative(instanceDir(instance.id), target)
        items.push(content)
      } catch (error) {
        mainLog.warn(`Modpack file ${entry.fileID} failed`, error)
      }
    }
    saveContent(instance.id, items)
    persist({ ...instance, modpack: { provider: 'curseforge', projectId: meta.name, versionId: '1' } })
    return getInstance(instance.id)!
  }

  if (fs.existsSync(path.join(sourceDir, 'instance.json'))) {
    const source = JSON.parse(fs.readFileSync(path.join(sourceDir, 'instance.json'), 'utf-8')) as Instance
    const id = crypto.randomUUID()
    fs.cpSync(sourceDir, instanceDir(id), { recursive: true, force: true })
    const instance: Instance = {
      ...source,
      id,
      name: `${source.name ?? meta.name}${source.name ? '' : ' (Imported)'}`,
      status: 'idle',
      playtimeMs: source.playtimeMs ?? 0,
      created: Date.now()
    }
    persist(instance)
    saveContent(id, [])
    return instance
  }

  if (fs.existsSync(path.join(sourceDir, 'mmc-pack.json'))) {
    const pack = JSON.parse(fs.readFileSync(path.join(sourceDir, 'mmc-pack.json'), 'utf-8')) as {
      components: { uid: string; version: string }[]
    }
    const find = (uid: string): string | undefined => pack.components.find((entry) => entry.uid === uid)?.version
    const mcVersion = find('net.minecraft') ?? '1.20.1'
    const loader: Loader = find('net.neoforged')
      ? 'neoforge'
      : find('net.fabricmc.fabric-loader')
        ? 'fabric'
        : find('org.quiltmc.quilt-loader')
          ? 'quilt'
          : find('net.minecraftforge')
            ? 'forge'
            : 'vanilla'
    const loaderVersion =
      find('net.neoforged') ?? find('net.fabricmc.fabric-loader') ?? find('org.quiltmc.quilt-loader') ?? find('net.minecraftforge')
    const instance = await createInstance({
      name: meta.name || path.basename(sourceDir),
      mcVersion,
      loader,
      loaderVersion: loaderVersion || undefined,
      group: meta.group
    })
    for (const folder of ['minecraft', '.minecraft']) {
      const root = path.join(sourceDir, folder)
      if (fs.existsSync(root)) fs.cpSync(root, instanceDir(instance.id), { recursive: true, force: true })
    }
    return instance
  }

  throw new Error('Unsupported modpack format. Use a CurseForge zip, an .mrpack or a Prism/MultiMC instance.')
}

export async function installModpackFromProvider(
  provider: 'curseforge' | 'modrinth',
  projectId: string,
  fileId?: string
): Promise<Instance> {
  const project = await getProject(provider, projectId)
  const file = fileId ? await getContentFile(provider, projectId, fileId) : project.files[0]
  if (!file) throw new Error('This modpack has no downloadable files.')
  const tempDir = path.join(cacheDir(), 'modpacks', crypto.randomUUID())
  ensureDir(tempDir)
  const archive = path.join(tempDir, file.fileName.endsWith('.zip') || file.fileName.endsWith('.mrpack') ? file.fileName : `${file.fileName}.zip`)
  notifyContentProgress({ stage: 'modpack', current: 0, total: file.size, detail: `Downloading ${project.name}` })
  await downloadToFile(file.url, archive, {
    sha1: file.sha1,
    size: file.size,
    label: project.name,
    onProgress: (received, total) =>
      notifyContentProgress({ stage: 'modpack', current: received, total: total || 1, detail: `Downloading ${project.name}` })
  })
  const extractDir = path.join(tempDir, 'extracted')
  ensureDir(extractDir)
  new AdmZip(archive).extractAllTo(extractDir, true)
  const instance = await installModpackFromSource(provider, extractDir, {
    name: project.name,
    summary: project.summary,
    icon: project.iconUrl
  })
  persist({
    ...instance,
    modpack: { provider, projectId, versionId: file.id, name: project.name }
  })
  fs.rmSync(tempDir, { recursive: true, force: true })
  return instance
}

export async function exportModpack(id: string, format: 'mrpack' | 'curseforge'): Promise<string> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const items = contentFor(id)
  const zip = new AdmZip()
  const safeName = sanitizeFileName(instance.name)
  const target = path.join(app.getPath('downloads'), `${safeName}-${format === 'mrpack' ? 'mrpack' : 'curseforge'}.zip`)

  if (format === 'mrpack') {
    const files: MrIndex['files'] = []
    for (const entry of items) {
      if (!entry.url || !entry.sha1) continue
      const absolute = path.join(instanceDir(id), entry.relPath)
      if (!fs.existsSync(absolute)) continue
      files.push({
        path: entry.relPath.replace(/\\/g, '/'),
        hashes: { sha1: entry.sha1 },
        downloads: [entry.url],
        fileSize: fs.statSync(absolute).size
      })
    }
    const index: MrIndex = {
      formatVersion: 1,
      game: 'minecraft',
      versionId: '1.0.0',
      name: instance.name,
      summary: instance.description,
      files,
      dependencies: {
        minecraft: instance.mcVersion,
        ...(instance.loader === 'fabric' && instance.loaderVersion
          ? { 'fabric-loader': instance.loaderVersion }
          : instance.loader === 'quilt' && instance.loaderVersion
            ? { 'quilt-loader': instance.loaderVersion }
            : instance.loader === 'forge' && instance.loaderVersion
              ? { forge: instance.loaderVersion }
              : instance.loader === 'neoforge' && instance.loaderVersion
                ? { neoforge: instance.loaderVersion }
                : {})
      }
    }
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2)))
    zip.addFile('overrides/instance.json', Buffer.from(JSON.stringify(instance, null, 2)))
    zip.writeZip(target)
    return target
  }

  const cfFiles = items.filter((entry) => entry.provider === 'curseforge' && !entry.projectId.startsWith('local:'))
  const manifest = {
    minecraft: {
      version: instance.mcVersion,
      modLoaders: instance.loader === 'vanilla' ? [] : [{ id: `${instance.loader}-${instance.loaderVersion}`, primary: true }]
    },
    manifestType: 'minecraftModpack',
    manifestVersion: 1,
    name: instance.name,
    version: '1.0.0',
    author: 'Unknow Launcher',
    files: cfFiles.map((entry) => ({ projectID: Number(entry.projectId), fileID: Number(entry.versionId), required: true })),
    overrides: 'overrides'
  }
  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2)))
  for (const folder of ['config', 'resourcepacks', 'shaderpacks', 'datapacks']) {
    const source = path.join(instanceDir(id), folder)
    if (fs.existsSync(source)) zip.addLocalFolder(source, `overrides/${folder}`)
  }
  const iconPath = path.join(instanceDir(id), 'icon.png')
  if (fs.existsSync(iconPath)) zip.addLocalFile(iconPath, 'overrides')
  zip.writeZip(target)
  return target
}

export async function importFromPath(sourcePath: string): Promise<ImportResult> {
  const stat = fs.statSync(sourcePath)
  if (stat.isDirectory()) {
    const instance = await installModpackFromSource('curseforge', sourcePath, { name: path.basename(sourcePath) })
    return { instances: [instance], message: `Imported ${instance.name}` }
  }
  if (!/\.(zip|mrpack)$/i.test(sourcePath)) throw new Error('Select a .zip or .mrpack file, or an instance folder.')
  const tempDir = path.join(cacheDir(), 'imports', crypto.randomUUID())
  ensureDir(tempDir)
  new AdmZip(sourcePath).extractAllTo(tempDir, true)
  const instance = await installModpackFromSource('curseforge', tempDir, {
    name: path.basename(sourcePath).replace(/\.(zip|mrpack)$/i, '')
  })
  fs.rmSync(tempDir, { recursive: true, force: true })
  return { instances: [instance], message: `Imported ${instance.name}` }
}

/* ------------------------------- backups ------------------------------- */

export async function createBackup(id: string): Promise<string> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  ensureDir(BACKUPS_DIR)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = path.join(BACKUPS_DIR, `${sanitizeFileName(instance.name)}-${stamp}.zip`)
  const zip = new AdmZip()
  zip.addLocalFolder(instanceDir(id))
  zip.writeZip(target)
  const settings = settingsStore.get()
  const backups = fs
    .readdirSync(BACKUPS_DIR)
    .filter((name) => name.startsWith(`${sanitizeFileName(instance.name)}-`))
    .sort()
  while (backups.length > settings.maxBackups) {
    const oldest = backups.shift()
    if (oldest) fs.rmSync(path.join(BACKUPS_DIR, oldest), { force: true })
  }
  return target
}

export function listBackups(id: string): { name: string; path: string; size: number; createdAt: number }[] {
  const instance = getInstance(id)
  if (!instance || !fs.existsSync(BACKUPS_DIR)) return []
  const prefix = sanitizeFileName(instance.name)
  return fs
    .readdirSync(BACKUPS_DIR)
    .filter((name) => name.startsWith(`${prefix}-`) && name.endsWith('.zip'))
    .map((name) => {
      const full = path.join(BACKUPS_DIR, name)
      const stat = fs.statSync(full)
      return { name, path: full, size: stat.size, createdAt: stat.mtimeMs }
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function restoreBackup(id: string, backupPath: string): void {
  const target = instanceDir(id)
  new AdmZip(backupPath).extractAllTo(target, true)
}

/* ------------------------------- worlds & screenshots ------------------------------- */

export function listWorlds(id: string): WorldInfo[] {
  const saves = path.join(instanceDir(id), 'saves')
  if (!fs.existsSync(saves)) return []
  return fs
    .readdirSync(saves, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const full = path.join(saves, entry.name)
      const level = path.join(full, 'level.dat')
      let size = 0
      const walk = (dir: string): void => {
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
          const itemPath = path.join(dir, item.name)
          if (item.isDirectory()) walk(itemPath)
          else size += fs.statSync(itemPath).size
        }
      }
      try {
        walk(full)
      } catch {
        // unreadable world
      }
      const icon = path.join(full, 'icon.png')
      return {
        name: entry.name,
        folder: entry.name,
        path: full,
        size,
        lastPlayed: fs.existsSync(level) ? fs.statSync(level).mtimeMs : fs.statSync(full).mtimeMs,
        iconUrl: fs.existsSync(icon) ? icon : undefined
      }
    })
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
}

export function deleteWorld(id: string, folder: string): void {
  fs.rmSync(safeJoin(path.join(instanceDir(id), 'saves'), folder), { recursive: true, force: true })
}

export async function backupWorld(id: string, folder: string): Promise<string> {
  ensureDir(BACKUPS_DIR)
  const source = safeJoin(path.join(instanceDir(id), 'saves'), folder)
  const target = path.join(BACKUPS_DIR, `${sanitizeFileName(folder)}-world-${Date.now()}.zip`)
  const zip = new AdmZip()
  zip.addLocalFolder(source)
  zip.writeZip(target)
  return target
}

export function listScreenshots(id: string): ScreenshotInfo[] {
  const dir = path.join(instanceDir(id), 'screenshots')
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(png|jpg|jpeg)$/i.test(entry.name))
    .map((entry) => {
      const full = path.join(dir, entry.name)
      const stat = fs.statSync(full)
      return {
        name: entry.name,
        path: full,
        size: stat.size,
        modified: stat.mtimeMs,
        url: `unknow://media/${encodeURIComponent(full)}`
      }
    })
    .sort((a, b) => b.modified - a.modified)
}

export function deleteScreenshot(id: string, screenshotPath: string): void {
  try {
    fs.rmSync(safeJoin(instanceDir(id), path.relative(instanceDir(id), screenshotPath)), { force: true })
  } catch {
    fs.rmSync(screenshotPath, { force: true })
  }
}

/* ------------------------------- logs ------------------------------- */

export function readLogs(id: string): LogLine[] {
  const file = path.join(instanceDir(id), 'logs', 'launch.log')
  if (!fs.existsSync(file)) return []
  const content = fs.readFileSync(file, 'utf-8')
  const lines = content.split(/\r?\n/).filter(Boolean).slice(-1500)
  return lines.map((line) => ({
    stream: /ERROR|FATAL|Exception|\bat \w+\./.test(line) ? 'stderr' : 'stdout',
    line,
    time: Date.now()
  }))
}

export function clearLogs(id: string): void {
  fs.writeFileSync(path.join(instanceDir(id), 'logs', 'launch.log'), '')
}

export function exportLogs(id: string): string {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const zip = new AdmZip()
  const logs = path.join(instanceDir(id), 'logs')
  if (fs.existsSync(logs)) zip.addLocalFolder(logs)
  const crashes = path.join(instanceDir(id), 'crash-reports')
  if (fs.existsSync(crashes)) zip.addLocalFolder(crashes, 'crash-reports')
  if (!zip.getEntries().length) throw new Error('No logs to export yet. Launch the game once first.')
  const target = path.join(app.getPath('downloads'), `${sanitizeFileName(instance.name)}-logs.zip`)
  zip.writeZip(target)
  return target
}

/* ------------------------------- helper for UI ------------------------------- */

export function instanceIconUrl(id: string): string | undefined {
  const local = path.join(instanceDir(id), 'icon.png')
  return fs.existsSync(local) ? `unknow://media/${encodeURIComponent(local)}` : undefined
}

export function setInstanceGroup(id: string, group: string | null): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const updated = { ...instance, group: group ?? undefined }
  persist(updated)
  return updated
}

export function saveInstanceIcon(id: string, sourcePath: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const target = path.join(instanceDir(id), 'icon.png')
  fs.copyFileSync(sourcePath, target)
  const updated = { ...instance, icon: target }
  persist(updated)
  return updated
}

export function saveInstanceBanner(id: string, sourcePath: string): Instance {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  const target = path.join(instanceDir(id), 'banner.png')
  fs.copyFileSync(sourcePath, target)
  const updated = { ...instance, banner: target }
  persist(updated)
  return updated
}

export async function suggestedRam(id: string): Promise<{ recommended: number }> {
  const os = await import('node:os')
  const totalGb = os.totalmem() / 1024 ** 3
  const items = contentFor(id)
  const modCount = items.filter((entry) => entry.type === 'mod').length
  const base = Math.min(8192, Math.max(2048, Math.round((totalGb * 0.25) / 512) * 512))
  const extra = Math.min(4096, Math.floor(modCount / 50) * 512)
  return { recommended: Math.min(Math.round(totalGb * 1024 * 0.5), base + extra) }
}

export { LOGS_DIR, instancesDir, DEFAULT_SETTINGS, sha1File }
