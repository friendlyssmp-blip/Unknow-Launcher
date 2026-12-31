import { app, BrowserWindow, dialog, ipcMain, Notification, session, shell } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DATA_DIR, LOGS_DIR, RUNTIMES_DIR, cacheDir, instanceDir, instancesDir, setCacheDir, setInstancesDir } from './paths'
import { collectDiagnostics, runConnectionChecks } from './diagnostics'
import {
  removeContentDuplicates,
  reviewContentDuplicates,
  setInstanceLogo
} from './instances'
import {
  accountsStore,
  contentStore,
  settingsStore,
  skinsStore,
  serversStore,
  getActiveAccount,
  newsCacheStore
} from './store'
import {
  addOfflineAccount,
  cancelMicrosoftSignIn,
  ensureValidMinecraftSession,
  refreshAllMicrosoftAccounts,
  getSkinProfile,
  hasMicrosoftConfig,
  removeAccount,
  setActiveAccount,
  setActiveCape,
  signInMicrosoft,
  uploadSkin
} from './auth'
import {
  accountFaceData,
  accountSkinLibrary,
  deleteOfflineSkin,
  equipOfflineSkin,
  renameSkin,
  saveOfflineSkin,
  saveSkinFile,
  setSkinModel,
  skinEntryFile,
  skinEntryTexture
} from './skins'
import { detectJava, downloadJava, listRuntimes } from './java'
import { paletteFromImage } from './themePalette'
import { perfSnapshot } from './perf'
import { listVersions } from './minecraft'
import { listLoaderVersions, loaderMatrix } from './loaders'
import {
  backupWorld,
  clearLogs,
  createBackup,
  cancelInstanceCreate,
  createInstance,
  deleteContentEntry,
  deleteContentEntries,
  deleteModFiles,
  deleteInstance,
  instanceDeleteInfo,
  purgeInstancePath,
  deleteScreenshot,
  deleteWorld,
  duplicateInstance,
  exportInstanceCode,
  exportInstanceFile,
  exportLogs,
  exportModpack,
  exportPlan,
  cancelImport,
  importBundleFromCode,
  importBundleFromPath,
  previewImportCode,
  previewImportPath,
  focusInstanceContent,
  getInstance,
  refreshContentWatchSettings,
  rescanInstanceContent,
  importFromPath,
  installContent,
  installModpackFromProvider,
  instanceFolder,
  killInstance,
  listBackups,
  listContent,
  listInstances,
  listScreenshots,
  listTrash,
  listWorlds,
  pendingRestartCount,
  playInstance,
  reconcileRunningGames,
  restartInstance,
  readLogs,
  repairInstance,
  restoreBackup,
  restoreTrash,
  saveInstanceBanner,
  saveInstanceIcon,
  setInstanceGroup,
  suggestedRam,
  toggleContent,
  updateInstance
} from './instances'
import {
  featuredContent,
  getContentFiles,
  getProject,
  listCategories,
  projectBanner,
  searchContent
} from './providers'
import { addServer, featuredServers, listServers, pingServer, pingServers, removeServer } from './servers'
import { safeRel } from './modtools/fsio'
import { cancelGithubSignIn, githubStatus, setGithubDeviceSink, signInGithub, signOutGithub } from './github'

/** Opens one instance file in Explorer, never a path outside the instance. */
function revealModFile(instanceId: string, relPath: string): void {
  try {
    const safe = safeRel(instanceFolder(instanceId), relPath)
    if (fs.existsSync(safe)) shell.showItemInFolder(safe)
  } catch (error) {
    mainLog.warn('Could not reveal a mod file', error)
  }
}
import {
  applyContentUpdates,
  clearContentUpdateCache,
  contentDependents,
  contentUpdatesCheck,
  installMissingDependencies,
  invalidateContentUpdates,
  setContentEnabled
} from './modtools/contentUpdates'
import { clearModToolsCache } from './modtools'
import { clampParallel, downloads } from './net'
import { tasks } from './tasks'
import type { TaskSnapshot } from '../shared/types'
import {
  assignInstances,
  createGroup,
  deleteGroup,
  listGroups,
  reorderGroups,
  saveGroupBanner,
  updateGroup
} from './groups'
import { normalizeSkinDataUrl } from './skinImage'
import {
  applyUpdateInterval,
  checkForUpdates,
  downloadUpdate,
  getChangelogForCurrentVersion,
  getUpdateState,
  installUpdate
} from './updater'
import { discordRpc } from './rpc'
import { mainLog, setDebugLogging } from './logger'
import { DEFAULT_SETTINGS } from '../shared/defaults'
import { buildSettingsFile, readSettingsFile } from '../shared/settingsSchema'
import { cancelStorageScan, cleanStorage, lastStorageScan, scanStorage, setStorageEvents } from './storage'
import type {
  AppSettings,
  ContentType,
  ExportCodeOptions,
  ExportFileOptions,
  InstanceCreateInput,
  InstancePatch,
  Loader,
  SavedTheme,
  SearchQuery,
  SkinLibraryEntry
} from '../shared/types'

let win: BrowserWindow | null = null

/**
 * Files the user explicitly picked; the media protocol only serves these from
 * outside the data folders. The list is persisted: a background image picked
 * yesterday has to load again after a restart, and the renderer only ever
 * stores its path.
 */
export const approvedMedia = new Set<string>()
const APPROVALS_FILE = path.join(DATA_DIR, 'media-approvals.json')

function loadMediaApprovals(): void {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(APPROVALS_FILE, 'utf8'))
    if (!Array.isArray(parsed)) return
    for (const entry of parsed) if (typeof entry === 'string') approvedMedia.add(entry)
  } catch {
    // First run, or a file an older build never wrote.
  }
}
loadMediaApprovals()

/** Allows one absolute path to be served by `unknow://media`, now and later. */
export function approveMediaPath(file?: string | null): void {
  if (!file || !path.isAbsolute(file)) return
  const resolved = path.resolve(file)
  if (approvedMedia.has(resolved)) return
  approvedMedia.add(resolved)
  try {
    // Only the newest 200 paths are kept: this is a convenience list, not a
    // security log, and it must never grow without a bound.
    fs.writeFileSync(APPROVALS_FILE, JSON.stringify([...approvedMedia].slice(-200)))
  } catch {
    // A read-only profile folder still works for this session.
  }
}

function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function requireInstance(id: string): NonNullable<ReturnType<typeof getInstance>> {
  const instance = getInstance(id)
  if (!instance) throw new Error('Instance not found')
  return instance
}

export function getMainWindow(): BrowserWindow | null {
  return win
}

/**
 * Applies everything that must happen outside the settings file when a value
 * changes: login item, folders, update timer, watchers, proxy and downloads.
 * Shared by settings:update and settings:import so both behave the same.
 */
function applySettingsSideEffects(settings: AppSettings): void {
  try {
    app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, path: process.execPath })
  } catch {
    // login items may be unavailable in portable mode
  }
  setInstancesDir(settings.instancesDir)
  setCacheDir(settings.cacheDir)
  applyUpdateInterval()
  try {
    refreshContentWatchSettings()
  } catch (error) {
    console.warn('Could not apply the content watcher settings', error)
  }
  applyProxy(settings.proxy)
  setDebugLogging(settings.debugLogging)
  // Turning the presence off clears it at once; turning it on reconnects.
  discordRpc.refresh()
  downloads.pump()
}

/** An empty value means a direct connection; anything else is passed to Chromium. */
export function applyProxy(proxy: string): void {
  const rules = proxy.trim()
  try {
    const applied = rules
      ? session.defaultSession.setProxy({ proxyRules: rules, proxyBypassRules: '<local>' })
      : session.defaultSession.setProxy({ mode: 'direct' })
    void applied.catch((error) => mainLog.warn('The proxy could not be applied', error))
  } catch (error) {
    mainLog.warn('The proxy could not be applied', error)
  }
}

function openDataPath(kind: string, target?: string): Promise<string> {
  const map: Record<string, string> = {
    data: DATA_DIR,
    instances: instancesDir(),
    runtimes: RUNTIMES_DIR,
    logs: LOGS_DIR,
    cache: cacheDir(),
    instance: target ? instanceFolder(target) : instancesDir(),
    folder: target ?? DATA_DIR
  }
  const resolved = map[kind] ?? DATA_DIR
  return shell.openPath(resolved)
}

async function fetchNews(): Promise<{ title: string; link: string; date: string; summary: string }[]> {
  const cached = newsCacheStore.get()
  if (cached.fetchedAt && Date.now() - cached.fetchedAt < 60 * 60 * 1000 && cached.items.length) return cached.items
  try {
    const response = await fetch('https://launchercontent.mojang.com/v2/news.json', {
      headers: { 'User-Agent': 'UnknowLauncher/0.1.0' }
    })
    if (!response.ok) throw new Error(`News request failed (${response.status})`)
    const data = (await response.json()) as {
      entries?: { title?: string; readMoreLink?: string; date?: string; text?: string }[]
    }
    const items = (data.entries ?? []).slice(0, 12).map((entry) => ({
      title: entry.title ?? 'Minecraft news',
      link: entry.readMoreLink ?? 'https://www.minecraft.net',
      date: entry.date ?? '',
      summary: (entry.text ?? '').replace(/\s+/g, ' ').slice(0, 240)
    }))
    newsCacheStore.set({ fetchedAt: Date.now(), items })
    return items
  } catch (error) {
    mainLog.warn('Could not load news', error)
    return cached.items
  }
}

export function registerIpc(mainWindow: BrowserWindow): void {
  win = mainWindow

  ipcMain.on('window:minimize', () => win?.minimize())
  ipcMain.on('window:toggle-maximize', () => {
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    send('window:maximize-changed', win.isMaximized())
  })
  ipcMain.on('window:close', () => win?.close())
  ipcMain.handle('window:is-maximized', () => win?.isMaximized() ?? false)

  ipcMain.handle('app:perf', () => perfSnapshot())
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: `${process.platform} ${os.release()}`,
    paths: {
      data: DATA_DIR,
      instances: instancesDir(),
      runtimes: RUNTIMES_DIR,
      logs: LOGS_DIR,
      cache: cacheDir()
    },
    system: {
      totalMemMb: Math.round(os.totalmem() / 1024 / 1024),
      cpu: os.cpus()[0]?.model ?? 'Unknown CPU',
      arch: process.arch
    }
  }))

  ipcMain.handle('app:open-path', (_event, kind: string, target?: string) => openDataPath(kind, target))
  ipcMain.handle('app:open-external', async (_event, url: string) => {
    if (!/^https?:\/\//i.test(url)) return
    await shell.openExternal(url)
  })
  ipcMain.handle('app:show-item', (_event, filePath: string) => shell.showItemInFolder(filePath))
  ipcMain.handle('app:pick-file', async (_event, filters?: { name: string; extensions: string[] }[]) => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters })
    if (result.canceled || !result.filePaths[0]) return null
    // Every picker approves its file, not only app:pick-image: the background
    // image goes through this one, and without the approval the media protocol
    // answered 403 and the picture never appeared.
    approveMediaPath(result.filePaths[0])
    return result.filePaths[0]
  })
  ipcMain.handle('app:pick-directory', async () => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })
  ipcMain.handle('app:pick-image', async () => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    // Allow the picked file to be previewed before it is copied into the instance.
    approveMediaPath(result.filePaths[0])
    return result.filePaths[0]
  })
  ipcMain.handle('app:relaunch', () => {
    app.relaunch()
    app.exit(0)
  })
  ipcMain.handle('app:clear-cache', () => {
    fs.rmSync(cacheDir(), { recursive: true, force: true })
    fs.mkdirSync(cacheDir(), { recursive: true })
  })

  // Merge defaults so settings saved by older builds still expose new fields.
  ipcMain.handle('settings:get', () => ({
    ...DEFAULT_SETTINGS,
    ...settingsStore.get(),
    parallelDownloads: clampParallel(settingsStore.get().parallelDownloads ?? DEFAULT_SETTINGS.parallelDownloads)
  }))
  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => {
    const merged = { ...settingsStore.get(), ...patch }
    if (patch.parallelDownloads !== undefined) merged.parallelDownloads = clampParallel(patch.parallelDownloads)
    settingsStore.set(merged)
    applySettingsSideEffects(merged)
    return merged
  })

  ipcMain.handle('settings:export', async () => {
    if (!win) throw new Error('Window unavailable')
    const result = await dialog.showSaveDialog(win, {
      title: 'Export settings',
      defaultPath: path.join(app.getPath('documents'), 'unknow-launcher-settings.json'),
      filters: [{ name: 'Settings backup', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return null
    fs.writeFileSync(result.filePath, JSON.stringify(buildSettingsFile(settingsStore.get()), null, 2), 'utf-8')
    mainLog.info('Settings exported')
    return result.filePath
  })

  ipcMain.handle('settings:import', async () => {
    if (!win) throw new Error('Window unavailable')
    const result = await dialog.showOpenDialog(win, {
      title: 'Import settings',
      properties: ['openFile'],
      filters: [{ name: 'Settings backup', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const file = result.filePaths[0]
    let parsed: ReturnType<typeof readSettingsFile>
    try {
      parsed = readSettingsFile(fs.readFileSync(file, 'utf-8'))
    } catch (error) {
      mainLog.warn('A settings backup could not be read', error)
      throw error
    }
    settingsStore.set(parsed.settings)
    settingsStore.flush()
    applySettingsSideEffects(parsed.settings)
    mainLog.info('Settings imported')
    return { settings: parsed.settings, notes: parsed.notes }
  })

  setStorageEvents((progress) => send('storage:progress', progress))
  ipcMain.handle('storage:scan', () => scanStorage())
  ipcMain.handle('storage:cached', () => lastStorageScan())
  ipcMain.handle('storage:cancel', () => cancelStorageScan())
  ipcMain.handle('storage:clean', (_event, ids: string[]) => cleanStorage(Array.isArray(ids) ? ids : []))

  ipcMain.handle('accounts:list', () => accountsStore.get().accounts)
  ipcMain.handle('accounts:active', () => getActiveAccount())
  ipcMain.handle('accounts:signin-microsoft', async () => {
    return signInMicrosoft((info) => {
      send('accounts:device-code', info)
      // Open the login page once, with the code prefilled, like Prism Launcher.
      const url = info.verificationUriComplete ?? info.verificationUri
      void shell.openExternal(url).catch(() => undefined)
    })
  })
  ipcMain.handle('accounts:has-microsoft-config', () => hasMicrosoftConfig())
  ipcMain.handle('accounts:cancel-signin', () => cancelMicrosoftSignIn())
  ipcMain.handle('accounts:add-offline', (_event, username: string) => addOfflineAccount(username))
  ipcMain.handle('accounts:set-active', (_event, id: string) => setActiveAccount(id))
  ipcMain.handle('accounts:remove', (_event, id: string) => removeAccount(id))

  ipcMain.handle('versions:list', (_event, type: 'release' | 'snapshot' | 'all' = 'all') => listVersions(type))
  ipcMain.handle('versions:loader-matrix', (_event, mcVersion: string) => loaderMatrix(mcVersion))
  ipcMain.handle('versions:loaders', (_event, loader: string, mcVersion: string) =>
    listLoaderVersions(loader as never, mcVersion)
  )

  ipcMain.handle('java:detect', () => detectJava())
  ipcMain.handle('java:list-runtimes', () => listRuntimes())
  ipcMain.handle('java:download', async (_event, major: number) =>
    downloadJava(major, (info) => send('java:progress', info))
  )

  ipcMain.handle('instances:list', () => listInstances())
  ipcMain.handle('instances:reconcile', () => reconcileRunningGames())
  ipcMain.handle('instances:get', (_event, id: string) => getInstance(id))
  ipcMain.handle('instances:cancel-create', () => cancelInstanceCreate())
  ipcMain.handle('instances:create', async (_event, input: InstanceCreateInput) => {
    let instance = await createInstance(input)
    if (input.icon && fs.existsSync(input.icon)) {
      try {
        instance = saveInstanceIcon(instance.id, input.icon)
      } catch {
        // keep the instance without an image
      }
    }
    if (input.banner && fs.existsSync(input.banner)) {
      try {
        instance = saveInstanceBanner(instance.id, input.banner)
      } catch {
        // keep the instance without a banner
      }
    }
    return instance
  })
  ipcMain.handle('instances:update', (_event, id: string, patch: InstancePatch) => updateInstance(id, patch))
  ipcMain.handle('instances:set-logo', (_event, id: string, dataUrl: string | null) =>
    setInstanceLogo(id, dataUrl)
  )
  ipcMain.handle('instances:delete-info', (_event, id: string) => instanceDeleteInfo(id))
  ipcMain.handle('instances:remove', (_event, id: string, options?: { deleteBackups?: boolean }) =>
    deleteInstance(id, options)
  )
  ipcMain.handle('instances:purge', (_event, target: string) => purgeInstancePath(target))
  ipcMain.handle('instances:duplicate', (_event, id: string) => duplicateInstance(id))
  ipcMain.handle('instances:play', async (_event, id: string) => {
    await playInstance(id)
  })
  ipcMain.handle('diagnostics:report', () => collectDiagnostics())
  ipcMain.handle('diagnostics:test-connection', () => runConnectionChecks())
  ipcMain.handle('instances:kill', (_event, id: string) => killInstance(id))
  ipcMain.handle('instances:restart', (_event, id: string) => restartInstance(id))
  ipcMain.handle('instances:pending-restart', (_event, id: string) => pendingRestartCount(id))
  ipcMain.handle('instances:repair', (_event, id: string) => repairInstance(id))
  ipcMain.handle('instances:open-folder', (_event, id: string) => shell.openPath(instanceFolder(id)))
  ipcMain.handle('instances:export', (_event, id: string, format: 'mrpack' | 'curseforge') =>
    exportModpack(id, format)
  )
  ipcMain.handle('instances:import-file', async () => {
    if (!win) throw new Error('Window unavailable')
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [
        { name: 'Modpacks', extensions: ['zip', 'mrpack'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (result.canceled) return { instances: [], message: 'Import cancelled' }
    return importFromPath(result.filePaths[0])
  })
  ipcMain.handle('instances:import-path', (_event, sourcePath: string) => importFromPath(sourcePath))
  ipcMain.handle('instances:export-plan', (_event, id: string) => exportPlan(id))
  ipcMain.handle('instances:export-code', (_event, id: string, options?: ExportCodeOptions) =>
    exportInstanceCode(id, options)
  )
  ipcMain.handle(
    'instances:export-file',
    (_event, id: string, format: 'zip' | 'mrpack', options?: ExportFileOptions) =>
      exportInstanceFile(id, format, options)
  )
  // The save dialog only picks a path; the export itself stays in one place.
  ipcMain.handle(
    'instances:export-path',
    async (_event, format: 'zip' | 'mrpack', name: string, version?: string) => {
      if (!win) throw new Error('Window unavailable')
      const ext = format === 'mrpack' ? 'mrpack' : 'zip'
      const clean = (value: string): string =>
        value
          .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60)
      const base = clean(name) || 'instance'
      const tag = version ? `-${clean(version)}` : ''
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const result = await dialog.showSaveDialog(win, {
        title: `Save the .${ext}`,
        defaultPath: path.join(
          app.getPath('downloads'),
          `${base}${tag}-${stamp}.${ext}`
        ),
        filters: [
          { name: ext === 'zip' ? 'Zip archive' : 'Modrinth pack', extensions: [ext] }
        ]
      })
      if (result.canceled || !result.filePath) return null
      return result.filePath
    }
  )
  ipcMain.handle('instances:preview-import', (_event, sourcePath: string) =>
    previewImportPath(sourcePath)
  )
  ipcMain.handle('instances:import-bundle', (_event, sourcePath: string) =>
    importBundleFromPath(sourcePath)
  )
  ipcMain.handle('instances:preview-code', (_event, code: string) => previewImportCode(code))
  ipcMain.handle('instances:import-code', (_event, code: string) => importBundleFromCode(code))
  ipcMain.handle('instances:cancel-import', () => cancelImport())

  ipcMain.handle('github:status', () => githubStatus())
  ipcMain.handle('github:sign-in', () => signInGithub())
  ipcMain.handle('github:cancel', () => cancelGithubSignIn())
  ipcMain.handle('github:sign-out', () => signOutGithub())
  setGithubDeviceSink((info) => send('github:device-code', info))
  ipcMain.handle('instances:backup', (_event, id: string) => createBackup(id))
  ipcMain.handle('instances:backups', (_event, id: string) => listBackups(id))
  ipcMain.handle('instances:restore', (_event, id: string, backupPath: string) => restoreBackup(id, backupPath))
  ipcMain.handle('instances:set-group', (_event, id: string, group: string | null) => setInstanceGroup(id, group))
  ipcMain.handle('instances:set-icon', async (_event, id: string) => {
    if (!win) throw new Error('Window unavailable')
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    if (result.canceled) throw new Error('No image selected')
    return saveInstanceIcon(id, result.filePaths[0])
  })
  ipcMain.handle('instances:set-banner', async (_event, id: string) => {
    if (!win) throw new Error('Window unavailable')
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    if (result.canceled) throw new Error('No image selected')
    return saveInstanceBanner(id, result.filePaths[0])
  })

  ipcMain.handle('groups:list', () => listGroups())
  ipcMain.handle('groups:create', (_event, input: { name: string; color?: string; icon?: string }) =>
    createGroup(input)
  )
  ipcMain.handle(
    'groups:update',
    (_event, id: string, patch: { name?: string; color?: string; icon?: string | null; banner?: string | null }) =>
      updateGroup(id, patch)
  )
  ipcMain.handle('groups:remove', (_event, id: string) => deleteGroup(id))
  ipcMain.handle('groups:assign', (_event, ids: string[], groupId: string | null, assign?: boolean) =>
    assignInstances(ids, groupId, assign ?? true)
  )
  ipcMain.handle('groups:reorder', (_event, ids: string[]) => reorderGroups(ids))
  ipcMain.handle('groups:set-banner', async (_event, id: string) => {
    if (!win) throw new Error('Window unavailable')
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
        { name: 'Animated', extensions: ['gif', 'webp'] }
      ]
    })
    if (result.canceled) throw new Error('No image selected')
    return saveGroupBanner(id, result.filePaths[0])
  })
  ipcMain.handle('instances:suggested-ram', (_event, id: string) => suggestedRam(id))
  ipcMain.handle('instances:content', (_event, id: string, type: ContentType) => listContent(id, type))
  // The open instance gets the extra backup scan; null releases it.
  ipcMain.handle('instances:watch-content', (_event, id: string | null) => focusInstanceContent(id))
  // Refresh is a forced full rescan: it also logs what the watcher missed.
  ipcMain.handle('instances:rescan-content', (_event, id: string) => rescanInstanceContent(id))
  ipcMain.handle('instances:toggle-content', (_event, id: string, key: string, enabled: boolean) => toggleContent(id, key, enabled))
  ipcMain.handle('instances:delete-content', (_event, id: string, key: string) => deleteContentEntry(id, key))
  ipcMain.handle('instances:delete-contents', (_event, id: string, keys: string[]) => deleteContentEntries(id, keys))
  ipcMain.handle('instances:delete-mods', (_event, id: string, relPaths: string[]) => deleteModFiles(id, relPaths))
  ipcMain.handle('instances:trash', (_event, id: string) => listTrash(id))
  ipcMain.handle('instances:restore-trash', (_event, id: string, ids: string[]) => restoreTrash(id, ids))
  ipcMain.handle('instances:logs', (_event, id: string) => readLogs(id))
  ipcMain.handle('instances:clear-logs', (_event, id: string) => clearLogs(id))
  ipcMain.handle('instances:export-logs', (_event, id: string) => exportLogs(id))
  ipcMain.handle('instances:screenshots', (_event, id: string) => listScreenshots(id))
  ipcMain.handle('instances:delete-screenshot', (_event, id: string, screenshotPath: string) =>
    deleteScreenshot(id, screenshotPath)
  )
  ipcMain.handle('instances:worlds', (_event, id: string) => listWorlds(id))
  ipcMain.handle('instances:delete-world', (_event, id: string, folder: string, options?: { keepCopy?: boolean }) =>
    deleteWorld(id, folder, options)
  )
  ipcMain.handle('instances:backup-world', (_event, id: string, folder: string) => backupWorld(id, folder))

  // Installed content: one check for the whole table, one progress event per
  // file while an update downloads, and the same replacement path for mods,
  // resource packs, shaders and data packs.
  ipcMain.handle('content:updates', (_event, id: string, type: ContentType, force?: boolean) =>
    contentUpdatesCheck(id, type, force, (event) => send('content:updates-progress', event))
  )
  ipcMain.handle('content:apply-updates', (_event, id: string, type: ContentType, relPaths: string[]) =>
    applyContentUpdates(id, type, relPaths, (event) => send('content:apply-progress', event))
  )
  ipcMain.handle(
    'content:set-enabled',
    (_event, id: string, type: ContentType, relPath: string, enabled: boolean) =>
      setContentEnabled(id, type, relPath, enabled)
  )
  ipcMain.handle('content:install-dependencies', (_event, id: string, modIds: string[]) =>
    installMissingDependencies(id, modIds)
  )
  ipcMain.handle('content:dependents', (_event, id: string, type: ContentType, relPath: string) =>
    contentDependents(id, type, relPath)
  )
  ipcMain.handle('content:reveal', (_event, id: string, _type: ContentType, relPath: string) =>
    revealModFile(id, relPath)
  )
  ipcMain.handle('content:invalidate', (_event, id: string, type: ContentType) =>
    invalidateContentUpdates(id, type)
  )
  ipcMain.handle('content:review-duplicates', (_event, id: string) =>
    reviewContentDuplicates(id)
  )
  ipcMain.handle('content:remove-duplicates', (_event, id: string, relPaths: string[]) =>
    removeContentDuplicates(id, relPaths)
  )
  ipcMain.handle('content:clear-caches', () => {
    clearContentUpdateCache()
    clearModToolsCache()
  })

  // Tasks: one list for the whole launcher.
  tasks.setSink((list) => {
    send('tasks:changed', list)
    syncTaskbarProgress(list)
  })
  ipcMain.handle('tasks:list', () => tasks.list())
  ipcMain.handle('tasks:log', (_event, id: string) => tasks.log(id))
  ipcMain.handle('tasks:cancel', (_event, id: string) => tasks.cancel(id))
  ipcMain.handle('tasks:retry', (_event, id: string) => tasks.retry(id))
  ipcMain.handle('tasks:clear', () => tasks.clear())

  ipcMain.handle('content:search', (_event, query: SearchQuery) => searchContent(query))
  ipcMain.handle('content:project', (_event, provider: 'curseforge' | 'modrinth', id: string) =>
    getProject(provider, id)
  )
  ipcMain.handle('content:banner', (_event, provider: 'curseforge' | 'modrinth', id: string) =>
    projectBanner(provider, id)
  )
  ipcMain.handle(
    'content:files',
    (_event, provider: 'curseforge' | 'modrinth', id: string, mcVersion?: string, loader?: Loader) =>
      getContentFiles(provider, id, mcVersion, loader)
  )
  ipcMain.handle(
    'content:install',
    (
      _event,
      instanceId: string,
      provider: 'curseforge' | 'modrinth',
      type: ContentType,
      projectId: string,
      fileId?: string,
      options?: { replace?: boolean }
    ) => installContent(instanceId, provider, type, projectId, fileId, options)
  )
  ipcMain.handle(
    'content:featured',
    (_event, type: ContentType, limit = 12, mcVersion?: string, loader?: Loader) =>
      featuredContent(type, limit, mcVersion, loader)
  )
  ipcMain.handle('content:categories', (_event, provider: 'curseforge' | 'modrinth', type: ContentType) =>
    listCategories(provider, type)
  )
  ipcMain.handle(
    'content:install-modpack',
    (_event, provider: 'curseforge' | 'modrinth', projectId: string, fileId?: string) =>
      installModpackFromProvider(provider, projectId, fileId)
  )

  ipcMain.handle('downloads:list', () => downloads.list())
  ipcMain.handle('downloads:clear', () => downloads.clear())
  ipcMain.handle('downloads:clear-finished', () => downloads.clearFinished())
  ipcMain.handle('downloads:cancel', (_event, id: string) => downloads.cancel(id))
  ipcMain.handle('downloads:retry', (_event, id: string) => downloads.retry(id))

  ipcMain.handle('servers:list', (_event, instanceId?: string) => listServers(instanceId))
  ipcMain.handle('servers:add', (_event, input: { name: string; address: string; instanceId?: string }) =>
    addServer(input)
  )
  ipcMain.handle('servers:remove', (_event, id: string) => removeServer(id))
  ipcMain.handle('servers:ping', (_event, address: string) => pingServer(address))
  ipcMain.handle('servers:ping-many', (_event, addresses: string[]) => pingServers(addresses))
  ipcMain.handle('servers:featured', () => featuredServers())

  ipcMain.handle('skins:profile', () => getSkinProfile())
  // The renderer never receives an IPC error: a failure is a structured
  // answer with a readable sentence, so "Error invoking remote method" can
  // never reach a toast.
  ipcMain.handle('skins:upload', async (_event, dataUrl: string, model: 'classic' | 'slim') => {
    try {
      return await uploadSkin(dataUrl, model)
    } catch (failure) {
      mainLog.warn('Unexpected skin upload failure', failure)
      return {
        ok: false,
        code: 'unknown',
        message:
          failure instanceof Error && failure.message
            ? failure.message
            : 'Minecraft did not accept this skin. Try again in a moment.'
      }
    }
  })
  ipcMain.handle('skins:set-cape', (_event, capeId: string | null) => setActiveCape(capeId))

  ipcMain.handle('theme:palette', (_event, file: string | null) => paletteFromImage(file))
  ipcMain.handle('theme:export', async (_event, themes: SavedTheme[]) => {
    if (!win) return null
    const result = await dialog.showSaveDialog(win, {
      title: 'Export themes',
      defaultPath: path.join(app.getPath('documents'), 'unknow-launcher-themes.json'),
      filters: [{ name: 'Themes', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return null
    fs.writeFileSync(
      result.filePath,
      JSON.stringify({ format: 'unknow-launcher-themes', version: 1, themes }, null, 2),
      'utf-8'
    )
    return result.filePath
  })
  ipcMain.handle('theme:import', async () => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: 'Import themes',
      properties: ['openFile'],
      filters: [{ name: 'Themes', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf-8')) as {
      themes?: unknown
    }
    if (!Array.isArray(parsed.themes)) {
      throw new Error('That file is not a themes backup: it has no themes list.')
    }
    return parsed.themes
  })
  ipcMain.handle('skins:library', () => accountSkinLibrary(getActiveAccount()))
  ipcMain.handle('skins:save', (_event, entry: { name: string; model: 'classic' | 'slim'; dataUrl: string }) => {
    const account = getActiveAccount()
    if (account?.type === 'offline') return saveOfflineSkin(account.id, entry)
    const item: SkinLibraryEntry = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      name: entry.name,
      model: entry.model,
      dataUrl: entry.dataUrl,
      createdAt: Date.now()
    }
    skinsStore.set([item, ...skinsStore.get()].slice(0, 60))
    return accountSkinLibrary(account)
  })
  ipcMain.handle('skins:remove', (_event, id: string) => {
    const entry = skinsStore.get().find((item) => item.id === id)
    if (entry?.accountId) return deleteOfflineSkin(entry.accountId, id)
    skinsStore.set(skinsStore.get().filter((item) => item.id !== id))
    return accountSkinLibrary(getActiveAccount())
  })
  ipcMain.handle('skins:rename', (_event, id: string, name: string) => renameSkin(id, name))
  ipcMain.handle('skins:equip', (_event, id: string) => {
    const account = getActiveAccount()
    if (!account || account.type !== 'offline') throw new Error('Local skins can only be equipped on offline accounts.')
    return equipOfflineSkin(account.id, id)
  })
  ipcMain.handle('skins:set-model', (_event, id: string, model: 'classic' | 'slim') => {
    setSkinModel(id, model)
    return accountSkinLibrary(getActiveAccount())
  })
  ipcMain.handle('skins:texture', (_event, id: string) => skinEntryTexture(id))
  // Converts legacy 64x32 and HD sheets before the UI uploads anything.
  ipcMain.handle('skins:normalize', (_event, dataUrl: string) => {
    const normalized = normalizeSkinDataUrl(dataUrl)
    return {
      dataUrl: normalized.dataUrl,
      width: normalized.width,
      height: normalized.height,
      note: normalized.note
    }
  })
  ipcMain.handle('skins:faces', async () => {
    const entries = await Promise.all(
      accountsStore.get().accounts.map(async (account) => [account.id, await accountFaceData(account)] as const)
    )
    return Object.fromEntries(entries.filter((entry): entry is [string, string] => Boolean(entry[1])))
  })
  ipcMain.handle('skins:download', async (_event, input: { dataUrl: string; name: string }) => {
    if (!win) throw new Error('Window unavailable')
    const safeName = (input.name || 'skin').replace(/[\\/:*?"<>|]/g, '_').trim() || 'skin'
    const result = await dialog.showSaveDialog(win, {
      title: 'Save skin',
      defaultPath: path.join(app.getPath('pictures'), `${safeName}.png`),
      filters: [{ name: 'PNG image', extensions: ['png'] }]
    })
    if (result.canceled || !result.filePath) return null
    saveSkinFile(input.dataUrl, result.filePath)
    return result.filePath
  })
  ipcMain.handle('skins:open-file', (_event, id: string) => {
    const file = skinEntryFile(id)
    if (file && fs.existsSync(file)) shell.showItemInFolder(file)
  })

  ipcMain.handle('updater:state', () => getUpdateState())
  ipcMain.handle('updater:check', () => checkForUpdates())
  ipcMain.handle('updater:download', () => downloadUpdate())
  ipcMain.handle('updater:install', () => installUpdate())
  ipcMain.handle('updater:changelog', () => getChangelogForCurrentVersion())
  ipcMain.handle('news:list', () => fetchNews())

  // The renderer only names the page it is showing; the main process decides
  // what may reach Discord, so no free-form text can be pushed into a profile.
  ipcMain.handle('rpc:set-section', (_event, section: string) => {
    discordRpc.setSection(String(section).slice(0, 32))
  })

  ipcMain.handle('shell:notify', (_event, title: string, body: string) => {
    if (Notification.isSupported()) new Notification({ title, body }).show()
  })

  // Ensure the renderer can always recover from a stale account token.
  ipcMain.handle('accounts:refresh', async () => {
    const account = getActiveAccount()
    return account ? ensureValidMinecraftSession(account.id) : null
  })
  ipcMain.handle('accounts:ensure-session', async () => {
    const account = getActiveAccount()
    return account ? ensureValidMinecraftSession(account.id) : null
  })
  ipcMain.handle('accounts:refresh-all', () => refreshAllMicrosoftAccounts())
  ipcMain.handle('accounts:refresh-account', (_event, id: string) => ensureValidMinecraftSession(id))
}

/**
 * Downloads report every 200 ms per transfer. Six transfers at once used to
 * mean thirty IPC messages a second, each carrying the whole task list; the
 * window only needs the newest one, so they are coalesced to ~8 per second.
 */
let downloadBroadcast: NodeJS.Timeout | null = null

export function broadcastDownloads(): void {
  if (downloadBroadcast) return
  downloadBroadcast = setTimeout(() => {
    downloadBroadcast = null
    const list = downloads.list()
    send('downloads:update', list)
    // The download manager keeps ownership of its queue; tasks only show it.
    tasks.syncDownloads(list)
  }, 120)
  downloadBroadcast.unref?.()
}

/** Average progress of the running tasks, drawn on the Windows taskbar icon. */
function syncTaskbarProgress(list: TaskSnapshot[]): void {
  if (!win || win.isDestroyed()) return
  const active = list.filter((task) => task.state === 'running')
  try {
    if (!active.length) {
      win.setProgressBar(-1)
      return
    }
    const known = active.filter((task) => task.percent !== undefined)
    if (!known.length) {
      win.setProgressBar(2, { mode: 'indeterminate' })
      return
    }
    const average = known.reduce((total, task) => total + (task.percent ?? 0), 0) / known.length
    win.setProgressBar(Math.min(1, Math.max(0.01, average / 100)), { mode: 'normal' })
  } catch {
    // Taskbar progress is unavailable on some Linux shells.
  }
}

export { send }
