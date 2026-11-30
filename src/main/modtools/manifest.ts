import fs from 'node:fs'
import path from 'node:path'
import { ensureDir } from '../paths'
import type { ModMetadata, ModSource, ModToolReport } from '../../shared/types'

/**
 * Everything the mod tools derived from the mods folder lives here, not in
 * instance.json: `persist()` rewrites that file wholesale from the store, so
 * derived per-file state would be lost, and the instance list does not need it.
 */

export interface ManifestEntry {
  size: number
  mtimeMs: number
  sha1?: string
  sha512?: string
  murmur2?: number
  meta: ModMetadata
  source?: ModSource
  /** The user changed the file after the pack wrote it. */
  userModified?: boolean
}

export interface InstanceManifest {
  version: number
  instanceId: string
  mods: Record<string, ManifestEntry>
  history: ModToolReport[]
}

const HISTORY_LIMIT = 20

export function manifestPath(root: string): string {
  return path.join(root, '.unknow', 'manifest.json')
}

export function readManifest(root: string, instanceId: string): InstanceManifest {
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath(root), 'utf-8')) as Partial<InstanceManifest>
    const mods: Record<string, ManifestEntry> = {}
    if (isRecord(raw.mods)) {
      for (const [relPath, value] of Object.entries(raw.mods)) {
        // Manifests written by older builds carried a pin flag; it is dropped
        // here so an existing instance keeps working untouched.
        const entry = { ...(value as ManifestEntry) } as ManifestEntry & { pinned?: boolean }
        delete entry.pinned
        mods[relPath] = entry
      }
    }
    return {
      version: 1,
      instanceId,
      mods,
      history: Array.isArray(raw.history) ? raw.history.slice(0, HISTORY_LIMIT) : []
    }
  } catch {
    return { version: 1, instanceId, mods: {}, history: [] }
  }
}

export function writeManifest(root: string, manifest: InstanceManifest): void {
  const file = manifestPath(root)
  try {
    ensureDir(path.dirname(file))
    const tmp = `${file}.tmp`
    const value: InstanceManifest = {
      ...manifest,
      history: manifest.history.slice(0, HISTORY_LIMIT)
    }
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8')
    fs.renameSync(tmp, file)
  } catch {
    // A read-only instance folder must not break the operation.
  }
}

export function recordHistory(root: string, manifest: InstanceManifest, report: ModToolReport): void {
  writeManifest(root, { ...manifest, history: [report, ...manifest.history] })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
