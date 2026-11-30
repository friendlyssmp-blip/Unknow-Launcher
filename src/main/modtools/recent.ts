import type { ModScanResult } from '../../shared/types'

/**
 * The last completed scan per instance, kept in memory for a few minutes.
 *
 * The Mods tab and the update review ask for the same folder one after the
 * other. Reusing the scan makes "Update all" open instantly and stops a second
 * full read of seventy jars, with its provider calls, from starting for a
 * result that already exists.
 */

interface Remembered {
  at: number
  result: ModScanResult
  /** True when the scan resolved newer builds, which planning requires. */
  withUpdates: boolean
}

const scans = new Map<string, Remembered>()

/** Scans older than this are never reused: the folder may have changed. */
export const RECENT_SCAN_MS = 4 * 60 * 1000

export function rememberScan(instanceId: string, result: ModScanResult, withUpdates: boolean): void {
  scans.set(instanceId, { at: Date.now(), result, withUpdates })
}

export function recentScan(
  instanceId: string,
  options: { withUpdates?: boolean; maxAgeMs?: number } = {}
): ModScanResult | undefined {
  const entry = scans.get(instanceId)
  if (!entry) return undefined
  if (Date.now() - entry.at > (options.maxAgeMs ?? RECENT_SCAN_MS)) return undefined
  if (options.withUpdates && !entry.withUpdates) return undefined
  return entry.result
}

/** Anything that changes the folder has to drop the cached scan. */
export function invalidateRecentScan(instanceId: string): void {
  scans.delete(instanceId)
}
