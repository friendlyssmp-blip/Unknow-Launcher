import { parentPort } from 'node:worker_threads'
import fs from 'node:fs'
import path from 'node:path'
import type { StorageCategoryId, StorageEntry } from '../../shared/types'

/**
 * Storage measuring worker.
 *
 * Reading a folder tree is cheap per file but there are tens of thousands of
 * them, so it runs here instead of the main process. Symlinks are skipped and
 * a hard-linked file is counted once, which keeps a deduped modpack from
 * looking twice as large as it is.
 */

interface Target {
  id: string
  category: StorageCategoryId
  label: string
  path: string
  instanceId?: string
  cleanable?: boolean
  detail?: string
  /** Only the files directly inside the folder (used for the App bucket). */
  shallow?: boolean
}

interface ScanMessage {
  type: 'scan'
  targets: Target[]
}

/** dev:ino pairs already counted, shared by every target in this scan. */
const seenInodes = new Set<string>()

function measure(target: Target): StorageEntry {
  let bytes = 0
  let files = 0
  let lastModified = 0

  const walk = (current: string, depth: number): void => {
    if (target.shallow && depth > 0) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full, depth + 1)
        continue
      }
      try {
        const stat = fs.statSync(full)
        if (stat.nlink > 1) {
          const key = `${stat.dev}:${stat.ino}`
          if (seenInodes.has(key)) continue
          seenInodes.add(key)
        }
        bytes += stat.size
        files += 1
        if (stat.mtimeMs > lastModified) lastModified = stat.mtimeMs
      } catch {
        // Locked or removed while measuring: skip it, never abort the scan.
      }
    }
  }

  walk(target.path, 0)
  return {
    id: target.id,
    category: target.category,
    label: target.label,
    path: target.path,
    bytes,
    files,
    cleanable: Boolean(target.cleanable),
    detail: target.detail,
    instanceId: target.instanceId,
    lastModified: lastModified || undefined
  }
}

parentPort?.on('message', (message: ScanMessage) => {
  if (message?.type !== 'scan') return
  const targets = Array.isArray(message.targets) ? message.targets : []
  targets.forEach((target, index) => {
    parentPort?.postMessage({
      type: 'progress',
      id: target.id,
      label: target.label,
      current: index,
      total: targets.length
    })
    try {
      parentPort?.postMessage({ type: 'entry', entry: measure(target) })
    } catch (error) {
      parentPort?.postMessage({
        type: 'issue',
        message: `${target.label}: ${error instanceof Error ? error.message : 'could not be measured'}`
      })
    }
  })
  parentPort?.postMessage({ type: 'done' })
})
