import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA_DIR, ensureDir } from './paths'
import { mainLog } from './logger'
import { DEFAULT_SETTINGS } from '../shared/defaults'
import { migrateSettings } from '../shared/settingsSchema'
import type {
  Account,
  AppSettings,
  Instance,
  InstanceGroup,
  InstalledContent,
  ServerInfo,
  SkinLibraryEntry,
  StorageScan
} from '../shared/types'

/**
 * JSON document on disk with coalesced writes.
 *
 * `get()` returns the live value and must be treated as read-only: mutating it
 * changes memory without ever reaching the disk. Use `update()` for a change
 * that has to be saved.
 */
export class JsonStore<T> {
  private value: T
  private writeTimer: NodeJS.Timeout | null = null
  /** When the oldest unsaved change happened; bounds the debounce. */
  private queuedAt = 0
  private writing = false
  private pending = false
  /**
   * Bumped on every change. An async write that started before a newer change
   * (or a synchronous `flush`) must not rename its stale copy over the file.
   */
  private version = 0
  private failures = 0

  constructor(
    private readonly file: string,
    private readonly fallback: () => T,
    /** Optional migration applied to whatever was on disk. */
    private readonly migrate?: (value: unknown) => T
  ) {
    this.value = this.read()
  }

  private read(): T {
    let raw: string
    try {
      if (!fs.existsSync(this.file)) return this.fallback()
      raw = fs.readFileSync(this.file, 'utf-8')
    } catch (error) {
      // Permissions or a locked file: keep the defaults but never delete it.
      mainLog.warn(`Could not read ${path.basename(this.file)}; starting from defaults`, error)
      return this.fallback()
    }
    if (!raw.trim()) return this.fallback()
    try {
      const parsed = JSON.parse(raw) as unknown
      return this.migrate ? this.migrate(parsed) : (parsed as T)
    } catch (error) {
      // A truncated write used to be replaced silently by the defaults, and the
      // next change overwrote the user's data. Keep the damaged file instead.
      this.quarantine(error)
      return this.fallback()
    }
  }

  private quarantine(error: unknown): void {
    const backup = `${this.file}.corrupt-${Date.now()}`
    try {
      fs.renameSync(this.file, backup)
      mainLog.warn(
        `${path.basename(this.file)} was damaged (${describe(error)}); kept as ${path.basename(backup)} and started from defaults`
      )
    } catch (moveError) {
      mainLog.warn(
        `${path.basename(this.file)} is damaged and could not be moved aside: ${describe(moveError)}`
      )
    }
  }

  get(): T {
    return this.value
  }

  set(value: T): T {
    this.value = value
    this.touch()
    return this.value
  }

  /**
   * Applies a change to a copy of the document and saves it. The recipe may
   * mutate the draft or return a new value.
   */
  update(recipe: (draft: T) => T | void): T {
    const draft = cloneValue(this.value)
    const result = recipe(draft)
    this.value = (result ?? draft) as T
    this.touch()
    return this.value
  }

  private touch(): void {
    this.version += 1
    this.scheduleWrite()
  }

  private scheduleWrite(): void {
    const now = Date.now()
    if (!this.queuedAt) this.queuedAt = now
    if (this.writeTimer) clearTimeout(this.writeTimer)
    // Coalesced: a scan writes the same file many times in a burst. The wait is
    // capped so a long burst (or a page that keeps reporting) is still flushed
    // to disk instead of being postponed until the burst finally stops.
    const waited = now - this.queuedAt
    const delay = waited >= 2000 ? 0 : Math.min(250, 2000 - waited)
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null
      this.queuedAt = 0
      void this.flushAsync()
    }, delay)
  }

  private async flushAsync(): Promise<void> {
    if (this.writing) {
      this.pending = true
      return
    }
    this.writing = true
    try {
      await this.writeValue()
    } finally {
      this.writing = false
      if (this.pending) {
        this.pending = false
        this.scheduleWrite()
      }
    }
  }

  private async writeValue(): Promise<void> {
    const version = this.version
    const serialized = JSON.stringify(this.value, null, 2)
    const tmp = this.tempPath()
    try {
      ensureDir(path.dirname(this.file))
      await fs.promises.writeFile(tmp, serialized, 'utf-8')
      if (version !== this.version) {
        // A newer value (or a synchronous flush) already won: drop this copy.
        await fs.promises.rm(tmp, { force: true })
        return
      }
      await fs.promises.rename(tmp, this.file)
      this.failures = 0
    } catch (error) {
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined)
      this.logWriteError(error)
    }
  }

  /** Synchronous write, used when the app is closing. */
  flush(): void {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer)
      this.writeTimer = null
    }
    this.queuedAt = 0
    const tmp = this.tempPath()
    try {
      ensureDir(path.dirname(this.file))
      fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2), 'utf-8')
      fs.renameSync(tmp, this.file)
      this.failures = 0
    } catch (error) {
      try {
        fs.rmSync(tmp, { force: true })
      } catch {
        // Nothing else to clean up.
      }
      this.logWriteError(error)
    }
  }

  /** One name per attempt: two writers must never share a temp file. */
  private tempPath(): string {
    return `${this.file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  }

  private logWriteError(error: unknown): void {
    this.failures += 1
    // A disk error is not fatal (the next write retries), but hiding it left
    // users with settings that silently never reached the disk.
    mainLog.warn(
      `Could not save ${path.basename(this.file)} (attempt ${this.failures}): ${describe(error)}`
    )
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function cloneValue<T>(value: T): T {
  try {
    return structuredClone(value)
  } catch {
    // Functions and class instances cannot be cloned; a JSON copy is enough
    // for the plain documents this store keeps.
    return JSON.parse(JSON.stringify(value)) as T
  }
}

export const settingsStore = new JsonStore<AppSettings>(
  path.join(DATA_DIR, 'settings.json'),
  () => ({ ...DEFAULT_SETTINGS }),
  // Old files are migrated on read, so every caller sees a complete snapshot.
  (raw) => migrateSettings(raw).settings
)

interface AccountsFile {
  accounts: Account[]
  activeId: string | null
}

export const accountsStore = new JsonStore<AccountsFile>(path.join(DATA_DIR, 'accounts.json'), () => ({
  accounts: [],
  activeId: null
}))

export const instancesStore = new JsonStore<Instance[]>(path.join(DATA_DIR, 'instances.json'), () => [])

export const groupsStore = new JsonStore<InstanceGroup[]>(path.join(DATA_DIR, 'groups.json'), () => [])

export const serversStore = new JsonStore<ServerInfo[]>(path.join(DATA_DIR, 'servers.json'), () => [])

export const skinsStore = new JsonStore<SkinLibraryEntry[]>(path.join(DATA_DIR, 'skins.json'), () => [])

/** Offline account id → equipped local skin id. */
export const offlineSkinsStore = new JsonStore<Record<string, string>>(
  path.join(DATA_DIR, 'skins-equipped.json'),
  () => ({})
)

export const contentStore = new JsonStore<Record<string, InstalledContent[]>>(
  path.join(DATA_DIR, 'content.json'),
  () => ({})
)

export const storageCacheStore = new JsonStore<StorageScan | null>(
  path.join(DATA_DIR, 'storage-cache.json'),
  () => null
)

export const newsCacheStore = new JsonStore<{
  fetchedAt: number
  items: { title: string; link: string; date: string; summary: string }[]
}>(path.join(DATA_DIR, 'news-cache.json'), () => ({ fetchedAt: 0, items: [] }))

export function getActiveAccount(): Account | null {
  const file = accountsStore.get()
  return file.accounts.find((account) => account.id === file.activeId) ?? null
}

export function flushAll(): void {
  settingsStore.flush()
  accountsStore.flush()
  instancesStore.flush()
  groupsStore.flush()
  serversStore.flush()
  skinsStore.flush()
  offlineSkinsStore.flush()
  contentStore.flush()
  storageCacheStore.flush()
  newsCacheStore.flush()
}
