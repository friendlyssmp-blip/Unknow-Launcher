import { app, BrowserWindow, dialog, net, Notification, powerMonitor, protocol, session, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { DATA_DIR, LOGS_DIR, RUNTIMES_DIR, cacheDir, ensureBaseDirs, instancesDir, setCacheDir, setInstancesDir } from './paths'
import { accountsStore, flushAll, getActiveAccount, settingsStore } from './store'
import { applyProxy, registerIpc, send, broadcastDownloads, approvedMedia, approveMediaPath } from './ipc'
import { downloads, setDownloadSink } from './net'
import { detectJava } from './java'
import { tasks } from './tasks'
import { purgeExpiredGists } from './github'
import {
  setInstanceEvents,
  getInstance,
  clearOrphanLaunchStates,
  listInstances,
  discardStagedImports,
  migrateInstanceFolders,
  reconcileRunningGames,
  setImportProgressSink,
  startAllContentWatchers,
  startRunningMonitor,
  wireContentWatch
} from './instances'
import { setScreenshotWatchSink, stopAllContentWatches } from './contentWatch'
import { closeAgentSession } from './agent'
import { migrateAccountSecrets, purgeOfflineAccounts, refreshAllMicrosoftAccounts, setSessionExpiredSink, startSessionMaintenance } from './auth'
import { migrateGroups } from './groups'
import { createTray, destroyTray } from './tray'
import { initUpdater, setBeforeQuitHook, setRunningGamesProbe, setUpdaterSink, verifyPendingUpdate } from './updater'
import { discordRpc } from './rpc'
import { logger, mainLog, setDebugLogging } from './logger'
import { cleanStaleWatchdogFiles, isWatchdogRun, runWatchdog } from './updateFiles'
import { startPerfMonitor, watchWindowResponsiveness } from './perf'
import { loadImage } from './imageCache'
import { disposeImageDecoder } from './imageThumb'
import { removeRetiredCapesMod } from './retiredMods'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'unknow',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  }
])

function loadEnvFile(): void {
  // Dev runs from the project root, packaged builds read the .env next to the
  // executable or in the user data folder so end users can configure them.
  const candidates: string[] = [path.join(process.cwd(), '.env'), path.join(app.getAppPath(), '.env')]
  try {
    candidates.push(path.join(app.getPath('userData'), '.env'))
  } catch {
    // userData is unavailable on some restricted systems
  }
  try {
    candidates.push(path.join(path.dirname(process.execPath), '.env'))
  } catch {
    // portable builds may block process.execPath
  }
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue
    try {
      const content = fs.readFileSync(file, 'utf-8')
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) continue
        const separator = line.indexOf('=')
        if (separator < 0) continue
        const key = line.slice(0, separator).trim()
        let value = line.slice(separator + 1).trim()
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1)
        }
        if (key && process.env[key] === undefined) process.env[key] = value
      }
    } catch {
      // malformed .env files are ignored
    }
  }
}

loadEnvFile()

/**
 * Headless relaunch guard: the same binary, started with --watchdog-run. It
 * waits for the setup with native checks and exits on its own, so it never has
 * a window, a tray icon or the single-instance lock.
 */
const watchdogMode = isWatchdogRun(process.argv)
if (watchdogMode) {
  void runWatchdog(process.argv)
    .catch((error) => console.warn('The relaunch guard stopped early', error))
    .finally(() => app.exit(0))
}

let fatalDialogShown = false

function describeError(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message
  return typeof error === 'string' ? error : JSON.stringify(error)
}

/**
 * Replaces Electron's raw crash dialog with one controlled message, a log entry
 * and a link to the log folder. Only the first failure is shown; the process
 * exits afterwards so a half-initialised launcher cannot keep running.
 */
function reportFatal(kind: string, error: unknown): void {
  const detail = describeError(error)
  try {
    mainLog.error(`${kind}: ${detail}`)
  } catch {
    // The logger may be the failure; the dialog still carries the message.
  }
  if (fatalDialogShown) return
  fatalDialogShown = true
  const show = async (): Promise<void> => {
    try {
      const result = await dialog.showMessageBox({
        type: 'error',
        title: 'Unknow Launcher',
        message: 'The launcher hit an unexpected error',
        detail: `${detail}\n\nLogs: ${LOGS_DIR}`.slice(0, 4000),
        buttons: ['Open logs', 'Quit'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      if (result.response === 0) await shell.openPath(LOGS_DIR)
    } catch {
      // The error path must never throw again.
    }
    app.exit(1)
  }
  if (app.isReady()) void show()
  else app.once('ready', () => void show())
}

process.on('uncaughtException', (error) => reportFatal('Uncaught exception', error))
process.on('unhandledRejection', (reason) => reportFatal('Unhandled rejection', reason))

let mainWindow: BrowserWindow | null = null
let isQuitting = false
let windowSaveTimer: NodeJS.Timeout | null = null
let trayHintShown = false

/**
 * Single instance lock. Right after an update the previous launcher can still be
 * exiting while the new build starts, so an `--updated` start retries for a few
 * seconds instead of quitting and leaving the user with no window at all.
 */
async function acquireSingleInstanceLock(): Promise<boolean> {
  const retries = process.argv.includes('--updated') ? 12 : 0
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (app.requestSingleInstanceLock()) return true
    if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

function wireSecondInstance(): void {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
}

function resolveIcon(): string | undefined {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'icon.png')]
    : [path.join(app.getAppPath(), 'build', 'icon.png')]
  return candidates.find((candidate) => fs.existsSync(candidate))
}

function saveWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const settings = settingsStore.get()
  const maximized = mainWindow.isMaximized()
  const bounds = maximized ? settings.window : mainWindow.getBounds()
  settingsStore.set({
    ...settings,
    window: {
      width: bounds.width,
      height: bounds.height,
      x: maximized ? settings.window.x : bounds.x,
      y: maximized ? settings.window.y : bounds.y,
      maximized
    }
  })
}

function scheduleWindowSave(): void {
  if (windowSaveTimer) clearTimeout(windowSaveTimer)
  windowSaveTimer = setTimeout(saveWindowState, 400)
}

function createWindow(): void {
  const settings = settingsStore.get()
  const { width, height, x, y, maximized } = settings.window

  mainWindow = new BrowserWindow({
    width: width || 1440,
    height: height || 900,
    x,
    y,
    minWidth: 980,
    minHeight: 640,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0b0b0b',
    title: 'Unknow Launcher',
    icon: resolveIcon(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webviewTag: false
    }
  })

  if (maximized) mainWindow.maximize()

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('maximize', () => send('window:maximize-changed', true))
  mainWindow.on('unmaximize', () => send('window:maximize-changed', false))
  mainWindow.on('resize', scheduleWindowSave)
  mainWindow.on('move', scheduleWindowSave)

  mainWindow.on('close', (event) => {
    saveWindowState()
    if (!isQuitting && settingsStore.get().closeToTray) {
      event.preventDefault()
      mainWindow?.hide()
      if (!trayHintShown) {
        trayHintShown = true
        if (Notification.isSupported()) {
          new Notification({
            title: 'Unknow Launcher is still running',
            body: 'The launcher keeps running in the tray so your downloads can finish.'
          }).show()
        }
      }
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) mainLog.warn(`[renderer] ${message} (${sourceId}:${line})`)
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    mainLog.error(`Renderer process gone: ${details.reason}`)
  })
  // A frozen window is now a line in the log instead of a mystery dialog, and
  // the background drops its animation until the window answers again.
  mainWindow.on('unresponsive', () => {
    mainLog.warn('The window stopped responding')
    send('perf:responsive', false)
  })
  mainWindow.on('responsive', () => {
    mainLog.info('The window is responding again')
    send('perf:responsive', true)
  })
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    mainLog.error(`Renderer failed to load ${url}: ${description} (${code})`)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file://')) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  registerIpc(mainWindow)
  watchWindowResponsiveness(mainWindow)

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  const tray = (): void => {
    if (!mainWindow) return
    createTray(mainWindow, () => {
      isQuitting = true
      app.quit()
    })
  }
  tray()
}

function registerMediaProtocol(): void {
  protocol.handle('unknow', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host === 'img') {
        // Remote provider images, fetched, sized and cached by the main process.
        const key = url.pathname.replace(/^\//, '')
        if (!/^[0-9a-f]{24}$/.test(key)) return new Response('Not found', { status: 404 })
        const width = Number(url.searchParams.get('w') ?? 0) || 0
        const file = await loadImage(key, width)
        if (!file) return new Response('Not found', { status: 404 })
        const image = await net.fetch(pathToFileURL(file).toString())
        return new Response(await image.arrayBuffer(), {
          status: 200,
          headers: {
            'Content-Type': image.headers.get('content-type') ?? 'image/png',
            'Access-Control-Allow-Origin': '*',
            // The key is a hash of the URL, so one URL is one picture: the
            // renderer may keep it instead of asking again for every row. A
            // failed download answers 404 and is never cached.
            'Cache-Control': 'private, max-age=3600'
          }
        })
      }
      if (url.host !== 'media') return new Response('Not found', { status: 404 })
      const decoded = decodeURIComponent(url.pathname.replace(/^\//, ''))
      const resolved = path.resolve(decoded)
      const allowed =
        approvedMedia.has(resolved) ||
        [DATA_DIR, instancesDir(), cacheDir(), RUNTIMES_DIR].some((root) => {
          const normalized = path.resolve(root).toLowerCase()
          const target = resolved.toLowerCase()
          return target === normalized || target.startsWith(`${normalized}${path.sep}`)
        })
      if (!allowed) return new Response('Forbidden', { status: 403 })
      const response = await net.fetch(pathToFileURL(resolved).toString())
      // CORS keeps the renderer canvas untainted, so paused GIFs can show their
      // first frame instead of animating forever.
      return new Response(await response.arrayBuffer(), {
        status: response.status,
        headers: {
          'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache'
        }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

function wireEvents(): void {
  startPerfMonitor()
  // Tokens written in plain text by older builds move to the encrypted store
  // before any of them is used.
  migrateAccountSecrets()
  // Waking the PC is the moment a token is most likely to be stale.
  powerMonitor.on('resume', () => void refreshAllMicrosoftAccounts())
  powerMonitor.on('unlock-screen', () => void refreshAllMicrosoftAccounts())
  setDownloadSink(() => broadcastDownloads())
  // The import dialog and the task card receive the same phases, so a dialog
  // sent to the background keeps reporting in Tasks.
  setImportProgressSink((progress) => send('instances:import-progress', progress))
  setSessionExpiredSink((account) =>
    send('accounts:session-expired', { id: account.id, username: account.username })
  )
  setUpdaterSink((state) => send('updater:state', state))
  // The updater asks which instances are open so it never restarts under a
  // running game without asking, and never stops one.
  setRunningGamesProbe(() =>
    listInstances()
      .filter((instance) => instance.status === 'running')
      .map((instance) => instance.name)
  )
  // Before the installer replaces the app files: stop transfers, drop the
  // file watchers and shortcuts so nothing keeps the .exe or asar open.
  setBeforeQuitHook(async () => {
    mainLog.info('Preparing the install folder before updating')
    // Games are detached processes: the setup only closes the launcher image
    // (never its process tree), so these stay open and are adopted at startup.
    const running = listInstances().filter((instance) => instance.status === 'running')
    if (running.length) {
      mainLog.info(
        `Keeping ${running.length} running game(s) alive across the update: ${running
          .map((instance) => instance.name)
          .join(', ')}`
      )
    }
    try {
      downloads.clear()
    } catch (error) {
      mainLog.warn('Could not cancel the active downloads before updating', error)
    }
    // Closes every fs watcher: an open handle keeps the instance folder locked
    // and the installer could not replace the app files.
    stopAllContentWatches()
    for (const instance of listInstances()) {
      try {
        closeAgentSession(instance.id)
      } catch (error) {
        mainLog.warn(`Could not release ${instance.name} before updating`, error)
      }
    }
    destroyTray()
    // Give the aborted streams a moment to close their handles.
    await new Promise((resolve) => setTimeout(resolve, 400))
  })

  setInstanceEvents({
    content: (event) => send('instances:content-changed', event),
    diff: (event) => send('instances:content-diff', event),
    play: (event) => {
      send('instances:play-event', event)
      if (event.status === 'running') {
        const instance = getInstance(event.instanceId)
        const settings = settingsStore.get()
        if (settings.discordRpc && instance) {
          discordRpc.setGame({
            name: instance.name,
            mcVersion: instance.mcVersion,
            loader: instance.loader,
            startedAt: Date.now()
          })
        }
        if (settings.afterLaunch === 'minimize') mainWindow?.minimize()
        if (settings.afterLaunch === 'close') {
          if (settings.closeToTray) mainWindow?.hide()
          else mainWindow?.close()
        }
      }
      if (event.status === 'exited' || event.status === 'crashed') {
        // Back to browsing; the section the window shows is already known.
        discordRpc.setGame(null)
      } else if (event.status !== 'running') {
        // Preparing and launching: one line, no timer yet.
        discordRpc.setLaunching(getInstance(event.instanceId)?.name ?? null)
      }
    },
    log: (event) => send('instances:log', event),
    progress: (info) => {
      send('content:progress', info)
      // A running install is the one state worth showing outside the window.
      if (info.done) discordRpc.clearProgress()
      else if (info.stage === 'content' && info.total > 0) {
        discordRpc.setProgress('Installing mods', info.current, info.total)
      }
      // One task per instance and pipeline, so the global bar shows launches,
      // Java runtimes, loader installs and content downloads together.
      if (info.instanceId) {
        const instance = getInstance(info.instanceId)
        tasks.trackProgress(
          {
            key: `instance:${info.instanceId}`,
            title: instance ? `Preparing ${instance.name}` : 'Preparing instance',
            kind: info.stage === 'java' ? 'java' : info.stage === 'content' ? 'mods' : 'launch',
            instanceId: info.instanceId
          },
          info
        )
      } else {
        tasks.trackProgress({ key: 'content:global', title: 'Installing content', kind: 'modpack' }, info)
      }
    }
  })
}

async function bootstrap(): Promise<void> {
  ensureBaseDirs()
  // A gist never expires on its own: delete the ones whose code did.
  void purgeExpiredGists().catch((error) =>
    mainLog.warn('Could not delete the expired short codes', error)
  )
  // A batch guard left by an older build, a lock whose process is gone or an
  // expired state are the only things that could still spawn a console.
  try {
    const removed = cleanStaleWatchdogFiles(app.getPath('userData'))
    if (removed.length) mainLog.info(`Removed stale update guard files: ${removed.join(', ')}`)
  } catch (error) {
    mainLog.warn('Could not clean the update guard files', error)
  }
  const settings = settingsStore.get()
  // The background image lives outside the data folders, so its path has to be
  // approved again on every start; otherwise the media protocol answers 403
  // and the picture silently disappears after a restart.
  approveMediaPath(settings.backgroundImage)
  setInstancesDir(settings.instancesDir)
  setCacheDir(settings.cacheDir)
  setDebugLogging(settings.debugLogging)
  ensureBaseDirs()
  registerMediaProtocol()

  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
  // A saved proxy is applied before the first request leaves the launcher.
  applyProxy(settings.proxy)

  app.setAppUserModelId('com.unknow.launcher')
  try {
    app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, path: process.execPath })
  } catch {
    // not supported on this system
  }

  wireEvents()
  // A crash or a forced close leaves "preparing"/"launching" behind with no
  // process; drop those before adopting games that really survived.
  clearOrphanLaunchStates()
  // An import interrupted by a crash or a closed window never finished, so its
  // staging folder and manifest are dropped before any watcher or folder
  // migration sees them.
  discardStagedImports()
  // Tasks left "running" by a crash or a closed window cannot report again.
  tasks.clearOrphans()
  // A stalled install is marked as an error instead of spinning forever.
  tasks.startWatchdog()
  // A game launched before an update restart is still alive: adopt it and
  // clear any Running badge whose process is gone.
  reconcileRunningGames()
  // The content list follows the disk from now on: one watcher service for
  // every instance, starting with the one the window is showing.
  wireContentWatch()
  // Screenshots keep their own event so the tab can follow the folder too.
  setScreenshotWatchSink((event) => send('instances:screenshots-changed', event))
  startAllContentWatchers()
  // Folders from older builds still use the raw id; rename them once, after
  // adoption, so a live game's folder is never moved.
  migrateInstanceFolders()
  // Groups saved as plain names by older builds become real, editable groups.
  migrateGroups()
  // Offline accounts are removed on update; games, mods and settings stay.
  purgeOfflineAccounts()
  // A capes mod from an older build must not survive the update. Windows can
  // hold the jar while a game started by 0.9.14 is alive, so a retry keeps
  // trying in the background until the file is really gone.
  if (!removeRetiredCapesMod()) {
    const retry = setInterval(() => {
      if (removeRetiredCapesMod()) clearInterval(retry)
    }, 20_000)
    retry.unref?.()
  }
  startRunningMonitor()
  initUpdater()
  createWindow()
  // If the build is older than the version the last attempt targeted, the
  // installer never replaced the files: publish the reason for the Update card.
  verifyPendingUpdate()

  mainLog.info(`Unknow Launcher ${app.getVersion()} starting on ${process.platform}`)

  setTimeout(async () => {
    try {
      const current = accountsStore.get()
      if (!current.activeId && current.accounts.length) {
        accountsStore.set({ accounts: current.accounts, activeId: current.accounts[0].id })
      }
      const found = await detectJava()
      mainLog.info(`Startup Java detection: ${found.length} runtimes`)
      startSessionMaintenance()
      // Silent refresh on startup keeps accounts signed in across days.
      await refreshAllMicrosoftAccounts()
    } catch (error) {
      mainLog.warn('Startup tasks failed', error)
    }
  }, 2500)

  if (settings.discordRpc) {
    // Asynchronous on purpose: a closed Discord must never delay the window.
    discordRpc.start('Home')
  }
}

if (!watchdogMode) app.whenReady().then(async () => {
  if (!(await acquireSingleInstanceLock())) {
    mainLog.info('Another Unknow Launcher is already running; leaving it in charge')
    app.quit()
    return
  }
  wireSecondInstance()
  try {
    // Which renderer the machine actually got: the first thing to check when
    // the interface feels heavy.
    const features = app.getGPUFeatureStatus() as unknown as Record<string, string>
    mainLog.info(
      `GPU: compositing=${features.compositing ?? 'n/a'} webgl=${features.webgl ?? 'n/a'} rasterization=${features.rasterization ?? 'n/a'} canvas=${features.canvas ?? 'n/a'} video=${features.video_decode ?? 'n/a'}`
    )
  } catch (error) {
    mainLog.warn('Could not read the GPU feature status', error)
  }
  try {
    await bootstrap()
  } catch (error) {
    mainLog.error('Failed to start', error)
  }

  // Tokens can go stale while the machine sleeps; renew as soon as it wakes up.
  powerMonitor.on('resume', () => void refreshAllMicrosoftAccounts())

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else mainWindow?.show()
  })
})

app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return
  isQuitting = true
  app.quit()
})

app.on('before-quit', () => {
  isQuitting = true
  // Release every folder handle so Windows never blocks a delete or an update.
  stopAllContentWatches()
  saveWindowState()
  flushAll()
  destroyTray()
  disposeImageDecoder()
  discordRpc.shutdown()
  // Minecraft runs detached on purpose: quitting or updating the launcher must
  // never terminate a game that is still open.
})

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', error)
})
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', reason)
})

export { instancesDir }
