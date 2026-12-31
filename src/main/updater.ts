import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { app, dialog, shell } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import semver from 'semver'
import { logger } from './logger'
import { LOGS_DIR } from './paths'
import { settingsStore } from './store'
import { tasks } from './tasks'
import {
  armWatchdog,
  isUpdateStillPending,
  parsePendingUpdate,
  readTail,
  serializePendingUpdate,
  verifyInstaller
} from './updateFiles'
import type { UpdateState } from '../shared/types'

const RELEASES_API = 'https://api.github.com/repos/friendlyssmp-blip/Unknow-Launcher/releases?per_page=30'
const RELEASES_PAGE = 'https://github.com/friendlyssmp-blip/Unknow-Launcher/releases'
const FIRST_CHECK_DELAY = 12_000
const RELEASES_TTL = 5 * 60_000
/** The pre-update cleanup must never hold the quit open forever. */
const CLEANUP_TIMEOUT = 3000

interface GithubRelease {
  tag_name: string
  name?: string
  body?: string
  html_url: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
  assets?: { name: string; size: number }[]
}

/** Highest non-draft release by semver, so drafts and stale tags never win. */
function pickLatest(releases: GithubRelease[]): GithubRelease | null {
  let best: GithubRelease | null = null
  let bestVersion: string | null = null
  for (const release of releases) {
    if (release.draft) continue
    const version = release.tag_name.replace(/^v/i, '').trim()
    if (!semver.valid(version)) continue
    if (!bestVersion || semver.gt(version, bestVersion)) {
      best = release
      bestVersion = version
    }
  }
  return best
}

let state: UpdateState = { status: 'idle' }
let sink: ((value: UpdateState) => void) | null = null
let initialized = false
let releaseUrl: string | undefined
let intervalTimer: NodeJS.Timeout | null = null
let firstCheckTimer: NodeJS.Timeout | null = null
let releasesCache: { at: number; releases: GithubRelease[] } | null = null
const noteCache = new Map<string, string | undefined>()
let beforeQuit: (() => Promise<void> | void) | null = null
/** Names of the games that are open; the update never stops them. */
let runningGamesProbe: () => string[] = () => []
/** Guards a second install while the first one is still closing the app. */
let installing = false

/**
 * Cleanup the launcher runs just before the installer replaces its files:
 * downloads are cancelled and file handles released, so the previous
 * uninstaller cannot fail because of a locked .exe/.asar.
 */
export function setBeforeQuitHook(fn: () => Promise<void> | void): void {
  beforeQuit = fn
}

/** Lets the updater ask which instances are running without a module cycle. */
export function setRunningGamesProbe(fn: () => string[]): void {
  runningGamesProbe = fn
}

function runningGames(): string[] {
  try {
    return runningGamesProbe()
  } catch (error) {
    logger.warn('Could not read the running games before updating', error)
    return []
  }
}

function attemptFile(): string {
  return path.join(app.getPath('userData'), 'update-attempt.json')
}

function setupLogFile(): string {
  try {
    return path.join(app.getPath('temp'), 'unknow-launcher-setup.log')
  } catch {
    return ''
  }
}

/**
 * electron-updater keeps the download in `<name>-updater/pending`; its path is
 * derived from the package name, so both spellings are checked.
 */
function pendingDir(): string | null {
  const local = process.env.LOCALAPPDATA
  if (!local) return null
  const candidates = [
    path.join(local, 'unknow-launcher-updater', 'pending'),
    path.join(local, 'UnknowLauncher-updater', 'pending')
  ]
  return candidates.find((dir) => fs.existsSync(dir)) ?? null
}

function readUpdateInfo(dir: string): { fileName?: string; sha512?: string } | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'update-info.json'), 'utf-8')) as {
      fileName?: string
      sha512?: string
    }
  } catch {
    return null
  }
}

function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true })
  } catch (error) {
    logger.warn(`Could not remove ${file}`, error)
  }
}

/**
 * Verifies the file electron-updater downloaded against `latest.yml` before the
 * launcher is closed. A corrupt download is deleted so the next attempt starts
 * clean instead of launching a broken setup.
 */
async function checkDownloadedInstaller(): Promise<{ file: string | null; ok: boolean; reason?: string }> {
  const dir = pendingDir()
  if (!dir) return { file: null, ok: true }
  const info = readUpdateInfo(dir)
  const fileName = info?.fileName ?? (state.version ? `Unknow-Launcher-${state.version}-Setup.exe` : undefined)
  if (!fileName) return { file: null, ok: true }
  const file = path.join(dir, fileName)
  const result = await verifyInstaller(file, { size: state.total, sha512: info?.sha512 })
  if (result.ok) {
    logger.info(`Update installer verified: ${fileName}`)
    return { file, ok: true }
  }
  logger.warn(`Discarding the downloaded update: ${result.reason}`)
  removeQuietly(file)
  removeQuietly(path.join(dir, 'update-info.json'))
  return { file: null, ok: false, reason: result.reason }
}

/** Installers from another version only waste disk and confuse a retry. */
function cleanStalePending(): void {
  const dir = pendingDir()
  if (!dir || !state.version) return
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.toLowerCase().endsWith('.exe')) continue
      if (name.includes(state.version)) continue
      removeQuietly(path.join(dir, name))
      logger.info(`Removed a stale update installer: ${name}`)
    }
  } catch (error) {
    logger.warn('Could not clean the update cache', error)
  }
}

async function runBeforeQuit(): Promise<void> {
  if (!beforeQuit) return
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, CLEANUP_TIMEOUT))
  try {
    await Promise.race([Promise.resolve(beforeQuit()), timeout])
  } catch (error) {
    logger.warn('Pre-update cleanup failed', error)
  }
}

function rememberAttempt(target: string): void {
  try {
    fs.mkdirSync(path.dirname(attemptFile()), { recursive: true })
    fs.writeFileSync(attemptFile(), serializePendingUpdate({ from: app.getVersion(), to: target, at: Date.now() }))
    logger.info(`Update attempt recorded: ${app.getVersion()} -> ${target}`)
  } catch (error) {
    logger.warn('Could not record the update attempt', error)
  }
}

/**
 * Detached relaunch guard: the setup replaces the launcher files, so anything
 * running from the install folder would lock them. The guard is the launcher
 * binary in headless mode, not a generated batch: it never opens a console and
 * waits with native process checks instead of listing processes through a
 * shell.
 */
function armRelaunchGuard(target: string, setupPid: number): void {
  if (process.platform !== 'win32') return
  try {
    const decision = armWatchdog({
      launcherPid: process.pid,
      exePath: process.execPath,
      setupPid,
      target,
      userData: app.getPath('userData'),
      logsDir: LOGS_DIR,
      host: process.execPath
    })
    if (decision.arm) logger.info('Relaunch guard armed; it reopens the launcher if the setup does not')
    else logger.info(`Relaunch guard skipped: ${decision.reason ?? 'not needed'}`)
  } catch (error) {
    logger.warn('Could not arm the relaunch guard', error)
  }
}

/** Returns the setup pid so the guard can wait for that exact process. */
function spawnInstaller(file: string): number {
  if (process.platform !== 'win32') return 0
  try {
    // Visible progress (no /S): a failing setup must not look like a crash.
    const child = spawn(file, ['--updated', '--force-run'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    })
    child.on('error', (error) => logger.error('The update installer failed to start', error))
    child.unref()
    if (child.pid === undefined) {
      logger.error('The update installer did not start')
      return 0
    }
    logger.info(`Update installer started (pid ${child.pid}): ${file}`)
    return child.pid
  } catch (error) {
    logger.error('The update installer could not be spawned', error)
    return 0
  }
}

async function showUpdateError(message: string, detail: string): Promise<void> {
  try {
    const result = await dialog.showMessageBox({
      type: 'error',
      title: 'Unknow Launcher update',
      message,
      detail: detail.slice(0, 3500),
      buttons: ['Open logs', 'OK'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    if (result.response === 0) await shell.openPath(LOGS_DIR)
  } catch (error) {
    logger.warn('Could not show the update error dialog', error)
  }
}

async function quitAndInstallSafely(): Promise<void> {
  if (installing) {
    logger.info('An update install is already running')
    return
  }
  installing = true
  try {
    const target = state.version ?? app.getVersion()
    // Games run detached from the launcher. The installer only replaces
    // launcher files, so an open game keeps its window and its world while the
    // launcher closes and reopens on the new version.
    const open = runningGames()
    if (open.length) {
      logger.info(`Updating with a game open; it keeps running: ${open.join(', ')}`)
      publish({
        status: 'downloaded',
        message: `Restarting the launcher to install the update. ${open.join(', ')} keeps running.`
      })
    }

    if (!app.isPackaged) {
      if (releaseUrl) await shell.openExternal(releaseUrl)
      publish({ status: 'available', message: 'Opened the release download page in your browser.' })
      installing = false
      return
    }

    const verified = await checkDownloadedInstaller()
    if (!verified.ok) {
      publish({
        status: 'error',
        message: `The downloaded installer was incomplete (${verified.reason ?? 'unknown reason'}). Downloading it again…`
      })
      installing = false
      await downloadUpdate()
      return
    }

    rememberAttempt(target)
    await runBeforeQuit()
    const setupPid = verified.file ? spawnInstaller(verified.file) : 0
    armRelaunchGuard(target, setupPid)

    if (setupPid > 0) {
      // The setup owns the restart now. Releasing the lock lets the new build
      // start even if this process lingers for a moment.
      app.releaseSingleInstanceLock()
      setTimeout(() => app.quit(), 900)
      // A modal, a hidden-to-tray window or a stuck handle must never keep the
      // launcher alive while the setup waits to replace its files.
      setTimeout(() => {
        logger.warn('The launcher did not quit for the update; forcing the exit')
        app.exit(0)
      }, 8000).unref()
      return
    }

    // Fallback: electron-updater knows its own installer path and relaunch flag.
    logger.warn('Falling back to electron-updater quitAndInstall')
    autoUpdater.quitAndInstall(false, true)
    setTimeout(() => app.exit(0), 8000).unref()
  } catch (error) {
    installing = false
    const message = error instanceof Error ? error.message : 'Unknown error'
    logger.error('The update could not be installed', error)
    publish({ status: 'error', message: `The update could not be installed: ${message}` })
    await showUpdateError('The update could not be installed', `${message}\n\nLogs: ${LOGS_DIR}`)
  }
}

async function promptFailedUpdate(pending: { from: string; to: string }, log: string): Promise<void> {
  try {
    const result = await dialog.showMessageBox({
      type: 'warning',
      title: 'Unknow Launcher update',
      message: `The update to v${pending.to} did not install.`,
      detail:
        `You are still on v${pending.from}. You can retry, download the installer, or go back to v${pending.from} from ${RELEASES_PAGE}/tag/v${pending.from}.` +
        (log ? `\n\n${log}` : ''),
      buttons: ['Retry now', 'Download installer', 'Open logs', 'Later'],
      defaultId: 0,
      cancelId: 3,
      noLink: true
    })
    if (result.response === 0) {
      const checked = await checkForUpdates()
      if (checked.status === 'available') await downloadUpdate()
    } else if (result.response === 1) {
      await shell.openExternal(releaseUrl ?? `${RELEASES_PAGE}/tag/v${pending.to}`)
    } else if (result.response === 2) {
      await shell.openPath(LOGS_DIR)
    }
  } catch (error) {
    logger.warn('Could not show the failed update notice', error)
  }
}

/**
 * Runs once at startup: if the build is older than the version the last attempt
 * targeted, the installer never replaced the files. The state carries the setup
 * log so the update card and the dialog can explain why.
 */
export function verifyPendingUpdate(): void {
  let pending = null as ReturnType<typeof parsePendingUpdate>
  try {
    pending = parsePendingUpdate(fs.readFileSync(attemptFile(), 'utf-8'))
  } catch {
    return
  }
  if (!pending) return
  const current = app.getVersion()
  if (!isUpdateStillPending(current, pending.to)) {
    logger.info(`Update to ${pending.to} is installed; running ${current}`)
    removeQuietly(attemptFile())
    return
  }
  const log = readTail(setupLogFile(), 12)
  logger.warn(`Update to ${pending.to} did not install; still on ${current}`)
  publish({
    status: 'error',
    currentVersion: current,
    failedVersion: pending.to,
    attemptLog: log || undefined,
    message: `The update to v${pending.to} did not install. You are still on v${current}.`
  })
  setTimeout(() => void promptFailedUpdate(pending, log), 2500)
}

export function setUpdaterSink(fn: (value: UpdateState) => void): void {
  sink = fn
}

function publish(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  sink?.(state)
}

function notesToString(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) return undefined
  if (typeof notes === 'string') return notes
  return notes.map((note) => `## ${note.version}\n${note.note ?? ''}`).join('\n\n')
}

async function fetchReleases(): Promise<GithubRelease[]> {
  if (releasesCache && Date.now() - releasesCache.at < RELEASES_TTL) return releasesCache.releases
  const response = await fetch(RELEASES_API, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': `Unknow-Launcher/${app.getVersion()}`
    }
  })
  if (!response.ok) throw new Error(`GitHub responded with ${response.status}`)
  const body = (await response.json()) as GithubRelease[] | GithubRelease
  const releases = Array.isArray(body) ? body : [body]
  releasesCache = { at: Date.now(), releases }
  return releases
}

/**
 * Release notes for the running build, used by the one-time “What's new”
 * panel after an upgrade. Notes live on the GitHub release body.
 */
export async function getUpdateHistory(): Promise<{ version: string; notes?: string; date?: string }[]> {
  try {
    const releases = await fetchReleases()
    return releases.slice(0, 8).map((release) => ({
      version: release.tag_name.replace(/^v/i, '').trim(),
      notes: release.body?.trim() || undefined,
      date: release.published_at
    }))
  } catch (error) {
    logger.warn('Could not load the update history', error)
    return []
  }
}

export async function getChangelogForCurrentVersion(): Promise<{ version: string; notes?: string }> {
  const version = app.getVersion()
  if (noteCache.has(version)) return { version, notes: noteCache.get(version) }
  try {
    const releases = await fetchReleases()
    const release = releases.find((entry) => entry.tag_name.replace(/^v/i, '').trim() === version)
    const notes = release?.body?.trim() || undefined
    noteCache.set(version, notes)
    return { version, notes }
  } catch (error) {
    logger.warn('Could not load release notes for the running version', error)
    return { version }
  }
}

/** Configured minutes between background checks; 0 means manual only. */
function intervalMinutes(): number {
  const value = settingsStore.get().updateIntervalMinutes
  return typeof value === 'number' && value >= 0 ? value : 60
}

function scheduleNextCheck(): void {
  if (intervalTimer) {
    clearInterval(intervalTimer)
    intervalTimer = null
  }
  const minutes = intervalMinutes()
  if (minutes <= 0) return
  intervalTimer = setInterval(() => {
    void checkForUpdates()
  }, minutes * 60_000)
}

/** Called after the interval setting changes so the new timer takes effect. */
export function applyUpdateInterval(): void {
  scheduleNextCheck()
}

async function autoDownloadIfEnabled(): Promise<void> {
  if (!app.isPackaged || !settingsStore.get().autoInstallUpdates) return
  if (state.status !== 'available') return
  await downloadUpdate()
}

/**
 * Release metadata check that works in every build type (dev, unpacked or
 * installed). electron-updater only knows how to replace an installed app, but
 * the launcher can still tell the user a newer release exists and send them to
 * the download page.
 */
async function checkGithubRelease(): Promise<UpdateState> {
  const current = app.getVersion()
  publish({ status: 'checking', currentVersion: current, message: undefined, percent: undefined })

  let release: GithubRelease | null = null
  try {
    release = pickLatest(await fetchReleases())
    if (!release) {
      publish({
        status: 'not-available',
        version: current,
        currentVersion: current,
        message: `No releases have been published yet. You are running v${current}.`
      })
      return state
    }
  } catch (error) {
    publish({
      status: 'error',
      currentVersion: current,
      message: error instanceof Error ? `Update check failed: ${error.message}` : 'Update check failed'
    })
    return state
  }

  const latestVersion = release.tag_name.replace(/^v/i, '').trim()
  releaseUrl = release.html_url

  if (semver.valid(latestVersion) && semver.valid(current) && semver.gt(latestVersion, current)) {
    publish({
      status: 'available',
      currentVersion: current,
      version: latestVersion,
      notes: release.body?.trim() || undefined,
      releaseDate: release.published_at,
      total: release.assets?.find((asset) => asset.name.toLowerCase().endsWith('-setup.exe'))?.size,
      url: release.html_url,
      message: app.isPackaged
        ? undefined
        : 'Download the installer from the release page to update this development build.'
    })
    await autoDownloadIfEnabled()
    return state
  }

  publish({
    status: 'not-available',
    currentVersion: current,
    version: current,
    notes: undefined
  })
  return state
}

function updateTaskSeed(): { key: string; title: string; kind: 'update' } {
  return {
    key: 'update:download',
    title: state.version ? `Updating Unknow Launcher to ${state.version}` : 'Updating Unknow Launcher',
    kind: 'update'
  }
}

export function initUpdater(): void {
  if (initialized) return
  initialized = true
  autoUpdater.logger = logger
  autoUpdater.autoDownload = false
  // Never install behind the user's back on a normal quit: the launcher is the
  // only path that verifies the file, arms the watchdog and shows the progress.
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.autoRunAppAfterInstall = true

  autoUpdater.on('checking-for-update', () => publish({ status: 'checking' }))
  autoUpdater.on('update-available', (info) => {
    publish({
      status: 'available',
      currentVersion: app.getVersion(),
      version: info.version,
      notes: notesToString(info.releaseNotes),
      releaseDate: info.releaseDate
    })
    void autoDownloadIfEnabled()
  })
  autoUpdater.on('update-not-available', () =>
    publish({ status: 'not-available', currentVersion: app.getVersion(), percent: undefined })
  )
  autoUpdater.on('download-progress', (progress) => {
    publish({
      status: 'downloading',
      percent: Math.round(progress.percent),
      transferred: progress.transferred,
      total: progress.total
    })
    try {
      tasks.trackProgress(updateTaskSeed(), {
        stage: 'update',
        detail: `Downloading update ${Math.round(progress.percent)}%`,
        current: progress.transferred,
        total: progress.total
      })
    } catch (error) {
      logger.warn('Could not report the update download progress', error)
    }
  })
  autoUpdater.on('update-downloaded', (info) => {
    const open = runningGames()
    publish({
      status: 'downloaded',
      version: info.version,
      notes: notesToString(info.releaseNotes),
      percent: 100,
      message: open.length
        ? `Update ready — restarting the launcher to install it. ${open.join(', ')} keeps running.`
        : 'Update ready — the launcher restarts in a moment to install it.'
    })
    try {
      tasks.trackProgress(updateTaskSeed(), { stage: 'update', detail: 'Update downloaded', current: 1, total: 1, done: true })
    } catch (error) {
      logger.warn('Could not finish the update task', error)
    }
    if (open.length) logger.info(`Update downloaded with a game open; installing without closing ${open.join(', ')}`)
    // Automatic updates restart on their own; manual updates wait for
    // "Restart to finish" so the downloaded installer can be verified first.
    if (settingsStore.get().autoInstallUpdates) {
      setTimeout(() => void quitAndInstallSafely(), 1500)
    }
  })
  autoUpdater.on('error', (error) => {
    logger.warn('Updater error', error)
    publish({ status: 'error', message: error.message })
    try {
      tasks.trackProgress(updateTaskSeed(), { stage: 'update', detail: error.message, current: 0, total: 1, done: true, failed: true })
    } catch {
      // the task list is optional; the state already carries the error
    }
  })

  firstCheckTimer = setTimeout(() => {
    firstCheckTimer = null
    void checkForUpdates()
  }, FIRST_CHECK_DELAY)
  scheduleNextCheck()
}

export function getUpdateState(): UpdateState {
  return { currentVersion: app.getVersion(), ...state }
}

export async function checkForUpdates(): Promise<UpdateState> {
  // Every check (manual or timer) restarts the interval so ticks stay spaced.
  scheduleNextCheck()
  // Never install without telling the user an update was found first unless
  // fully automatic updates were enabled in Settings.
  publish({ status: 'checking', currentVersion: app.getVersion() })
  if (!app.isPackaged) return checkGithubRelease()
  try {
    await autoUpdater.checkForUpdates()
    // Only trust a positive result from electron-updater. "not-available" or
    // "error" can also mean its latest.yml feed is missing or stale, so the
    // published GitHub release is the authoritative fallback.
    if (state.status === 'available' || state.status === 'downloading' || state.status === 'downloaded') {
      return state
    }
  } catch (error) {
    logger.warn('electron-updater check failed, using GitHub releases', error)
  }
  return checkGithubRelease()
}

export async function downloadUpdate(): Promise<void> {
  if (!app.isPackaged) {
    if (!releaseUrl) await checkGithubRelease()
    if (releaseUrl) {
      await shell.openExternal(releaseUrl)
      publish({ status: 'available', message: 'Opened the release download page in your browser.' })
    }
    return
  }
  try {
    // A file left by another version must not be reused for this one.
    cleanStalePending()
    publish({ status: 'downloading', percent: 0 })
    try {
      tasks.trackProgress(updateTaskSeed(), { stage: 'update', detail: 'Starting the update download', current: 0, total: state.total ?? 1 })
    } catch (error) {
      logger.warn('Could not start the update task', error)
    }
    await autoUpdater.downloadUpdate()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Update download failed'
    logger.error('The update download failed', error)
    publish({ status: 'error', message: `Update download failed: ${message}` })
    try {
      tasks.trackProgress(updateTaskSeed(), { stage: 'update', detail: message, current: 0, total: 1, done: true, failed: true })
    } catch {
      // the task list is optional; the error is already published
    }
    await showUpdateError('The update could not be downloaded', `${message}\n\nLogs: ${LOGS_DIR}`)
  }
}

/**
 * Install button. Works in every state the UI can show it in, including a
 * downloaded update that is waiting because Minecraft is open: the cleanup only
 * closes the launcher, and the game keeps its own process.
 */
export function installUpdate(): void {
  if (!app.isPackaged) {
    if (releaseUrl) void shell.openExternal(releaseUrl)
    publish({ status: 'available', message: 'Opened the release download page in your browser.' })
    return
  }
  if (state.status === 'checking' || state.status === 'downloading') {
    publish({ status: state.status, message: 'The update is still downloading. Install it when the bar reaches 100%.' })
    return
  }
  if (state.status === 'available') {
    // Nothing downloaded yet on this run: fetch it, then the install button
    // appears instead of restarting into an installer that is not there.
    void downloadUpdate()
    return
  }
  // Never stop tracked games on this path: Minecraft owns its own process.
  setImmediate(() => void quitAndInstallSafely())
}
