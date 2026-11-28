import type { LiveApply } from '@shared/types'

export type ToastKind = 'info' | 'success' | 'error'

/**
 * One place for the install result wording, so the launcher never claims a mod
 * is running when the game only got the file on disk.
 */
export function installToast(name: string, live?: LiveApply): { kind: ToastKind; message: string } {
  if (!live) return { kind: 'success', message: `${name} installed` }
  if (live.state === 'live') return { kind: 'success', message: `${name} applied live — no restart needed.` }
  if (live.state === 'partial') {
    return { kind: 'info', message: `${name} partially applied. Restart for the full effect.` }
  }
  return { kind: 'info', message: `${name} installed. Restart to apply: ${live.reason}` }
}
