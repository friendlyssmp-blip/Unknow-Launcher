import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, ensureDir } from './paths'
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

export class JsonStore<T> {
  private value: T
  private writeTimer: NodeJS.Timeout | null = null
  private writing = false
  private pending = false

  constructor(
    private readonly file: string,
    private readonly fallback: () => T,
    /** Optional migration applied to whatever was on disk. */
    private readonly migrate?: (value: unknown) => T
  ) {
    this.value = this.read()
  }

  private read(): T {
    try {
      if (!fs.existsSync(this.file)) return this.fallback()
      const raw = fs.readFileSync(this.file, 'utf-8')
      if (!raw.trim()) return this.fallback()
      const parsed = JSON.parse(raw) as unknown
      return this.migrate ? this.migrate(parsed) : (parsed as T)
    } catch {
      return this.fallback()
    }
  }

  get(): T {
    return this.value
  }

  set(value: T): T {
    this.value = value
    this.scheduleWrite()
    return this.value
  }

  private scheduleWrite(): void {
    if (this.writeTimer) clearTimeout(this.writeTimer)
    // Coalesced: a scan writes the same file many times in a burst, and every
    // write used to serialise the whole document on the main thread.
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null
      void this.flushAsync()
    }, 250)
  }

  private async flushAsync(): Promise<void> {
    if (this.writing) {
      this.pending = true
      return
    }
    this.writing = true
    try {
      const serialized = JSON.stringify(this.value, null, 2)
      ensureDir(path.dirname(this.file))
      const tmp = `${this.file}.tmp`
      await fs.promises.writeFile(tmp, serialized, 'utf-8')
      await fs.promises.rename(tmp, this.file)
    } catch {
      // Disk errors are non-fatal; the next write retries.
    } finally {
      this.writing = false
      if (this.pending) {
        this.pending = false
        this.scheduleWrite()
      }
    }
  }

  flush(): void {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer)
      this.writeTimer = null
    }
    try {
      ensureDir(path.dirname(this.file))
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2), 'utf-8')
      fs.renameSync(tmp, this.file)
    } catch {
      // Disk errors are non-fatal; the next write retries.
    }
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

export const newsCacheStore = new JsonStore<{ fetchedAt: number; items: { title: string; link: string; date: string; summary: string }[] }>(
  path.join(DATA_DIR, 'news-cache.json'),
  () => ({ fetchedAt: 0, items: [] })
)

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
