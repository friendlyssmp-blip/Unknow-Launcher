import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi } from '../shared/api'
import type { AppSettings, ContentType, InstanceCreateInput, InstancePatch, Loader, SearchQuery } from '../shared/types'

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_: Electron.IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: AppApi = {
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizeChange: (cb) => on('window:maximize-changed', cb),
    // `false` means the window stopped answering: drop heavy animation.
    onResponsive: (cb) => on('perf:responsive', cb)
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    perf: () => ipcRenderer.invoke('app:perf'),
    openPath: (kind, target) => ipcRenderer.invoke('app:open-path', kind, target),
    openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
    pickFile: (filters) => ipcRenderer.invoke('app:pick-file', filters),
    pickDirectory: () => ipcRenderer.invoke('app:pick-directory'),
    pickImage: () => ipcRenderer.invoke('app:pick-image'),
    showItemInFolder: (path) => ipcRenderer.invoke('app:show-item', path),
    relaunch: () => ipcRenderer.invoke('app:relaunch'),
    clearCache: () => ipcRenderer.invoke('app:clear-cache')
  },
  diagnostics: {
    report: () => ipcRenderer.invoke('diagnostics:report'),
    testConnection: () => ipcRenderer.invoke('diagnostics:test-connection')
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
    export: () => ipcRenderer.invoke('settings:export'),
    import: () => ipcRenderer.invoke('settings:import')
  },
  storage: {
    scan: () => ipcRenderer.invoke('storage:scan'),
    cached: () => ipcRenderer.invoke('storage:cached'),
    cancel: () => ipcRenderer.invoke('storage:cancel'),
    clean: (ids) => ipcRenderer.invoke('storage:clean', ids),
    onProgress: (cb) => on('storage:progress', cb)
  },
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    active: () => ipcRenderer.invoke('accounts:active'),
    signInMicrosoft: () => ipcRenderer.invoke('accounts:signin-microsoft'),
    hasMicrosoftConfig: () => ipcRenderer.invoke('accounts:has-microsoft-config'),
    cancelSignIn: () => ipcRenderer.invoke('accounts:cancel-signin'),
    offlineRemoved: () => ipcRenderer.invoke('accounts:offline-removed'),
    setActive: (id) => ipcRenderer.invoke('accounts:set-active', id),
    remove: (id) => ipcRenderer.invoke('accounts:remove', id),
    ensureSession: () => ipcRenderer.invoke('accounts:ensure-session'),
    refreshAll: () => ipcRenderer.invoke('accounts:refresh-all'),
    refreshAccount: (id) => ipcRenderer.invoke('accounts:refresh-account', id),
    onDeviceCode: (cb) => on('accounts:device-code', cb),
    onSessionExpired: (cb) => on('accounts:session-expired', cb)
  },
  versions: {
    list: (type) => ipcRenderer.invoke('versions:list', type),
    loaders: (loader: Loader, mcVersion: string) => ipcRenderer.invoke('versions:loaders', loader, mcVersion),
    matrix: (mcVersion: string) => ipcRenderer.invoke('versions:loader-matrix', mcVersion)
  },
  java: {
    detect: () => ipcRenderer.invoke('java:detect'),
    listRuntimes: () => ipcRenderer.invoke('java:list-runtimes'),
    download: (major) => ipcRenderer.invoke('java:download', major),
    onProgress: (cb) => on('java:progress', cb)
  },
  instances: {
    list: () => ipcRenderer.invoke('instances:list'),
    get: (id) => ipcRenderer.invoke('instances:get', id),
    create: (input: InstanceCreateInput) => ipcRenderer.invoke('instances:create', input),
    cancelCreate: () => ipcRenderer.invoke('instances:cancel-create'),
    update: (id, patch: InstancePatch) => ipcRenderer.invoke('instances:update', id, patch),
    setLogo: (id, dataUrl) => ipcRenderer.invoke('instances:set-logo', id, dataUrl),
    deleteInfo: (id) => ipcRenderer.invoke('instances:delete-info', id),
    remove: (id, options) => ipcRenderer.invoke('instances:remove', id, options),
    purge: (path) => ipcRenderer.invoke('instances:purge', path),
    duplicate: (id) => ipcRenderer.invoke('instances:duplicate', id),
    play: (id) => ipcRenderer.invoke('instances:play', id),
    kill: (id) => ipcRenderer.invoke('instances:kill', id),
    restart: (id) => ipcRenderer.invoke('instances:restart', id),
    pendingRestart: (id) => ipcRenderer.invoke('instances:pending-restart', id),
    repair: (id) => ipcRenderer.invoke('instances:repair', id),
    openFolder: (id) => ipcRenderer.invoke('instances:open-folder', id),
    exportModpack: (id, format) => ipcRenderer.invoke('instances:export', id, format),
    exportPlan: (id) => ipcRenderer.invoke('instances:export-plan', id),
    exportCode: (id, options) => ipcRenderer.invoke('instances:export-code', id, options),
    exportFile: (id, format, options) => ipcRenderer.invoke('instances:export-file', id, format, options),
    exportPath: (format, name, version) =>
      ipcRenderer.invoke('instances:export-path', format, name, version),
    previewImport: (sourcePath) => ipcRenderer.invoke('instances:preview-import', sourcePath),
    importBundle: (sourcePath) => ipcRenderer.invoke('instances:import-bundle', sourcePath),
    onImportProgress: (cb) => on('instances:import-progress', cb),
    cancelImport: () => ipcRenderer.invoke('instances:cancel-import'),
    previewCode: (code) => ipcRenderer.invoke('instances:preview-code', code),
    importCode: (code) => ipcRenderer.invoke('instances:import-code', code),
    importFromFile: () => ipcRenderer.invoke('instances:import-file'),
    importPath: (path) => ipcRenderer.invoke('instances:import-path', path),
    backup: (id) => ipcRenderer.invoke('instances:backup', id),
    backups: (id) => ipcRenderer.invoke('instances:backups', id),
    restore: (id, path) => ipcRenderer.invoke('instances:restore', id, path),
    setGroup: (id, group) => ipcRenderer.invoke('instances:set-group', id, group),
    setIcon: (id) => ipcRenderer.invoke('instances:set-icon', id),
    setBanner: (id) => ipcRenderer.invoke('instances:set-banner', id),
    reconcile: () => ipcRenderer.invoke('instances:reconcile'),
    suggestedRam: (id) => ipcRenderer.invoke('instances:suggested-ram', id),
    content: (id, type: ContentType) => ipcRenderer.invoke('instances:content', id, type),
    watchContent: (id: string | null) => ipcRenderer.invoke('instances:watch-content', id),
    rescanContent: (id) => ipcRenderer.invoke('instances:rescan-content', id),
    toggleContent: (id, key, enabled) => ipcRenderer.invoke('instances:toggle-content', id, key, enabled),
    deleteContent: (id, key) => ipcRenderer.invoke('instances:delete-content', id, key),
    deleteContents: (id, keys) => ipcRenderer.invoke('instances:delete-contents', id, keys),
    deleteMods: (id, relPaths) => ipcRenderer.invoke('instances:delete-mods', id, relPaths),
    trash: (id) => ipcRenderer.invoke('instances:trash', id),
    restoreTrash: (id, ids) => ipcRenderer.invoke('instances:restore-trash', id, ids),
    contentDependents: (id, key) => ipcRenderer.invoke('instances:content-dependents', id, key),
    logs: (id) => ipcRenderer.invoke('instances:logs', id),
    clearLogs: (id) => ipcRenderer.invoke('instances:clear-logs', id),
    exportLogs: (id) => ipcRenderer.invoke('instances:export-logs', id),
    screenshots: (id) => ipcRenderer.invoke('instances:screenshots', id),
    deleteScreenshot: (id, path) => ipcRenderer.invoke('instances:delete-screenshot', id, path),
    worlds: (id) => ipcRenderer.invoke('instances:worlds', id),
    deleteWorld: (id, folder, options) => ipcRenderer.invoke('instances:delete-world', id, folder, options),
    backupWorld: (id, folder) => ipcRenderer.invoke('instances:backup-world', id, folder),
    onLog: (cb) => on('instances:log', cb),
    onPlayEvent: (cb) => on('instances:play-event', cb),
    onContentChange: (cb) => on('instances:content-changed', cb),
    onContentDiff: (cb) => on('instances:content-diff', cb),
    onScreenshotsChanged: (cb) => on('instances:screenshots-changed', cb),
    onTrayPlay: (cb) => on('tray:play', cb)
  },
  github: {
    status: () => ipcRenderer.invoke('github:status'),
    signIn: () => ipcRenderer.invoke('github:sign-in'),
    cancel: () => ipcRenderer.invoke('github:cancel'),
    signOut: () => ipcRenderer.invoke('github:sign-out'),
    onDeviceCode: (cb) => on('github:device-code', cb)
  },
  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    log: (id) => ipcRenderer.invoke('tasks:log', id),
    cancel: (id) => ipcRenderer.invoke('tasks:cancel', id),
    retry: (id) => ipcRenderer.invoke('tasks:retry', id),
    clear: () => ipcRenderer.invoke('tasks:clear'),
    onChange: (cb) => on('tasks:changed', cb)
  },
  content: {
    search: (query: SearchQuery) => ipcRenderer.invoke('content:search', query),
    project: (provider, id) => ipcRenderer.invoke('content:project', provider, id),
    banner: (provider, id) => ipcRenderer.invoke('content:banner', provider, id),
    files: (provider, id, mcVersion, loader) => ipcRenderer.invoke('content:files', provider, id, mcVersion, loader),
    install: (instanceId, provider, type, projectId, fileId, options) =>
      ipcRenderer.invoke('content:install', instanceId, provider, type, projectId, fileId, options),
    featured: (type, limit, mcVersion, loader) =>
      ipcRenderer.invoke('content:featured', type, limit, mcVersion, loader),
    categories: (provider, type) => ipcRenderer.invoke('content:categories', provider, type),
    installModpack: (provider, projectId, fileId) =>
      ipcRenderer.invoke('content:install-modpack', provider, projectId, fileId),
    updates: (instanceId, type, force) => ipcRenderer.invoke('content:updates', instanceId, type, force),
    applyUpdates: (instanceId, type, relPaths) =>
      ipcRenderer.invoke('content:apply-updates', instanceId, type, relPaths),
    installDependencies: (instanceId, modIds) =>
      ipcRenderer.invoke('content:install-dependencies', instanceId, modIds),
    setEnabled: (instanceId, type, relPath, enabled) =>
      ipcRenderer.invoke('content:set-enabled', instanceId, type, relPath, enabled),
    dependents: (instanceId, type, relPath) =>
      ipcRenderer.invoke('content:dependents', instanceId, type, relPath),
    reveal: (instanceId, type, relPath) =>
      ipcRenderer.invoke('content:reveal', instanceId, type, relPath),
    onUpdatesProgress: (cb) => on('content:updates-progress', cb),
    onApplyProgress: (cb) => on('content:apply-progress', cb),
    clearCaches: () => ipcRenderer.invoke('content:clear-caches'),
    reviewDuplicates: (id) => ipcRenderer.invoke('content:review-duplicates', id),
    removeDuplicates: (id, relPaths) => ipcRenderer.invoke('content:remove-duplicates', id, relPaths),
    onProgress: (cb) => on('content:progress', cb)
  },
  downloads: {
    list: () => ipcRenderer.invoke('downloads:list'),
    clear: () => ipcRenderer.invoke('downloads:clear'),
    clearFinished: () => ipcRenderer.invoke('downloads:clear-finished'),
    cancel: (id) => ipcRenderer.invoke('downloads:cancel', id),
    retry: (id) => ipcRenderer.invoke('downloads:retry', id),
    onUpdate: (cb) => on('downloads:update', cb)
  },
  groups: {
    list: () => ipcRenderer.invoke('groups:list'),
    create: (input) => ipcRenderer.invoke('groups:create', input),
    update: (id, patch) => ipcRenderer.invoke('groups:update', id, patch),
    remove: (id) => ipcRenderer.invoke('groups:remove', id),
    assign: (instanceIds, groupId, assign) => ipcRenderer.invoke('groups:assign', instanceIds, groupId, assign),
    reorder: (ids) => ipcRenderer.invoke('groups:reorder', ids),
    setBanner: (id) => ipcRenderer.invoke('groups:set-banner', id)
  },
  servers: {
    list: (instanceId) => ipcRenderer.invoke('servers:list', instanceId),
    add: (input) => ipcRenderer.invoke('servers:add', input),
    remove: (id) => ipcRenderer.invoke('servers:remove', id),
    ping: (address) => ipcRenderer.invoke('servers:ping', address),
    pingMany: (addresses: string[]) => ipcRenderer.invoke('servers:ping-many', addresses),
    featured: () => ipcRenderer.invoke('servers:featured')
  },
  skins: {
    profile: () => ipcRenderer.invoke('skins:profile'),
    upload: (dataUrl, model) => ipcRenderer.invoke('skins:upload', dataUrl, model),
    setCape: (capeId) => ipcRenderer.invoke('skins:set-cape', capeId),
    library: () => ipcRenderer.invoke('skins:library'),
    save: (entry) => ipcRenderer.invoke('skins:save', entry),
    remove: (id) => ipcRenderer.invoke('skins:remove', id),
    rename: (id, name) => ipcRenderer.invoke('skins:rename', id, name),
    equip: (id) => ipcRenderer.invoke('skins:equip', id),
    setModel: (id, model) => ipcRenderer.invoke('skins:set-model', id, model),
    texture: (id) => ipcRenderer.invoke('skins:texture', id),
    faces: () => ipcRenderer.invoke('skins:faces'),
    normalize: (dataUrl) => ipcRenderer.invoke('skins:normalize', dataUrl),
    download: (input) => ipcRenderer.invoke('skins:download', input),
    openFile: (id) => ipcRenderer.invoke('skins:open-file', id)
  },
  theme: {
    palette: (file) => ipcRenderer.invoke('theme:palette', file),
    exportThemes: (themes) => ipcRenderer.invoke('theme:export', themes),
    importThemes: () => ipcRenderer.invoke('theme:import')
  },
  updater: {
    state: () => ipcRenderer.invoke('updater:state'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    changelog: () => ipcRenderer.invoke('updater:changelog'),
    history: () => ipcRenderer.invoke('updater:history'),
    onState: (cb) => on('updater:state', cb)
  },
  news: {
    list: () => ipcRenderer.invoke('news:list')
  },
  rpc: {
    setSection: (section) => ipcRenderer.invoke('rpc:set-section', section)
  },
  shell: {
    showNotification: (title, body) => ipcRenderer.invoke('shell:notify', title, body)
  }
}

contextBridge.exposeInMainWorld('api', api)
