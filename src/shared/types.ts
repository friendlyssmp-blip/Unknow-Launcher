export type Loader = 'vanilla' | 'fabric' | 'legacyfabric' | 'forge' | 'neoforge' | 'quilt'
export type ContentType = 'mod' | 'resourcepack' | 'shader' | 'datapack' | 'world' | 'modpack'
export type Provider = 'curseforge' | 'modrinth'
export type ProviderFilter = Provider | 'both'
export type GameStatus = 'idle' | 'preparing' | 'downloading' | 'launching' | 'running' | 'exited' | 'crashed'

export interface JavaInfo {
  path: string
  major: number
  version: string
  vendor?: string
  source: 'detected' | 'downloaded' | 'custom'
}

export interface Account {
  id: string
  type: 'microsoft' | 'offline'
  username: string
  uuid: string
  skinUrl?: string
  accessToken?: string
  refreshToken?: string
  expiresAt?: number
  xuid?: string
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

export interface AppSettings {
  accent: string
  theme: 'dark' | 'midnight' | 'graphite'
  compact: boolean
  animations: boolean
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
  autoBackup: boolean
  maxBackups: number
  autoUpdate: boolean
  /** Minutes between background update checks; 0 means manual only. */
  updateIntervalMinutes: number
  /** Download and install found updates without asking. */
  autoInstallUpdates: boolean
  /** Last version whose release notes were already shown after an upgrade. */
  lastSeenChangelogVersion: string | null
  sidebarPinned: boolean
  window: { width: number; height: number; x?: number; y?: number; maximized?: boolean }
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
  installedAt: number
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

/** Emitted when installed files change while the game is running. */
export interface ContentChangeEvent {
  instanceId: string
  /** Changes waiting for the next game start. */
  pending: number
  message?: string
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
  /** Absolute PNG path for offline skins stored under userData/skins. */
  file?: string
  /** Offline entries belong to a single local account. */
  accountId?: string
  /** Marked by the library IPC for the account's equipped offline skin. */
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

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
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
}

export interface MCAsset {
  id: string
  url: string
  path: string
  sha1: string
  size: number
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
  icon?: string
  banner?: string
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  group?: string
  /** Modpacks bring their own mods, so the starter set is skipped for imports. */
  skipStarterMods?: boolean
}

export interface InstancePatch {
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
