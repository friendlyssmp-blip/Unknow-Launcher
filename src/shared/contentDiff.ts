import type { ContentDiffEvent, ContentType, InstalledContent } from './types'

/**
 * Pure file-diff logic shared by the watcher (main process), the tables
 * (renderer) and the tests.
 *
 * Keeping it free of `fs` means the same functions describe "what changed on
 * disk" and "how the list absorbs that change", so a test can copy 30 jars into
 * a snapshot and assert one single merged list.
 */

export interface FileStamp {
  size: number
  mtimeMs: number
}

/** Sanitised file list of one folder: name → size and modification time. */
export type FileSnapshot = Record<string, FileStamp>

export interface SnapshotDiff {
  added: string[]
  removed: string[]
  modified: string[]
  renamed: { from: string; to: string }[]
}

/** Files every watcher must ignore: partial downloads, OS junk and our trash. */
const IGNORED_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '.unknow-trash', 'ehthumbs.db'])
const IGNORED_SUFFIXES = ['.tmp', '.part', '.partial', '.crdownload', '.download', '.swp', '.lock', '~']

/**
 * Hidden and temporary files never reach the lists: the launcher downloads to
 * `.part` and only the final rename should count.
 */
export function isIgnoredName(name: string): boolean {
  const lower = name.toLowerCase()
  if (!lower || lower.startsWith('.')) return true
  if (IGNORED_NAMES.has(lower)) return true
  if (lower.startsWith('~$')) return true
  return IGNORED_SUFFIXES.some((suffix) => lower.endsWith(suffix))
}

/** `.jar` and `.jar.disabled` are the same content, only toggled. */
function isTogglePair(from: string, to: string): boolean {
  const strip = (name: string): string => name.replace(/\.disabled$/i, '')
  return strip(from) === strip(to) && from !== to
}

/**
 * Compares two snapshots of the same folder.
 *
 * A file that disappears while an identical one (same size and mtime) appears
 * is a rename, not a delete plus an add, so the row keeps its selection and
 * metadata. `.disabled` toggles are reported as `modified`.
 */
export function diffSnapshots(previous: FileSnapshot, next: FileSnapshot): SnapshotDiff {
  const added: string[] = []
  const removed: string[] = []
  const modified: string[] = []

  for (const name of Object.keys(next)) {
    const before = previous[name]
    if (!before) {
      added.push(name)
      continue
    }
    if (before.size !== next[name].size || Math.abs(before.mtimeMs - next[name].mtimeMs) > 1) {
      modified.push(name)
    }
  }
  for (const name of Object.keys(previous)) {
    if (!next[name]) removed.push(name)
  }

  const renamed: { from: string; to: string }[] = []
  // Toggle first: it is the most common rename and needs no fingerprint match.
  for (let index = added.length - 1; index >= 0; index--) {
    const target = added[index]
    const pairIndex = removed.findIndex((source) => isTogglePair(source, target))
    if (pairIndex < 0) continue
    renamed.push({ from: removed[pairIndex], to: target })
    removed.splice(pairIndex, 1)
    added.splice(index, 1)
  }
  // Then the rest: an identical fingerprint means the file was renamed.
  for (let index = added.length - 1; index >= 0; index--) {
    const target = added[index]
    const stamp = next[target]
    if (!stamp || !stamp.size) continue
    const pairIndex = removed.findIndex((source) => {
      const before = previous[source]
      return Boolean(before) && before.size === stamp.size && Math.abs(before.mtimeMs - stamp.mtimeMs) <= 1
    })
    if (pairIndex < 0) continue
    renamed.push({ from: removed[pairIndex], to: target })
    removed.splice(pairIndex, 1)
    added.splice(index, 1)
  }

  return { added, removed, modified, renamed }
}

/** True when the diff is empty; used to skip IPC and logs. */
export function isDiffEmpty(diff: SnapshotDiff): boolean {
  return !diff.added.length && !diff.removed.length && !diff.modified.length && !diff.renamed.length
}

/**
 * Applies a watcher event to the list the table already shows.
 *
 * Existing rows keep their position (no scroll jump), a row the index still
 * describes is updated in place, removed rows disappear and new rows are
 * appended. A placeholder row for the same file name (a `local:` entry built
 * before the provider metadata arrived) is replaced instead of duplicated.
 */
export function mergeContentRows(items: InstalledContent[], event: ContentDiffEvent): InstalledContent[] {
  const removedKeys = new Set(event.removedKeys)
  const incoming = new Map(event.items.map((row) => [row.key, row]))
  const modifiedKeys = new Set(event.modifiedKeys)
  const result: InstalledContent[] = []

  for (const item of items) {
    if (removedKeys.has(item.key)) continue
    const fresh = incoming.get(item.key)
    if (fresh) {
      result.push({ ...item, ...fresh })
      incoming.delete(item.key)
      continue
    }
    result.push(modifiedKeys.has(item.key) ? { ...item } : item)
  }

  for (const row of incoming.values()) {
    const placeholderIndex = result.findIndex(
      (item) => item.fileName === row.fileName && item.key.startsWith('local:') && item.key !== row.key
    )
    if (placeholderIndex >= 0) result[placeholderIndex] = row
    else result.push(row)
  }

  return result
}

/**
 * Keys the list must drop after a folder diff.
 *
 * The keys come from the rows the table had *before* the change, because
 * pruning the index removes the vanished files from the new list: reading them
 * afterwards returned an empty array and left deleted rows on screen. A row
 * that was renamed keeps its key (only its file name changed), so it is kept.
 */
export function removedRowKeys(
  before: InstalledContent[],
  after: InstalledContent[],
  type: ContentType,
  names: string[]
): string[] {
  const alive = new Set(after.map((row) => row.key))
  const wanted = new Set(names)
  return before
    .filter((row) => row.type === type)
    .filter((row) => !wanted.size || wanted.has(row.fileName))
    .filter((row) => !alive.has(row.key))
    .map((row) => row.key)
}

/** Rows the table still has to analyse (no provider metadata yet). */
export function needsAnalysis(row: InstalledContent): boolean {
  return row.projectId.startsWith('local:') && row.versionName === 'Local file'
}
