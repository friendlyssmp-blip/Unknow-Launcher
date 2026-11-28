import { app, shell } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import semver from 'semver'
import { logger } from './logger'
import { settingsStore } from './store'
import type { UpdateState } from '../shared/types'

const RELEASES_API = 'https://api.github.com/repos/friendlyssmp-blip/Unknow-Launcher/releases?per_page=30'
const FIRST_CHECK_DELAY = 12_000
const RELEASES_TTL = 5 * 60_000

interface GithubRelease {
  tag_name: string
  name?: string
  body?: string
  html_url: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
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

/**
 * Cleanup the launcher runs just before the installer replaces its files:
 * downloads are cancelled and file handles released, so the previous
 * uninstaller cannot fail because of a locked .exe/.asar.
 */
export function setBeforeQuitHook(fn: () => Promise<void> | void): void {
  beforeQuit = fn
}

async function quitAndInstallSafely(): Promise<void> {
  try {
    await beforeQuit?.()
  } catch (error) {
    logger.warn('Pre-update cleanup failed', error)
  }
  try {
    // Silent install, then start the launcher again. The setup closes only the
    // launcher process (no process tree), so a running game is never stopped.
    autoUpdater.quitAndInstall(true, true)
  } catch (error) {
    logger.error('quitAndInstall failed', error)
    publish({
      status: 'error',
      message: 'The update could not be installed automatically. Download the installer from the release page.'
    })
    if (releaseUrl) void shell.openExternal(releaseUrl)
  }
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
    notes: undefined,
    message: `You are on the latest version.`
  })
  return state
}

export function initUpdater(): void {
  if (initialized) return
  initialized = true
  autoUpdater.logger = logger
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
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
    publish({ status: 'not-available', currentVersion: app.getVersion(), percent: undefined, message: 'You are on the latest version.' })
  )
  autoUpdater.on('download-progress', (progress) =>
    publish({
      status: 'downloading',
      percent: Math.round(progress.percent),
      transferred: progress.transferred,
      total: progress.total
    })
  )
  autoUpdater.on('update-downloaded', (info) => {
    publish({
      status: 'downloaded',
      version: info.version,
      notes: notesToString(info.releaseNotes),
      percent: 100,
      // Games are detached processes, so only the launcher restarts here.
      message: 'Update ready — the launcher restarts, Minecraft keeps running if it is open.'
    })
    // Install silently and reopen the app: the NSIS one-click installer never
    // shows a wizard page for an existing per-user install. The cleanup hook
    // runs first so no file is locked while it replaces the install folder.
    setTimeout(() => void quitAndInstallSafely(), 1500)
  })
  autoUpdater.on('error', (error) => {
    logger.warn('Updater error', error)
    publish({ status: 'error', message: error.message })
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
    publish({ status: 'downloading', percent: 0 })
    await autoUpdater.downloadUpdate()
  } catch (error) {
    if (!releaseUrl) await checkGithubRelease()
    if (releaseUrl) await shell.openExternal(releaseUrl)
    publish({
      status: 'error',
      message: error instanceof Error ? `Update download failed: ${error.message}` : 'Update download failed'
    })
  }
}

export function installUpdate(): void {
  if (app.isPackaged && state.status === 'downloaded') {
    // Never stop tracked games on this path: Minecraft owns its own process.
    setImmediate(() => void quitAndInstallSafely())
    return
  }
  if (releaseUrl) void shell.openExternal(releaseUrl)
}
