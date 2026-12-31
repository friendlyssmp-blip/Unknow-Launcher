import type { DuplicatePlan } from './modIdentity'

export type Loader = 'vanilla' | 'fabric' | 'legacyfabric' | 'forge' | 'neoforge' | 'quilt'
/**
 * Which Fabric metadata branch supplied the loader build. Internal only: the UI
 * always says "Fabric" and never exposes the branch as a loader of its own.
 */
export type FabricFlavor = 'modern' | 'legacy'
export type ContentType = 'mod' | 'resourcepack' | 'shader' | 'datapack' | 'world' | 'modpack'
export type Provider = 'curseforge' | 'modrinth'
export type ProviderFilter = Provider | 'both'
/**
 * Where a mod has to be installed. `unknown` is a real answer: the jar and the
 * providers said nothing, so the UI shows "Unknown" with a hint instead of a
 * bare question mark.
 */
export type ContentEnvironment = 'client' | 'server' | 'both' | 'unknown'
export type GameStatus =
  'idle' | 'preparing' | 'downloading' | 'launching' | 'running' | 'exited' | 'crashed'

export interface JavaInfo {
  path: string
  major: number
  version: string
  vendor?: string
  source: 'detected' | 'downloaded' | 'custom'
}

export interface Account {
  id: string
  type: 'microsoft'
  username: string
  uuid: string
  skinUrl?: string
  accessToken?: string
  refreshToken?: string
  expiresAt?: number
  xuid?: string
  /** The account proved it owns Minecraft with entitlements and profile. */
  ownsMinecraft?: boolean
  /** Set when the refresh token is revoked and a fresh sign-in is required. */
  needsReauth?: boolean
}

export interface DeviceCodeInfo {
  userCode: string
  verificationUri: string
  /** Prefilled login link when Microsoft provides one. */
  verificationUriComplete?: string
  expiresIn: number
  message: string
}

export interface InstanceSettings {
  javaPath?: string
  /** Let the launcher pick a safe heap for this instance. */
  autoRam?: boolean
  minRamMb: number
  maxRamMb: number
  jvmArgs: string
  resolutionWidth: number
  resolutionHeight: number
  fullscreen: boolean
  env: Record<string, string>
  preLaunch: string
  postExit: string
  autoJoin?: string
}

export interface Instance {
  id: string
  /** Folder under the instances directory; follows the display name. */
  folder?: string
  name: string
  /** Author of the modpack; "Unknown" when the pack does not name one. */
  author?: string
  description: string
  icon?: string
  /** Wide image shown as the card banner (PNG, JPG, GIF or WebP). */
  banner?: string
  /** Legacy group name, kept in sync with the first entry of groupIds. */
  group?: string
  /** Groups this instance belongs to; an instance can be in several. */
  groupIds?: string[]
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  /** Branch that owns Fabric for this version, resolved from the metadata. */
  loaderFlavor?: FabricFlavor
  created: number
  lastPlayed?: number
  playtimeMs: number
  status: GameStatus
  settings: InstanceSettings
  modpack?: {
    provider: Provider
    projectId: string
    versionId: string
    name?: string
    /** Version of the pack itself, used by Update modpack (mode A). */
    packVersion?: string
    importedAt?: number
  }
}

export interface InstanceGroup {
  id: string
  name: string
  color: string
  /** Emoji or one or two characters shown before the name. */
  icon?: string
  banner?: string
  order: number
  createdAt: number
}

/** Accent derived from the background image, cached by content hash. */
export interface ThemePalette {
  accent: string
  secondary: string
  veil: string
  darkness: number
  dim: number
  blur: number
  from: 'image'
}

/** A theme saved by the user: colours, background and palette mode. */
export interface SavedTheme {
  id: string
  name: string
  accent: string
  theme: 'midnight' | 'deep-ocean' | 'obsidian' | 'custom'
  backgroundImage: string | null
  backgroundPaletteMode: 'auto' | 'manual'
  createdAt: number
}

export interface AppSettings {
  accent: string
  /** Colour the panels and the window take; null keeps the preset surface. */
  backgroundColor: string | null
  /** Midnight presets; `custom` derives every variant from `accent`. */
  theme: 'midnight' | 'deep-ocean' | 'obsidian' | 'custom'
  compact: boolean
  animations: boolean
  /** 0–1 scale for the accent glow on buttons and active rows. */
  glowIntensity: number
  /** 0–1 opacity/strength of the animated background. */
  backgroundIntensity: number
  /** Draw the moon in the top-right corner of the background. */
  moonEnabled: boolean
  /** 0–1 multiplier on the star count (1 = one star per 9,000 px²). */
  starDensity: number
  /** 0–1 brightness of the star cores and halos. */
  starBrightness: number
  /** Freeze the starfield and auroras. */
  staticBackground: boolean
  /** Drop the background to a still frame when the frame rate stays low. */
  backgroundAutoSaver: boolean
  /** Stop the background while a game is running. */
  pauseBackgroundWhilePlaying: boolean
  /** Optional image or animated WebP/GIF behind the starfield. */
  backgroundImage: string | null
  /** 0-24: how much the background image is blurred (a cheap downscale). */
  backgroundBlur: number
  /** 0-1: how much the background image is darkened behind the UI. */
  backgroundDim: number
  /** Take the accent from the image, or keep the chosen accent. */
  backgroundPaletteMode: 'auto' | 'manual'
  /** Draw the image once: no animation, no frames, no GPU cost. */
  backgroundPerformanceMode: boolean
  /** Corner where notices appear. */
  toastPosition: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
  /** Hide info and success notices; errors always show. */
  toastOnlyErrors: boolean
  /** Hide quiet notices while a game is running. */
  toastDoNotDisturb: boolean
  /** Themes saved by the user, applied in one click. */
  themes: SavedTheme[]
  showIntro: boolean
  shortIntro: boolean
  /** GIF/WebP banners: full motion, static until hovered, or always static. */
  animationMode: 'full' | 'reduced' | 'paused'
  afterLaunch: 'keep' | 'minimize' | 'close'
  startWithWindows: boolean
  closeToTray: boolean
  javaPath: string | null
  defaultJvmArgs: string
  ramMinMb: number
  ramMaxMb: number
  /** Global default: compute a safe heap instead of using ramMaxMb. */
  useRecommendedRam: boolean
  resolutionWidth: number
  resolutionHeight: number
  fullscreen: boolean
  parallelDownloads: number
  cacheDir: string | null
  instancesDir: string | null
  proxy: string
  debugLogging: boolean
  discordRpc: boolean
  /** How many world backups to keep per instance. */
  maxBackups: number
  /** Follow the instance folders on disk and update the list without Refresh. */
  watchContentChanges: boolean
  /** Extra full folder scan while an instance is open; 0 disables it. */
  watchBackupSeconds: number
  /** Minutes between background update checks; 0 means manual only. */
  updateIntervalMinutes: number
  /** Download and install found updates without asking. */
  autoInstallUpdates: boolean
  /** Last version whose release notes were already shown after an upgrade. */
  lastSeenChangelogVersion: string | null
  /** Preferred release channel when looking for mod updates. */
  modtoolsChannel: 'release' | 'beta' | 'alpha'
  sidebarPinned: boolean
  /** Optional corner overlay with FPS, CPU, memory and event-loop lag. */
  showPerfOverlay: boolean
  window: { width: number; height: number; x?: number; y?: number; maximized?: boolean }
}

export type StorageCategoryId =
  'instances' | 'shared' | 'runtimes' | 'caches' | 'backups' | 'logs' | 'trash' | 'app' | 'other'

/** One measurable folder: an instance, a runtime, a cache or a log folder. */
export interface StorageEntry {
  /** Stable key; clean-up actions target entries by this id. */
  id: string
  category: StorageCategoryId
  label: string
  path: string
  bytes: number
  files: number
  /** Counted in the Clean up preview. */
  cleanable: boolean
  /** What deleting this removes, in one short sentence. */
  detail?: string
  /** Set for instance rows so the UI can open the folder. */
  instanceId?: string
  lastModified?: number
}

export interface StorageCategorySummary {
  id: StorageCategoryId
  label: string
  bytes: number
  files: number
  cleanableBytes: number
}

export interface StorageLocation {
  label: string
  path: string
  exists: boolean
}

export interface StorageScan {
  scannedAt: number
  durationMs: number
  totalBytes: number
  /** Free space on the volume that holds the data folder, when known. */
  freeBytes: number | null
  entries: StorageEntry[]
  categories: StorageCategorySummary[]
  cleanableBytes: number
  /** Folders that could not be read, reported once instead of per file. */
  issues: string[]
  locations: StorageLocation[]
  /** Set when a data folder lives inside OneDrive or another sync folder. */
  cloudWarning: string | null
}

export interface StorageProgress {
  phase: 'instances' | 'shared' | 'runtimes' | 'caches' | 'backups' | 'logs' | 'trash' | 'done'
  label: string
  current: number
  total: number
}

export interface StorageCleanResult {
  freedBytes: number
  removed: number
  failed: { label: string; reason: string }[]
}

export interface VersionSummary {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
  releaseTime: string
}

export interface LoaderVersion {
  version: string
  stable: boolean
  recommended?: boolean
  /** Builds that come from Legacy Fabric because vanilla Fabric never shipped this version. */
  legacy?: boolean
}

export interface SearchQuery {
  provider: ProviderFilter
  type: ContentType
  query: string
  mcVersion?: string
  loader?: Loader
  category?: string
  sort?: string
  offset: number
  limit: number
}

export interface SearchHit {
  id: string
  provider: Provider
  type: ContentType
  name: string
  slug: string
  author: string
  summary: string
  iconUrl?: string
  downloads: number
  updated: string
  categories: string[]
  versions: string[]
  loaders: string[]
  url?: string
}

export interface SearchResults {
  hits: SearchHit[]
  total: number
  offset: number
  limit: number
  /** Set when one of the providers failed but results from the other are shown. */
  warning?: string
}

export interface ContentDependency {
  projectId: string
  versionId?: string
  type: 'required' | 'optional' | 'incompatible' | 'embedded'
  name?: string
}

export interface ContentFile {
  id: string
  name: string
  fileName: string
  url: string
  size: number
  sha1?: string
  releaseType: string
  gameVersions: string[]
  loaders: string[]
  changelog?: string
  dependencies: ContentDependency[]
  downloads: number
  date: string
}

export interface ProjectDetail extends SearchHit {
  /** Modrinth publishes both sides of a project. */
  environment?: ContentEnvironment
  body: string
  gallery: string[]
  links: { label: string; url: string }[]
  files: ContentFile[]
  featuredVersions?: string[]
  license?: string
}

export type LiveState = 'live' | 'partial' | 'restart'

/** Outcome of applying a file to a game that is already running. */
export interface LiveApply {
  state: LiveState
  /** Short, truthful sentence shown next to the install result. */
  reason: string
  modId?: string
}

export interface InstalledContent {
  key: string
  provider: Provider
  projectId: string
  slug?: string
  name: string
  fileName: string
  relPath: string
  type: ContentType
  versionId: string
  versionName: string
  author: string
  iconUrl?: string
  sha1?: string
  enabled: boolean
  /** Recorded on install when the provider publishes it. */
  environment?: ContentEnvironment
  installedAt: number
  /** Exact id declared inside the jar; how duplicates are recognised. */
  modId?: string
  /** The same project on both providers, once either side is known. */
  projectIds?: { modrinth?: string; curseforge?: string }
  /** Size on disk, filled by the folder scan and the file watcher. */
  sizeBytes?: number
  /** Last write time on disk (ms), used by the "file info" dialog. */
  modifiedAt?: number
  url?: string
  updateFileId?: string
  updateVersion?: string
  /** Changed on disk since the current game process started. */
  pendingRestart?: boolean
  /** Attached to the live game process; dropped on the next start. */
  liveApplied?: boolean
  /** Result of the live attempt for this install (never persisted). */
  live?: LiveApply
}

/** The mods Review duplicates found, before anything is moved. */
export interface ContentDuplicateReview {
  scanned: number
  plan: DuplicatePlan
}

/** Outcome of a deletion, one entry per requested file. */
export interface ContentDeleteResult {
  trashed: ContentTrashEntry[]
  failed: { relPath: string; error: string }[]
}

/** One file or world waiting in the instance trash; restoring puts it back. */
export interface ContentTrashEntry {
  id: string
  at: number
  kind: 'file' | 'world'
  /** Path inside the instance of the stored copy. */
  storedAs: string
  /** Original path inside the instance. */
  relPath: string
  type: ContentType
  name: string
  /** Full row snapshot for files, so restoring keeps provider identity. */
  item?: InstalledContent
}

/** Reverse dependency lookup shown before a mod is deleted. */
export interface ContentDependents {
  modName: string
  dependents: string[]
}

/** Emitted when installed files change while the game is running. */
export interface ContentChangeEvent {
  instanceId: string
  /** Changes waiting for the next game start. */
  pending: number
  message?: string
}

/**
 * One folder change batch, emitted per content type after the watcher debounce.
 * Names are file names inside the folder (worlds: top-level folder names).
 */
export interface ContentDiffEvent {
  instanceId: string
  type: ContentType
  added: string[]
  removed: string[]
  modified: string[]
  renamed: { from: string; to: string }[]
  /** Index rows for the added/renamed files, ready to be merged in place. */
  items: InstalledContent[]
  /** Keys the list must drop. */
  removedKeys: string[]
  /** Keys whose row changed on disk (size, mtime or enabled flag). */
  modifiedKeys: string[]
  /** True when the change came from outside the launcher. */
  external: boolean
  /** One short line for the UI ("Detected 3 new mods"). */
  message?: string
  at: number
}

/**
 * New, deleted or changed images in one instance's screenshots folder.
 * Screenshots are not content: they have their own tab and their own event.
 */
export interface ScreenshotDiffEvent {
  instanceId: string
  added: string[]
  removed: string[]
  modified: string[]
  at: number
}

/** One long-running operation shown by the global task bar. */
export type TaskKind =
  'launch' | 'java' | 'mods' | 'clean' | 'update' | 'modpack' | 'download' | 'other'
/**
 * One task, one lifecycle:
 * queued → running → finalizing → done | error | cancelled.
 * `stalled` is a running task that stopped reporting (it can still recover or
 * be cancelled/cleared), and `interrupted` is a task a previous session left
 * behind. Percent only reaches 100 in `done`.
 */
export type TaskState =
  | 'queued'
  | 'running'
  | 'finalizing'
  | 'done'
  | 'error'
  | 'cancelled'
  | 'stalled'
  | 'interrupted'

export interface TaskSnapshot {
  id: string
  kind: TaskKind
  title: string
  detail?: string
  state: TaskState
  /** 0-100. Monotonic while the task runs; absent means indeterminate. */
  percent?: number
  current?: number
  total?: number
  received?: number
  size?: number
  speed?: number
  etaSeconds?: number
  /** "Step 3 of 7" when the operation declares phases. */
  step?: number
  steps?: number
  cancelable: boolean
  /** True when the operation registered a way to start it again. */
  canRetry?: boolean
  instanceId?: string
  startedAt: number
  endedAt?: number
  error?: string
}

export interface DownloadTask {
  id: string
  label: string
  detail?: string
  kind?: 'game' | 'mod' | 'java' | 'asset' | 'library' | 'other'
  iconUrl?: string
  state: 'queued' | 'downloading' | 'paused' | 'done' | 'error' | 'cancelled'
  total: number
  received: number
  speed: number
  error?: string
  createdAt: number
}

export interface LogLine {
  stream: 'stdout' | 'stderr' | 'system'
  line: string
  time: number
}

export interface ScreenshotInfo {
  name: string
  path: string
  size: number
  modified: number
  url: string
}

export interface WorldInfo {
  name: string
  folder: string
  path: string
  size: number
  lastPlayed?: number
  iconUrl?: string
}

export interface ServerInfo {
  id: string
  name: string
  address: string
  instanceId?: string
  icon?: string
  players?: { online: number; max: number }
  motd?: string
  ping?: number
  version?: string
  online?: boolean
}

export interface FeaturedServer {
  id: string
  name: string
  address: string
  description: string
  icon?: string
  players?: number
  version?: string
  category?: string
  versions?: string[]
}

export interface SkinLibraryEntry {
  id: string
  name: string
  model: 'classic' | 'slim'
  /** Inline PNG for the shared library used by Microsoft uploads. */
  dataUrl?: string
  /** Optional local PNG path for a saved skin. */
  file?: string
  /** Legacy owner id from older builds; unused for Microsoft accounts. */
  accountId?: string
  /** Legacy equipped flag from older builds. */
  equipped?: boolean
  createdAt: number
}

export interface SkinProfile {
  skinUrl?: string
  /** PNG data URL so skinview3d never hits a tainted or blocked canvas. */
  textureDataUrl?: string
  model: 'classic' | 'slim'
  source: 'microsoft' | 'local'
  needsReauth?: boolean
  capes: { id: string; alias: string; url: string; textureDataUrl?: string; active: boolean }[]
}

/**
 * Answer of a skin upload. The main process returns this instead of throwing,
 * so the renderer always shows a sentence it can explain: no raw IPC error and
 * no HTTP status without context.
 */
export interface SkinUploadResult {
  ok: boolean
  code: 'ok' | 'offline' | 'invalid-image' | 'rate-limit' | 'session' | 'network' | 'refused' | 'unknown'
  message: string
}

export interface UpdateState {
  status:
    'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  /** Version of the running build, for “current vs available” labels. */
  currentVersion?: string
  version?: string
  notes?: string
  percent?: number
  transferred?: number
  total?: number
  message?: string
  releaseDate?: string
  url?: string
  /** Version an update attempt targeted but never installed. */
  failedVersion?: string
  /** Tail of the setup log for that failed attempt. */
  attemptLog?: string
}

export interface MCAsset {
  id: string
  url: string
  path: string
  sha1: string
  size: number
}

/** Live health of the main process, shown by the Advanced performance overlay. */
export interface PerfSnapshot {
  /** Milliseconds the event loop missed its last tick. */
  eventLoopLagMs: number
  peakEventLoopLagMs: number
  cpuPercent: number
  rssMb: number
  heapUsedMb: number
  uptimeSeconds: number
  version: string
  rendererResponsive: boolean
}

export interface AppInfo {
  version: string
  platform: string
  paths: { data: string; instances: string; runtimes: string; logs: string; cache: string }
  system: { totalMemMb: number; cpu: string; arch: string }
}

export interface InstanceCreateInput {
  name: string
  description?: string
  /** Modpack author, kept from the manifest or the code. */
  author?: string
  icon?: string
  banner?: string
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  /** Known branch, so imports of a legacy pack keep the right Fabric build. */
  loaderFlavor?: FabricFlavor
  group?: string
  /** Modpacks bring their own mods, so the starter set is skipped for imports. */
  skipStarterMods?: boolean
  /**
   * Import only: builds the instance under `.staging/<id>` so a cancelled or
   * failed import leaves no half-made instance behind. The successful import
   * renames the folder into place.
   */
  staging?: boolean
}

export interface InstancePatch {
  /** Pack identity, written by Update modpack (mode A). */
  modpack?: Instance['modpack']
  name?: string
  description?: string
  icon?: string
  banner?: string
  group?: string
  groupIds?: string[]
  mcVersion?: string
  loader?: Loader
  loaderVersion?: string
  settings?: Partial<InstanceSettings>
}

export interface InstanceExportResult {
  path: string
}

export interface ImportResult {
  instances: Instance[]
  message: string
}

/** What the Import dialog shows before it creates anything. */
export interface ImportPreview {
  source: 'file' | 'folder' | 'code'
  kind: 'unknow' | 'mrpack' | 'curseforge' | 'prism' | 'instance'
  name: string
  /** Modpack author, when the pack or the project names one. */
  author?: string
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  description?: string
  /** Mods that are downloaded again from their provider. */
  mods: number
  /** Mods that travel inside the file and are copied as they are. */
  localMods: number
  /** Config files embedded in the code or bundled in the archive. */
  configs: number
  warnings: string[]
  shortCode?: string
}

/**
 * One visible phase of an import. The dialog and the task card read the same
 * report, so the bar, the step list and the history can never disagree.
 */
export type ImportStage = 'reading' | 'creating' | 'loader' | 'downloading' | 'verifying' | 'finishing'

export interface ImportProgress {
  /** Instance name once known; the dialog and the task card title. */
  title: string
  stage: ImportStage
  /** 1-based step, 1..steps. */
  step: number
  steps: number
  detail: string
  /** Mods (or files) finished and total, when the stage has a counter. */
  current?: number
  total?: number
  /** 0-100. Absent means "total not known yet": the bar stays indeterminate. */
  percent?: number
  /** Bytes per second while files are transferring. */
  speed?: number
  done?: boolean
  failed?: boolean
  cancelled?: boolean
  /** Readable outcome for done, failed or cancelled. */
  message?: string
}

export interface ExportCodeResult {
  code: string
  short: boolean
  length: number
  /** Shown when the code is long enough to be awkward in a chat. */
  warning?: string
  /** Only legacy gist codes carried an expiry; new codes never do. */
  expiresAt?: number
  /** Content the importer has to download again. */
  mods?: number
  /** Config files embedded in the code. */
  configs?: number
}

export type ExportFileFormat = 'zip' | 'mrpack'

/** One row of the export picker; a code can only point at online content. */
export interface ExportPlanItem {
  key: string
  name: string
  version?: string
  provider?: Provider
  iconUrl?: string
  sizeBytes?: number
  /** False for a local file: a code or a .mrpack cannot download it again. */
  shareable: boolean
}

export interface ExportPlanSection {
  part: 'mods' | 'resourcepacks' | 'shaders' | 'datapacks' | 'worlds'
  title: string
  items: ExportPlanItem[]
  bytes: number
}

/** Everything the export dialog lists before anything is written. */
export interface ExportPlan {
  name: string
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  /** Suggested package version; the dialog lets the user change it. */
  packVersion: string
  /** Suggested heap for whoever imports the pack. */
  ramMb: number
  sections: ExportPlanSection[]
  /** Number of small text files under config/. */
  configs: number
  /** options.txt and servers.dat are present and can travel. */
  options: boolean
}

/** Item keys the user ticked; an absent list means nothing is selected. */
export interface ExportSelection {
  mods?: string[]
  resourcepacks?: string[]
  shaders?: string[]
  datapacks?: string[]
  worlds?: string[]
  /** config/ files and options.txt/servers.dat. */
  configs?: boolean
  options?: boolean
}

export interface ExportPackInfo {
  name?: string
  version?: string
  /** Written into the code and the .mrpack for the importer to apply. */
  ramMb?: number
}

export interface ExportCodeOptions {
  /** Absent exports everything a code can carry. */
  selection?: ExportSelection
  pack?: ExportPackInfo
  /** Short codes record when they stop working; ignored by long codes. */
  expiresInDays?: number
  /** Ask for a short code; falls back to a long code when the host fails. */
  short?: boolean
}

export interface ExportFileOptions {
  /** Absent exports everything the format can carry. */
  selection?: ExportSelection
  pack?: ExportPackInfo
  /** Kept for older callers: same as selecting every mod, local ones included. */
  includeLocalMods?: boolean
  /** Kept for older callers: same as `selection.configs`. */
  includeConfigs?: boolean
  /** Full target from the save dialog; absent writes into Downloads. */
  savePath?: string
}

export interface ExportFileResult {
  path: string
  format: ExportFileFormat
  /** Files written into the instance, by kind. */
  exported: number
  bytes: number
  /** Names that could not travel, in the order they were skipped. */
  skipped: string[]
}

export interface GithubStatus {
  connected: boolean
  login?: string
}

export interface GithubDeviceInfo {
  verificationUri: string
  userCode: string
  expiresIn: number
  interval: number
}

/** Everything the delete confirmation needs before anything is touched. */
export interface InstanceDeleteInfo {
  id: string
  name: string
  path: string
  exists: boolean
  running: boolean
  sizeBytes: number
  mods: number
  worlds: number
  backups: { count: number; sizeBytes: number }
}

export interface InstanceDeleteResult {
  /** Files or backups that could not be removed. Empty on a clean delete. */
  warnings: string[]
  backupsDeleted: number
  /** Instance folder that survived the delete, so the UI can offer a retry. */
  leftoverPath?: string
}

export interface PlayEvent {
  instanceId: string
  status: GameStatus
  message?: string
  /** Present when the launch failed: the stage, host and HTTP status. */
  failure?: import('./playFailure').PlayFailure
}

export interface DiagnosticsReport {
  text: string
  generatedAt: number
}

/** One host of the Play pipeline, checked on its own. */
export interface ConnectionCheck {
  host: string
  stage: string
  ipv4: boolean
  ipv6: boolean
  connectMs?: number
  tlsMs?: number
  status?: number
  error?: string
}

export interface ToastEvent {
  kind: 'info' | 'success' | 'error'
  message: string
}

export interface ProgressInfo {
  stage: string
  current: number
  total: number
  detail?: string
  /** Final event for a task: the UI clears the bar instead of leaving it stuck. */
  done?: boolean
  /** The finished task failed; the detail is shown as an error. */
  failed?: boolean
}

export type JavaProgress = ProgressInfo

/* -------------------------------- mod tools -------------------------------- */

export type ModSourceConfidence = 'hash' | 'id' | 'name' | 'none'

/** What the launcher knows about a mod's Minecraft support. */
export type ModCompatibility = 'compatible' | 'incompatible' | 'unknown'

/** A jar shipped inside another one (Fabric/Quilt "Jar-in-Jar"). */
export interface ModNested {
  modId?: string
  name?: string
  version?: string
  provides: string[]
  mcRange?: string
  mcVersions: string[]
}

export interface ModDependency {
  modId: string
  /** Version range declared by the mod (Fabric or Maven syntax). */
  range?: string
  type: 'required' | 'optional' | 'incompatible' | 'embedded'
}

/** One normalized view of fabric/quilt/forge/neoforge metadata. */
export interface ModMetadata {
  modId?: string
  name?: string
  version?: string
  /** Authors declared by the loader manifest, if any. */
  authors?: string[]
  /** The version came from the file name, not from the manifest. */
  versionFromFile?: boolean
  loaders: string[]
  /** Concrete Minecraft versions extracted from the declared range. */
  mcVersions: string[]
  mcRange?: string
  provides: string[]
  depends: ModDependency[]
  breaks: ModDependency[]
  iconInZip?: string
  environment?: string
  /** Ids bundled inside META-INF/jars; they satisfy dependencies too. */
  nested?: ModNested[]
}

export interface ModSource {
  provider: Provider
  projectId: string
  versionId?: string
  name?: string
  confidence: ModSourceConfidence
  note?: string
}

export interface ModLatest {
  provider: Provider
  projectId: string
  versionId: string
  versionName: string
  fileName: string
  releaseType: string
  date: string
  /** SHA-1 of the provider build, used instead of comparing version strings. */
  sha1?: string
  /** Download size in bytes of the provider build. */
  size?: number
  /** Changelog of the provider build, when the provider publishes one. */
  changelog?: string
  /** Modrinth publishes the side with every project and version. */
  environment?: ContentEnvironment
}

export type ModFlag =
  | 'unique'
  | 'duplicate'
  | 'outdated'
  | 'up-to-date'
  | 'incompatible'
  | 'broken'
  | 'local'
  | 'conflict'
  | 'disabled'

export interface ModFileInfo {
  relPath: string
  fileName: string
  enabled: boolean
  sizeBytes: number
  modified: number
  meta: ModMetadata
  iconUrl?: string
  broken?: string
  hashes?: { sha1: string; sha512: string; murmur2: number }
  source?: ModSource
  latest?: ModLatest
  /** File name of the copy that is kept instead of this one. */
  duplicateOf?: string
  /** File name of the active jar this `.jar.disabled` copy belongs to. */
  disabledCopyOf?: string
  copyCount: number
  incompatible?: string
  /** Three-state verdict: no evidence is "unknown", never "incompatible". */
  compatibility?: ModCompatibility
  /** Which evidence produced the verdict, shown in the technical detail. */
  mcEvidence?: 'range' | 'listed' | 'api' | 'none'
  compatibilityDetail?: string
  missing: ModDependency[]
  conflicts: { modId: string; reason: string }[]
  flags: ModFlag[]
}

/**
 * Exactly one bucket per mod. The UI bar, the percentage and the Clean mods
 * summary are all built from these counts, so they can never disagree.
 * `healthy` and `local` are "no problem" buckets; the rest are not.
 */
export type ModHealthCategory =
  | 'healthy'
  | 'outdated'
  | 'incompatible'
  | 'unverified'
  | 'missing_deps'
  | 'broken'
  | 'duplicate'
  | 'local'
  | 'disabled'

/** One mod that lowers the health score, with the reason the UI lists. */
export interface ModHealthIssue {
  name: string
  fileName: string
  category: ModHealthCategory
  reason: string
}

export interface ModScanSummary {
  total: number
  duplicates: number
  outdated: number
  incompatible: number
  broken: number
  missing: number
  conflicts: number
  local: number
  /** Mods with no problem: healthy + local. Matches `health`. */
  healthy: number
  /** Mods whose Minecraft support could not be verified. */
  unknown: number
  upToDate: number
  /** One count per category; their sum is always `total`. */
  categories: Record<ModHealthCategory, number>
  /** Mods that lower the score, in the order the categories are listed. */
  issues: ModHealthIssue[]
  /**
   * 0-100: (healthy + local) / total. `undefined` with no mods, so the
   * UI can show "—" instead of a fake 0% or 100%.
   */
  health?: number
}

/** One row of the "Ver detalle técnico" view. */
export type ModDependencyStatus = 'found' | 'missing' | 'ignored'

export interface ModDiagnosisDependency {
  modId: string
  range?: string
  raw?: string
  type: ModDependency['type']
  status: ModDependencyStatus
  foundIn?: string
  note?: string
}

export interface ModDiagnosisEntry {
  relPath: string
  fileName: string
  name: string
  modId?: string
  version?: string
  loaders: string[]
  mcRange?: string
  mcVersions: string[]
  compatibility: ModCompatibility
  mcEvidence: 'range' | 'listed' | 'api' | 'none'
  compatibilityDetail: string
  provides: string[]
  nested: { modId?: string; provides: string[]; mcRange?: string }[]
  dependencies: ModDiagnosisDependency[]
  flags: ModFlag[]
  enabled: boolean
  source?: ModSource
  latest?: ModLatest
  sha1?: string
}

export interface ModDiagnosis {
  instanceId: string
  mcVersion: string
  loader: Loader
  scannedAt: number
  mods: ModDiagnosisEntry[]
  summary: ModScanSummary
  warnings: string[]
}

/**
 * One row of the installed-content table used by Mods, Resource Packs,
 * Shaders and Data Packs. `versionId` is the newest build when `status` is
 * `update`; otherwise it is the build that is installed.
 */
export type ContentUpdateStatus = 'up-to-date' | 'update' | 'checking' | 'local' | 'error' | 'unknown'

export interface ContentUpdateRow {
  relPath: string
  fileName: string
  /** Content index key, used to toggle the row without another lookup. */
  key?: string
  name: string
  author?: string
  version?: string
  enabled: boolean
  iconUrl?: string
  environment?: ContentEnvironment
  /** Where the environment came from, shown in the file details. */
  environmentSource?: 'jar' | 'provider' | 'none'
  status: ContentUpdateStatus
  latestVersion?: string
  /** File name published by the provider for the newer build. */
  latestFileName?: string
  provider?: Provider
  projectId?: string
  versionId?: string
  downloadUrl?: string
  sha1?: string
  size?: number
  detail?: string
  compatibility?: ModCompatibility
}

export interface ContentUpdateReport {
  instanceId: string
  type: ContentType
  checkedAt: number
  cacheTtlMs: number
  rows: ContentUpdateRow[]
  updates: number
  error?: string
  warnings: string[]
}

/** Partial rows streamed while the hashes and the providers are answered. */
export interface ContentUpdateProgress {
  instanceId: string
  type: ContentType
  rows: ContentUpdateRow[]
  checked: number
  total: number
  at: number
}

export interface ContentApplyProgress {
  instanceId: string
  type: ContentType
  relPath: string
  name: string
  index: number
  total: number
  state: 'downloading' | 'replacing' | 'done' | 'error'
  detail?: string
}

/** A required dependency of a new build that is not installed. */
export interface ContentMissingDependency {
  modId: string
  /** Names of the updated mods that require it. */
  requiredBy: string[]
}

export interface ContentDependencyInstallResult {
  instanceId: string
  installed: { modId: string; name: string; fileName: string; version?: string }[]
  failed: { modId: string; error: string }[]
}

export interface ContentApplyResult {
  instanceId: string
  type: ContentType
  updated: {
    /** Path of the new file (it may carry a new file name). */
    relPath: string
    /** Path the row had before the replacement, used to follow it in the UI. */
    previousRelPath: string
    fileName: string
    name: string
    version?: string
  }[]
  failed: { relPath: string; fileName: string; name: string; error: string }[]
  /** Required dependencies of the new builds that are not installed. */
  missing: ContentMissingDependency[]
  cancelled: boolean
}

export interface ModpackOrigin {
  provider: Provider
  projectId: string
  versionId: string
  packVersion?: string
  name?: string
  importedAt?: number
}

export interface ModScanResult {
  instanceId: string
  mcVersion: string
  loader: Loader
  files: ModFileInfo[]
  summary: ModScanSummary
  warnings: string[]
  origin: ModpackOrigin | null
  scannedAt: number
}
