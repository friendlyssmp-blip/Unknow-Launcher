/**
 * One place decides how a running operation is described: the count, the
 * percentage, the speed and the time left. The task panel, the content
 * browser and the server ping all read from here, so "2 of 4" never means
 * something different on two screens.
 */

export function progressPercent(current?: number, total?: number): number | undefined {
  if (
    typeof current !== 'number' ||
    typeof total !== 'number' ||
    !Number.isFinite(current) ||
    !Number.isFinite(total) ||
    total <= 0
  ) {
    return undefined
  }
  return Math.max(0, Math.min(100, Math.round((current / total) * 100)))
}

/** "2 of 4 · Sodium": the item name is optional. */
export function progressCount(current?: number, total?: number, item?: string): string | undefined {
  if (typeof current !== 'number' || typeof total !== 'number' || !Number.isFinite(total) || total <= 0) {
    return undefined
  }
  const done = Math.max(0, Math.min(total, Math.round(current)))
  const base = `${done} of ${Math.round(total)}`
  return item ? `${base} · ${item}` : base
}

export function formatSpeed(bytesPerSecond?: number): string | undefined {
  if (!bytesPerSecond || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return undefined
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s']
  let value = bytesPerSecond
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value >= 100 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`
}

export function formatEta(seconds?: number): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 1) return undefined
  if (seconds < 60) return `${Math.round(seconds)}s left`
  if (seconds < 3600) return `${Math.round(seconds / 60)} min left`
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.round((seconds % 3600) / 60)
  return minutes ? `${hours}h ${minutes}m left` : `${hours}h left`
}
