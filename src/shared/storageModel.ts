/**
 * Storage model shared by the main process, the worker and the Settings page.
 *
 * Only pure functions live here: the bar segments, the totals and the cloud
 * warning are computed the same way everywhere and can be tested in Node
 * without Electron or a disk.
 */

import type { StorageCategoryId, StorageCategorySummary, StorageEntry } from './types'

export interface StorageCategoryMeta {
  id: StorageCategoryId
  label: string
  /** Segment colour in the Storage bar. */
  color: string
}

/** Fixed order: the bar never reshuffles because a category grew. */
export const STORAGE_CATEGORIES: StorageCategoryMeta[] = [
  { id: 'instances', label: 'Instances', color: '#4C7DFF' },
  { id: 'shared', label: 'Shared game files', color: '#6C7BFF' },
  { id: 'runtimes', label: 'Java runtimes', color: '#7FA2FF' },
  { id: 'caches', label: 'Caches', color: '#3E8EF7' },
  { id: 'backups', label: 'Backups', color: '#A9C4FF' },
  { id: 'logs', label: 'Logs', color: '#2E4573' },
  { id: 'trash', label: 'Trash', color: '#8B6B7A' },
  { id: 'app', label: 'App', color: '#9FB0D6' },
  { id: 'other', label: 'Other', color: '#667496' }
]

export function categoryLabel(id: StorageCategoryId): string {
  return STORAGE_CATEGORIES.find((category) => category.id === id)?.label ?? 'Other'
}

export function categoryColor(id: StorageCategoryId): string {
  return STORAGE_CATEGORIES.find((category) => category.id === id)?.color ?? '#667496'
}

export interface StorageTotals {
  totalBytes: number
  cleanableBytes: number
  categories: StorageCategorySummary[]
}

/** Totals per category, including empty ones so the legend stays complete. */
export function summarizeStorage(entries: StorageEntry[]): StorageTotals {
  const byCategory = new Map<StorageCategoryId, StorageCategorySummary>()
  for (const meta of STORAGE_CATEGORIES) {
    byCategory.set(meta.id, { id: meta.id, label: meta.label, bytes: 0, files: 0, cleanableBytes: 0 })
  }
  let totalBytes = 0
  let cleanableBytes = 0
  for (const entry of entries) {
    const summary = byCategory.get(entry.category)
    if (!summary) continue
    summary.bytes += entry.bytes
    summary.files += entry.files
    if (entry.cleanable) {
      summary.cleanableBytes += entry.bytes
      cleanableBytes += entry.bytes
    }
    totalBytes += entry.bytes
  }
  return { totalBytes, cleanableBytes, categories: [...byCategory.values()] }
}

/** Folders inside OneDrive or another sync client deserve a warning. */
const CLOUD_PATTERN = /(onedrive|dropbox|google drive|googledrive|icloud|mega sync)/i

export function isCloudPath(target: string): boolean {
  return CLOUD_PATTERN.test(target)
}

export function cloudWarningFor(paths: string[]): string | null {
  const cloud = paths.find((entry) => isCloudPath(entry))
  if (!cloud) return null
  return `Part of your data lives inside a synced folder (${cloud}). Sync clients keep copies and can lock files, so sizes may include files that are already in the cloud.`
}
