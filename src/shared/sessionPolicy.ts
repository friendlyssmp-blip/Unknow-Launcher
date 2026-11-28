/**
 * Pure decisions for the Microsoft session manager. Keeping them apart from the
 * network code makes them testable without Electron or Microsoft.
 */

/** Renew ten minutes before the Minecraft token expires. */
export const REFRESH_MARGIN_MS = 10 * 60 * 1000

/** Delays between background renewal attempts after a network failure. */
export const BACKOFF_STEPS_MS = [2_000, 5_000, 15_000, 60_000, 120_000] as const

export function shouldRefresh(expiresAt?: number, now: number = Date.now(), margin: number = REFRESH_MARGIN_MS): boolean {
  if (!expiresAt || !Number.isFinite(expiresAt)) return true
  return expiresAt - margin <= now
}

export function backoffDelay(attempt: number): number {
  const index = Math.max(0, Math.min(BACKOFF_STEPS_MS.length - 1, Math.floor(attempt)))
  return BACKOFF_STEPS_MS[index]
}

export type RefreshFailure = 'reauth' | 'transient' | 'config'

/**
 * Only a revoked or expired refresh token requires the user. Network errors and
 * server hiccups must never throw the session away.
 */
export function classifyRefreshFailure(status: number, code?: string): RefreshFailure {
  const value = (code ?? '').toLowerCase()
  if (value === 'invalid_client' || value === 'unauthorized_client') return 'config'
  if (
    value === 'invalid_grant' ||
    value === 'interaction_required' ||
    value === 'consent_required' ||
    status === 400 ||
    status === 401
  ) {
    return 'reauth'
  }
  return 'transient'
}
