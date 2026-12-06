import fs from 'node:fs'
import path from 'node:path'
import type { ModFileInfo, ModSource } from '../../shared/types'
import { mainLog } from '../logger'
import { ensureDir } from '../paths'
import { confirmedSource } from './identity'
import { parseTolerantJson } from './json'

/**
 * What the launcher installed in one instance, kept next to the manifest.
 *
 * `instance.json` is rewritten wholesale from the store, so a source learned
 * during a scan could be lost with the next write of that file. This index is
 * the small record the mod tools own: for each jar, its bytes (SHA-1, SHA-512,
 * size) and the provider source a hash confirmed. A source is only reused for
 * a jar whose SHA-1 still matches, so a replaced file can never inherit the
 * identity of the mod it replaced.
 *
 * The file is written to a temporary name and renamed, so a crash leaves the
 * previous index intact instead of half a file. A corrupt, older or foreign
 * index is ignored, never a reason to fail a scan.
 */

export interface IndexedMod {
  size: number
  sha1?: string
  sha512?: string
  murmur2?: number
  modId?: string
  version?: string
  /** Only sources confirmed by a hash are stored. */
  source?: ModSource
  savedAt: number
}

export interface InstalledIndex {
  version: 1
  instanceId: string
  mods: Record<string, IndexedMod>
}

export function installedIndexPath(root: string): string {
  return path.join(root, '.unknow', 'installed.json')
}

export function emptyIndex(instanceId: string): InstalledIndex {
  return { version: 1, instanceId, mods: {} }
}

export function readInstalledIndex(root: string, instanceId: string): InstalledIndex {
  try {
    const text = fs.readFileSync(installedIndexPath(root), 'utf-8')
    const parsed = parseTolerantJson(text)
    if (!isRecord(parsed) || parsed.instanceId !== instanceId || !isRecord(parsed.mods)) {
      return emptyIndex(instanceId)
    }
    const mods: Record<string, IndexedMod> = {}
    for (const [relPath, value] of Object.entries(parsed.mods)) {
      const entry = readEntry(value)
      if (entry) mods[relPath] = entry
    }
    return { version: 1, instanceId, mods }
  } catch {
    return emptyIndex(instanceId)
  }
}

export function writeInstalledIndex(root: string, index: InstalledIndex): void {
  const file = installedIndexPath(root)
  try {
    const text = JSON.stringify(index, null, 2)
    try {
      // Nothing changed: rewriting the file on every scan is pure disk churn.
      if (fs.readFileSync(file, 'utf-8') === text) return
    } catch {
      // The first write.
    }
    ensureDir(path.dirname(file))
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, text, 'utf-8')
    fs.renameSync(tmp, file)
  } catch (error) {
    // A read-only instance folder must not break the scan.
    mainLog.warn('Could not write the installed mod index', error)
  }
}

/** The index of the folder as it is now; files that are gone are pruned. */
export function installedIndexFrom(instanceId: string, files: ModFileInfo[]): InstalledIndex {
  const mods: Record<string, IndexedMod> = {}
  const savedAt = Date.now()
  for (const file of files) {
    mods[file.relPath] = {
      size: file.sizeBytes,
      sha1: file.hashes?.sha1,
      sha512: file.hashes?.sha512,
      murmur2: file.hashes?.murmur2,
      modId: file.meta.modId,
      version: file.meta.version,
      source: confirmedSource(file.source),
      savedAt
    }
  }
  return { version: 1, instanceId, mods }
}

/**
 * Reuses the source a previous scan confirmed, but only for the exact same
 * bytes: a file replaced by hand must never inherit the old identity, and a
 * name-matched source was never stored in the first place.
 */
export function sourceFromIndex(index: InstalledIndex, file: ModFileInfo): ModSource | undefined {
  if (file.source) return undefined
  const entry = index.mods[file.relPath]
  const sha1 = file.hashes?.sha1?.trim().toLowerCase()
  if (!entry?.source || !entry.sha1 || !sha1) return undefined
  if (entry.sha1.trim().toLowerCase() !== sha1) return undefined
  return confirmedSource(entry.source)
}

function readEntry(value: unknown): IndexedMod | null {
  if (!isRecord(value)) return null
  if (typeof value.size !== 'number' || !Number.isFinite(value.size) || value.size < 0) return null
  return {
    size: value.size,
    sha1: optionalString(value.sha1),
    sha512: optionalString(value.sha512),
    murmur2: typeof value.murmur2 === 'number' ? value.murmur2 : undefined,
    modId: optionalString(value.modId),
    version: optionalString(value.version),
    source: readSource(value.source),
    savedAt: typeof value.savedAt === 'number' ? value.savedAt : 0
  }
}

function readSource(value: unknown): ModSource | undefined {
  if (!isRecord(value)) return undefined
  if (value.provider !== 'curseforge' && value.provider !== 'modrinth') return undefined
  if (typeof value.projectId !== 'string' || !value.projectId) return undefined
  if (value.confidence !== 'hash') return undefined
  return {
    provider: value.provider,
    projectId: value.projectId,
    versionId: optionalString(value.versionId),
    name: optionalString(value.name),
    confidence: 'hash',
    note: optionalString(value.note)
  }
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
