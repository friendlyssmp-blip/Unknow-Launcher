import { app, shell } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import semver from 'semver'
import { logger } from './logger'
import type { UpdateState } from '../shared/types'

const RELEASES_API = 'https://api.github.com/repos/friendlyssmp-blip/Unknow-Launcher/releases?per_page=30'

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

/**
 * Release metadata check that works in every build type (dev, unpacked or
 * installed). electron-updater only knows how to replace an installed app, but
 * the launcher can still tell the user a newer release exists and send them to
 * the download page.
 */
async function checkGithubRelease(): Promise<UpdateState> {
  const current = app.getVersion()
  publish({ status: 'checking', message: undefined, percent: undefined })

  let release: GithubRelease | null = null
  try {
    const response = await fetch(RELEASES_API, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': `Unknow-Launcher/${current}`
      }
    })
    if (!response.ok) throw new Error(`GitHub responded with ${response.status}`)
    const releases = (await response.json()) as GithubRelease[] | GithubRelease
    release = pickLatest(Array.isArray(releases) ? releases : [releases])
    if (!release) {
      publish({
        status: 'not-available',
        version: current,
        message: `No releases have been published yet. You are running v${current}.`
      })
      return state
    }
  } catch (error) {
    publish({
      status: 'error',
      message: error instanceof Error ? `Update check failed: ${error.message}` : 'Update check failed'
    })
    return state
  }

  const latestVersion = release.tag_name.replace(/^v/i, '').trim()
  releaseUrl = release.html_url

  if (semver.valid(latestVersion) && semver.valid(current) && semver.gt(latestVersion, current)) {
    publish({
      status: 'available',
      version: latestVersion,
      notes: release.body || undefined,
      releaseDate: release.published_at,
      url: release.html_url,
      message: app.isPackaged
        ? undefined
        : 'Download the installer from the release page to update this development build.'
    })
    return state
  }

  publish({
    status: 'not-available',
    version: current,
    notes: undefined,
    message: `You are up to date on v${current}.`
  })
  return state
}

export function initUpdater(): void {
  if (initialized) return
  initialized = true
  autoUpdater.logger = logger
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => publish({ status: 'checking' }))
  autoUpdater.on('update-available', (info) => {
    publish({ status: 'available', version: info.version, notes: notesToString(info.releaseNotes), releaseDate: info.releaseDate })
  })
  autoUpdater.on('update-not-available', () => publish({ status: 'not-available', percent: undefined }))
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
      message: 'Installing the update and restarting the launcher...'
    })
    // Apply automatically; leaving the user on a restart dead-end is worse.
    setTimeout(() => autoUpdater.quitAndInstall(false, true), 1500)
  })
  autoUpdater.on('error', (error) => {
    logger.warn('Updater error', error)
    publish({ status: 'error', message: error.message })
  })

  setTimeout(() => {
    void checkForUpdates()
  }, 12000)
  setInterval(() => {
    void checkForUpdates()
  }, 4 * 60 * 60 * 1000)
}

export function getUpdateState(): UpdateState {
  return state
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged) return checkGithubRelease()
  try {
    publish({ status: 'checking' })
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
    setImmediate(() => autoUpdater.quitAndInstall(false, true))
    return
  }
  if (releaseUrl) void shell.openExternal(releaseUrl)
}
