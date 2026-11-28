import path from 'node:path'
import { DATA_DIR } from '../paths'
import { JsonStore } from '../store'
import type { FileHashes } from './hash'

/**
 * Two caches, both on disk so a restart does not re-hash or re-query a whole
 * mods folder:
 * - hashes keyed by path + size + mtime (a replaced file gets a new key)
 * - API answers with a TTL, because "latest version" changes rarely
 */

export const hashCache = new JsonStore<Record<string, FileHashes>>(
  path.join(DATA_DIR, 'modtools-hashes.json'),
  () => ({})
)

interface ApiCacheEntry {
  at: number
  value: unknown
}

export const apiCache = new JsonStore<Record<string, ApiCacheEntry>>(
  path.join(DATA_DIR, 'modtools-api.json'),
  () => ({})
)

const DEFAULT_TTL = 6 * 60 * 60 * 1000

/** Requests already on the wire, so parallel callers share one answer. */
const inflight = new Map<string, Promise<unknown>>()

export function hashKey(file: string, size: number, mtimeMs: number): string {
  return `${file}:${size}:${Math.round(mtimeMs)}`
}

export function getCachedHash(key: string): FileHashes | undefined {
  return hashCache.get()[key]
}

export function setCachedHash(key: string, hashes: FileHashes): void {
  hashCache.set({ ...hashCache.get(), [key]: hashes })
}

/** Runs `load` at most once per TTL window for the same key. */
export async function cachedApi<T>(key: string, load: () => Promise<T>, ttl = DEFAULT_TTL): Promise<T> {
  const all = apiCache.get()
  const hit = all[key]
  if (hit && Date.now() - hit.at < ttl) return hit.value as T
  // Two mods can ask for the same project at the same time (a mod and its
  // dependency). One request is enough, so the second call joins the first.
  const running = inflight.get(key)
  if (running) return running as Promise<T>
  const request = (async () => {
    try {
      const value = await load()
      const current = apiCache.get()
      current[key] = { at: Date.now(), value }
      pruneApiCache(current)
      apiCache.set(current)
      return value
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, request)
  return request
}

/** Keeps the on-disk cache from growing forever after months of use. */
const MAX_API_ENTRIES = 6000

function pruneApiCache(all: Record<string, ApiCacheEntry>): void {
  const keys = Object.keys(all)
  if (keys.length <= MAX_API_ENTRIES) return
  keys
    .sort((a, b) => all[a].at - all[b].at)
    .slice(0, keys.length - MAX_API_ENTRIES)
    .forEach((key) => delete all[key])
}

export function clearModToolCaches(): void {
  hashCache.set({})
  apiCache.set({})
}
