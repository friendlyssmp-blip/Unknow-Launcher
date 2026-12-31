import type { LoaderMatrix } from './loaderMatrix'
import type {
  Account,
  AppInfo,
  AppSettings,
  ContentChangeEvent,
  ContentDiffEvent,
  ContentFile,
  DeviceCodeInfo,
  DownloadTask,
  ExportCodeOptions,
  ExportCodeResult,
  ExportFileFormat,
  ExportFileOptions,
  ExportFileResult,
  ExportPlan,
  FeaturedServer,
  SavedTheme,
  ThemePalette,
  GithubDeviceInfo,
  GithubStatus,
  ImportPreview,
  ImportProgress,
  ImportResult,
  Instance,
  InstanceCreateInput,
  InstanceDeleteInfo,
  InstanceDeleteResult,
  InstanceGroup,
  InstancePatch,
  JavaInfo,
  PerfSnapshot,
  JavaProgress,
  Loader,
  LoaderVersion,
  LogLine,
  PlayEvent,
  ProgressInfo,
  ProjectDetail,
  ScreenshotDiffEvent,
  ScreenshotInfo,
  SearchQuery,
  SearchResults,
  ServerInfo,
  SkinLibraryEntry,
  SkinProfile,
  SkinUploadResult,
  StorageCleanResult,
  StorageProgress,
  StorageScan,
  TaskSnapshot,
  UpdateState,
  VersionSummary,
  WorldInfo,
  InstalledContent,
  ContentDeleteResult,
  ContentTrashEntry,
  ContentDependents,
  ContentType,
  ContentApplyProgress,
  ContentApplyResult,
  ContentDependencyInstallResult,
  ContentUpdateProgress,
  ContentUpdateReport,
  ConnectionCheck,
  DiagnosticsReport
} from './types'

export type Unsubscribe = () => void

export interface AppApi {
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    isMaximized(): Promise<boolean>
    onMaximizeChange(cb: (maximized: boolean) => void): Unsubscribe
    /** `false` when the window stopped answering, `true` when it recovered. */
    onResponsive(cb: (responsive: boolean) => void): Unsubscribe
  }
  app: {
    info(): Promise<AppInfo>
    /** Main-process health for the optional performance overlay. */
    perf(): Promise<PerfSnapshot>
    openPath(kind: 'data' | 'instances' | 'runtimes' | 'logs' | 'cache' | 'instance' | 'folder', target?: string): Promise<void>
    openExternal(url: string): Promise<void>
    pickFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>
    pickDirectory(): Promise<string | null>
    pickImage(): Promise<string | null>
    showItemInFolder(path: string): Promise<void>
    relaunch(): Promise<void>
    clearCache(): Promise<void>
  }
  diagnostics: {
    /** Copyable report: versions, hardware, clock, Java, account and log tail. */
    report(): Promise<DiagnosticsReport>
    /** DNS, TCP, TLS and HTTP against every host Play needs. */
    testConnection(): Promise<ConnectionCheck[]>
  }
  settings: {
    get(): Promise<AppSettings>
    update(patch: Partial<AppSettings>): Promise<AppSettings>
    /** Writes a versioned JSON backup; null when the save dialog is closed. */
    export(): Promise<string | null>
    /** Reads a backup, migrates it and applies it immediately. */
    import(): Promise<{ settings: AppSettings; notes: string[] } | null>
  }
  storage: {
    /** Measures every launcher folder in a worker thread. */
    scan(): Promise<StorageScan>
    /** The last scan, so the page can paint before measuring again. */
    cached(): Promise<StorageScan | null>
    cancel(): Promise<void>
    /** Empties the selected cleanable folders. */
    clean(ids: string[]): Promise<StorageCleanResult>
    onProgress(cb: (progress: StorageProgress) => void): Unsubscribe
  }
  accounts: {
    list(): Promise<Account[]>
    active(): Promise<Account | null>
    signInMicrosoft(): Promise<Account>
    hasMicrosoftConfig(): Promise<boolean>
    cancelSignIn(): Promise<void>
    /** How many saved offline accounts were removed by the last update. */
    offlineRemoved(): Promise<number>
    setActive(id: string): Promise<Account | null>
    remove(id: string): Promise<void>
    /** Renews the active session silently before Play or any Minecraft call. */
    ensureSession(): Promise<Account | null>
    /** Renews every saved Microsoft account, e.g. after the network returns. */
    refreshAll(): Promise<void>
    /** Renews one account's session and returns the fresh profile. */
    refreshAccount(id: string): Promise<Account>
    onDeviceCode(cb: (info: DeviceCodeInfo) => void): Unsubscribe
    /** Fired once when the refresh token is revoked and a new sign-in is needed. */
    onSessionExpired(cb: (info: { id: string; username: string }) => void): Unsubscribe
  }
  versions: {
    list(type?: 'release' | 'snapshot' | 'all'): Promise<VersionSummary[]>
    loaders(loader: Loader, mcVersion: string): Promise<LoaderVersion[]>
    /** Which loaders have builds for this version, from the real metadata. */
    matrix(mcVersion: string): Promise<LoaderMatrix>
  }
  java: {
    detect(): Promise<JavaInfo[]>
    listRuntimes(): Promise<JavaInfo[]>
    download(major: number): Promise<JavaInfo>
    onProgress(cb: (info: JavaProgress) => void): Unsubscribe
  }
  instances: {
    list(): Promise<Instance[]>
    get(id: string): Promise<Instance | null>
    create(input: InstanceCreateInput): Promise<Instance>
    /** Stops a running create and removes what it left behind. */
    cancelCreate(): Promise<void>
    update(id: string, patch: InstancePatch): Promise<Instance>
    /** Saves the square the user picked as the logo; null removes it. */
    setLogo(id: string, dataUrl: string | null): Promise<Instance>
    /** Disk usage, mods, worlds and backups shown in the delete dialog. */
    deleteInfo(id: string): Promise<InstanceDeleteInfo>
    remove(id: string, options?: { deleteBackups?: boolean }): Promise<InstanceDeleteResult>
    /** Retries the removal of an instance folder left behind by a locked file. */
    purge(path: string): Promise<InstanceDeleteResult>
    duplicate(id: string): Promise<Instance>
    play(id: string): Promise<void>
    kill(id: string): Promise<void>
    /** Soft relaunch with the same account and settings (mods load on start). */
    restart(id: string): Promise<void>
    /** Files changed since the current game process started. */
    pendingRestart(id: string): Promise<number>
    repair(id: string): Promise<void>
    openFolder(id: string): Promise<void>
    exportModpack(id: string, format: 'mrpack' | 'curseforge'): Promise<string>
    /** Lists everything the export dialog can tick, with sizes and icons. */
    exportPlan(id: string): Promise<ExportPlan>
    /** Builds a portable code; a short one needs a connected GitHub account. */
    exportCode(id: string, options?: ExportCodeOptions): Promise<ExportCodeResult>
    /** Writes a .zip bundle or an .mrpack into Downloads and reports the counts. */
    exportFile(
      id: string,
      format: ExportFileFormat,
      options?: ExportFileOptions
    ): Promise<ExportFileResult>
    /** Save dialog for the file export; null when the user cancels it. */
    exportPath(
      format: ExportFileFormat,
      name: string,
      version?: string
    ): Promise<string | null>
    /** Reads a .zip, .mrpack or instance folder without creating anything. */
    previewImport(sourcePath: string): Promise<ImportPreview>
    importBundle(sourcePath: string): Promise<ImportResult>
    /** Live phases of the import running in the main process. */
    onImportProgress(cb: (progress: ImportProgress) => void): Unsubscribe
    /** Stops the import and deletes its staging folder. */
    cancelImport(): Promise<boolean>
    /** Reads a long code, or a short one once GitHub is connected. */
    previewCode(code: string): Promise<ImportPreview>
    importCode(code: string): Promise<ImportResult>
    importFromFile(): Promise<ImportResult>
    importPath(path: string): Promise<ImportResult>
    backup(id: string): Promise<string>
    backups(id: string): Promise<{ name: string; path: string; size: number; createdAt: number }[]>
    restore(id: string, backupPath: string): Promise<void>
    setGroup(id: string, group: string | null): Promise<Instance>
    setIcon(id: string): Promise<Instance>
    setBanner(id: string): Promise<Instance>
    /** Syncs Running badges with real processes and adopts games started earlier. */
    reconcile(): Promise<Instance[]>
    suggestedRam(id: string): Promise<{ recommended: number }>
    content(id: string, type: ContentType): Promise<InstalledContent[]>
    /** Focuses the folder watcher on the instance being viewed (null releases it). */
    watchContent(id: string | null): Promise<void>
    /** Forced full rescan behind Refresh; returns how many changes it found. */
    rescanContent(id: string): Promise<number>
    toggleContent(id: string, key: string, enabled: boolean): Promise<void>
    /** Moves one file to .unknow-trash; the row is returned so it can be undone. */
    deleteContent(id: string, key: string): Promise<ContentTrashEntry | null>
    deleteContents(id: string, keys: string[]): Promise<ContentTrashEntry[]>
    /** Deletes files by path and reports each outcome, for the Mods tab. */
    deleteMods(id: string, relPaths: string[]): Promise<ContentDeleteResult>
    trash(id: string): Promise<ContentTrashEntry[]>
    /** Restores trashed files and worlds, returning how many came back. */
    restoreTrash(id: string, ids: string[]): Promise<number>
    /** Mods that declare the selected file as a required dependency. */
    contentDependents(id: string, key: string): Promise<ContentDependents>
    logs(id: string): Promise<LogLine[]>
    clearLogs(id: string): Promise<void>
    exportLogs(id: string): Promise<string>
    screenshots(id: string): Promise<ScreenshotInfo[]>
    deleteScreenshot(id: string, path: string): Promise<void>
    worlds(id: string): Promise<WorldInfo[]>
    deleteWorld(id: string, folder: string, options?: { keepCopy?: boolean }): Promise<ContentTrashEntry | null>
    backupWorld(id: string, folder: string): Promise<string>
    onLog(cb: (event: { instanceId: string; line: LogLine }) => void): Unsubscribe
    onPlayEvent(cb: (event: PlayEvent) => void): Unsubscribe
    onContentChange(cb: (event: ContentChangeEvent) => void): Unsubscribe
    /** One batched diff per content type whenever the folder changes. */
    onContentDiff(cb: (event: ContentDiffEvent) => void): Unsubscribe
    /** New or deleted images in screenshots/, for the Screenshots tab. */
    onScreenshotsChanged(cb: (event: ScreenshotDiffEvent) => void): Unsubscribe
    onTrayPlay(cb: (instanceId: string) => void): Unsubscribe
  }
  github: {
    status(): Promise<GithubStatus>
    /** Runs the Device Flow; the code arrives through `onDeviceCode`. */
    signIn(): Promise<GithubStatus>
    cancel(): Promise<void>
    signOut(): Promise<GithubStatus>
    onDeviceCode(cb: (info: GithubDeviceInfo) => void): Unsubscribe
  }
  tasks: {
    list(): Promise<TaskSnapshot[]>
    log(id: string): Promise<string>
    cancel(id: string): Promise<boolean>
    /** Starts a terminal task again when it registered a replay. */
    retry(id: string): Promise<boolean>
    clear(): Promise<void>
    onChange(cb: (tasks: TaskSnapshot[]) => void): Unsubscribe
  }
  content: {
    search(query: SearchQuery): Promise<SearchResults>
    project(provider: 'curseforge' | 'modrinth', id: string): Promise<ProjectDetail>
    /** First gallery image of a project, used as the card banner. */
    banner(provider: 'curseforge' | 'modrinth', id: string): Promise<string | undefined>
    files(provider: 'curseforge' | 'modrinth', id: string, mcVersion?: string, loader?: Loader): Promise<ContentFile[]>
    install(
      instanceId: string,
      provider: 'curseforge' | 'modrinth',
      type: ContentType,
      projectId: string,
      fileId?: string,
      options?: { replace?: boolean }
    ): Promise<InstalledContent[]>
    /** Trending rows, optionally narrowed to an instance's version and loader. */
    featured(type: ContentType, limit?: number, mcVersion?: string, loader?: Loader): Promise<SearchResults>
    categories(provider: 'curseforge' | 'modrinth', type: ContentType): Promise<{ name: string; slug: string }[]>
    installModpack(provider: 'curseforge' | 'modrinth', projectId: string, fileId?: string): Promise<Instance>
    /** One row per installed file, with the newest compatible build. */
    updates(instanceId: string, type: ContentType, force?: boolean): Promise<ContentUpdateReport>
    /** Replaces the selected files; each one reports its own outcome. */
    applyUpdates(instanceId: string, type: ContentType, relPaths: string[]): Promise<ContentApplyResult>
    /** Installs the required dependencies the user confirmed. */
    installDependencies(instanceId: string, modIds: string[]): Promise<ContentDependencyInstallResult>
    /** Enables or disables one file by renaming it. */
    setEnabled(instanceId: string, type: ContentType, relPath: string, enabled: boolean): Promise<void>
    /** Mods that declare the selected file as a required dependency. */
    dependents(instanceId: string, type: ContentType, relPath: string): Promise<ContentDependents>
    /** Shows one installed file in Explorer. */
    reveal(instanceId: string, type: ContentType, relPath: string): Promise<void>
    /** Rows streamed while the hashes and the providers are answered. */
    onUpdatesProgress(cb: (event: ContentUpdateProgress) => void): Unsubscribe
    /** Per-file state while an update downloads and replaces. */
    onApplyProgress(cb: (event: ContentApplyProgress) => void): Unsubscribe
    /** Read-only scan: exact mod-id duplicates, keeper chosen for this instance. */
    reviewDuplicates(instanceId: string): Promise<import('./types').ContentDuplicateReview>
    /** Moves the confirmed duplicates to the instance backup folder. */
    removeDuplicates(instanceId: string, relPaths: string[]): Promise<{ moved: string[]; backup: string }>
    /** Drops the cached checks and the metadata read from the jars. */
    clearCaches(): Promise<void>
    onProgress(cb: (info: ProgressInfo & { instanceId?: string }) => void): Unsubscribe
  }
  downloads: {
    list(): Promise<DownloadTask[]>
    clear(): Promise<void>
    clearFinished(): Promise<void>
    cancel(id: string): Promise<void>
    retry(id: string): Promise<void>
    onUpdate(cb: (tasks: DownloadTask[]) => void): Unsubscribe
  }
  groups: {
    list(): Promise<InstanceGroup[]>
    create(input: { name: string; color?: string; icon?: string }): Promise<InstanceGroup>
    update(id: string, patch: { name?: string; color?: string; icon?: string | null; banner?: string | null }): Promise<InstanceGroup>
    /** Removes the group only; its instances become ungrouped. */
    remove(id: string): Promise<InstanceGroup[]>
    assign(instanceIds: string[], groupId: string | null, assign?: boolean): Promise<Instance[]>
    reorder(ids: string[]): Promise<InstanceGroup[]>
    setBanner(id: string): Promise<InstanceGroup>
  }
  servers: {
    list(instanceId?: string): Promise<ServerInfo[]>
    add(input: { name: string; address: string; instanceId?: string }): Promise<ServerInfo>
    remove(id: string): Promise<void>
    ping(address: string): Promise<Partial<ServerInfo>>
    /** Cached, concurrency-limited status for a whole screen. */
    pingMany(addresses: string[]): Promise<Record<string, Partial<ServerInfo>>>
    featured(): Promise<FeaturedServer[]>
  }
  skins: {
    profile(): Promise<SkinProfile>
    /** POST multipart to the skin service; a failure is a readable code, never a raw IPC error. */
    upload(dataUrl: string, model: 'classic' | 'slim'): Promise<SkinUploadResult>
    /** A null cape removes the equipped one. */
    setCape(capeId: string | null): Promise<void>
    library(): Promise<SkinLibraryEntry[]>
    save(entry: { name: string; model: 'classic' | 'slim'; dataUrl: string }): Promise<SkinLibraryEntry[]>
    remove(id: string): Promise<SkinLibraryEntry[]>
    rename(id: string, name: string): Promise<SkinLibraryEntry[]>
    /** Kept for old callers; local skins are not available without Microsoft. */
    equip(id: string): Promise<SkinLibraryEntry[]>
    setModel(id: string, model: 'classic' | 'slim'): Promise<SkinLibraryEntry[]>
    /** PNG data URL for 3D previews; avoids canvas tainting. */
    texture(id: string): Promise<string | undefined>
    /** Skin textures keyed by account id, for head avatars. */
    faces(): Promise<Record<string, string>>
    /** Converts legacy 64x32 and HD skins to the 64x64 PNG Minecraft accepts. */
    normalize(dataUrl: string): Promise<{ dataUrl: string; width: number; height: number; note?: string }>
    /** Saves the previewed skin as a PNG the user picks. */
    download(input: { dataUrl: string; name: string }): Promise<string | null>
    openFile(id: string): Promise<void>
  }
  theme: {
    /** Palette read from the background image, cached by content hash. */
    palette(file: string | null): Promise<ThemePalette | null>
    /** Writes the saved themes as JSON; null when the dialog is cancelled. */
    exportThemes(themes: SavedTheme[]): Promise<string | null>
    /** Reads a themes JSON file; null when the dialog is cancelled. */
    importThemes(): Promise<SavedTheme[] | null>
  }
  updater: {
    state(): Promise<UpdateState>
    check(): Promise<UpdateState>
    download(): Promise<void>
    install(): Promise<void>
    /** Release notes for the running version, shown once after an upgrade. */
    changelog(): Promise<{ version: string; notes?: string }>
    /** Recent published releases with their notes. */
    history(): Promise<{ version: string; notes?: string; date?: string }[]>
    onState(cb: (state: UpdateState) => void): Unsubscribe
  }
  news: {
    list(): Promise<{ title: string; link: string; date: string; summary: string }[]>
  }
  rpc: {
    /** The page the window is showing, so the presence follows the router. */
    setSection(section: string): Promise<void>
  }
  shell: {
    showNotification(title: string, body: string): Promise<void>
  }
}

declare global {
  interface Window {
    api: AppApi
  }
}
