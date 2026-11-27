import { app } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import { logger } from './logger'
import type { UpdateState } from '../shared/types'

let state: UpdateState = { status: 'idle' }
let sink: ((value: UpdateState) => void) | null = null
let initialized = false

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
    publish({ status: 'downloading', percent: Math.round(progress.percent) })
  )
  autoUpdater.on('update-downloaded', (info) =>
    publish({ status: 'downloaded', version: info.version, notes: notesToString(info.releaseNotes), percent: 100 })
  )
  autoUpdater.on('error', (error) => publish({ status: 'error', message: error.message }))

  if (app.isPackaged) {
    setTimeout(() => {
      void checkForUpdates()
    }, 12000)
    setInterval(() => {
      void checkForUpdates()
    }, 4 * 60 * 60 * 1000)
  }
}

export function getUpdateState(): UpdateState {
  return state
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged) {
    publish({ status: 'idle', message: 'Updates are available in packaged builds only.' })
    return state
  }
  try {
    publish({ status: 'checking' })
    await autoUpdater.checkForUpdates()
  } catch (error) {
    publish({ status: 'error', message: error instanceof Error ? error.message : 'Update check failed' })
  }
  return state
}

export async function downloadUpdate(): Promise<void> {
  if (!app.isPackaged) return
  try {
    publish({ status: 'downloading', percent: 0 })
    await autoUpdater.downloadUpdate()
  } catch (error) {
    publish({ status: 'error', message: error instanceof Error ? error.message : 'Update download failed' })
  }
}

export function installUpdate(): void {
  if (state.status !== 'downloaded') return
  setImmediate(() => autoUpdater.quitAndInstall(false, true))
}
