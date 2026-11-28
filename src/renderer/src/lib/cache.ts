import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Stale-while-revalidate cache for provider answers. The last successful result
 * is mirrored in localStorage, so Home, Discover, Browse and Servers paint
 * immediately on the next start and keep their content when the network is
 * down. Every read is versioned by key and expires after `ttlMs`, but an
 * expired entry is still shown while the fresh one loads.
 */

const PREFIX = 'unknow.cache.'

interface Entry<T> {
  at: number
  data: T
}

function readEntry<T>(key: string): Entry<T> | null {
  try {
    const raw = localStorage.getItem(`${PREFIX}${key}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Entry<T>
    if (!parsed || typeof parsed.at !== 'number' || parsed.data === undefined) return null
    return parsed
  } catch {
    return null
  }
}

function writeEntry<T>(key: string, data: T): void {
  try {
    localStorage.setItem(`${PREFIX}${key}`, JSON.stringify({ at: Date.now(), data } satisfies Entry<T>))
  } catch {
    // A full storage quota must never break a page.
  }
}

export function clearCache(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) localStorage.removeItem(key)
    }
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

export interface CachedResource<T> {
  data: T | null
  /** True only while there is nothing to show yet. */
  loading: boolean
  /** A refresh is running while older data is on screen. */
  refreshing: boolean
  /** The data shown comes from the cache and could not be refreshed. */
  offline: boolean
  error: string | null
  updatedAt: number | null
  refresh: (force?: boolean) => Promise<void>
}

export function useCachedResource<T>(
  key: string | null,
  loader: () => Promise<T>,
  options: { ttlMs?: number; enabled?: boolean } = {}
): CachedResource<T> {
  const ttlMs = options.ttlMs ?? 15 * 60 * 1000
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const keyRef = useRef(key)
  keyRef.current = key
  const runRef = useRef(0)

  const refresh = useCallback(
    async (force = false): Promise<void> => {
      const currentKey = keyRef.current
      if (!currentKey) return
      const cached = readEntry<T>(currentKey)
      if (cached && !force && Date.now() - cached.at < ttlMs) {
        setData(cached.data)
        setUpdatedAt(cached.at)
        setLoading(false)
        setOffline(false)
        setError(null)
        return
      }
      const run = ++runRef.current
      setRefreshing(true)
      if (!cached) setLoading(true)
      try {
        const value = await loaderRef.current()
        if (run !== runRef.current) return
        setData(value)
        setError(null)
        setOffline(false)
        const now = Date.now()
        setUpdatedAt(now)
        writeEntry(currentKey, value)
      } catch (failure) {
        if (run !== runRef.current) return
        const message = failure instanceof Error ? failure.message : 'Could not load this content'
        if (cached) {
          setData(cached.data)
          setUpdatedAt(cached.at)
          setOffline(true)
          setError(null)
        } else {
          setError(message)
          setOffline(!navigator.onLine)
        }
      } finally {
        if (run === runRef.current) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [ttlMs]
  )

  useEffect(() => {
    if (key === null || options.enabled === false) {
      setLoading(false)
      return
    }
    const cached = readEntry<T>(key)
    if (cached) {
      setData(cached.data)
      setUpdatedAt(cached.at)
      setLoading(false)
    } else {
      setData(null)
      setLoading(true)
    }
    setError(null)
    void refresh(false)
  }, [key, options.enabled])

  // Reconnecting is the natural moment to try again without user input.
  useEffect(() => {
    const online = (): void => {
      if (offline) void refresh(true)
    }
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [offline, refresh])

  return { data, loading, refreshing, offline, error, updatedAt, refresh }
}
