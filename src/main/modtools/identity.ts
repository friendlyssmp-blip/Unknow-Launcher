import type { ModFileInfo, ModSource } from '../../shared/types'

/**
 * One answer to "which mod is this file?", shared by the scan, the plans and
 * the installed index, so they can never disagree.
 *
 * Identity only comes from evidence the jar itself carries:
 * - the mod id it declares in its manifest;
 * - the provider project, but only when a hash matched it (a name search is
 *   an approximation, so it never decides merges, replacements or removals);
 * - the SHA-1/SHA-512 of the file, which proves two jars are identical.
 *
 * A file name is not identity: `entity_model_features`,
 * `entity_sound_features` and `entity_texture_features` all start with
 * `entity`, and inventing `entity` as their mod id made three different mods
 * look like copies of one. A jar with no evidence keeps a key of its own, so
 * it is never merged with anything.
 */

export type IdentityEvidence = 'mod-id' | 'project' | 'bytes' | 'unknown'

export interface ModIdentity {
  /** Declared mod id, lowercased, when the manifest has one. */
  modId?: string
  /** Grouping key: `m:<id>`, `p:<provider>:<project>`, `h:<hash>` or `u:<file>`. */
  key: string
  evidence: IdentityEvidence
  /** Loader tags the jar declares, for the technical detail. */
  loaders: string[]
}

/** A provider match is identity only when a hash produced it. */
export function confirmedSource(source?: ModSource): ModSource | undefined {
  if (!source || source.confidence !== 'hash' || !source.projectId) return undefined
  return source
}

export type IdentifiableFile = Pick<ModFileInfo, 'fileName' | 'sizeBytes' | 'meta' | 'hashes' | 'source'>

/** Every key under which one file is known; two copies share one of them. */
export function identityKeys(file: IdentifiableFile): string[] {
  const keys: string[] = []
  const modId = file.meta?.modId?.trim().toLowerCase()
  if (modId) keys.push(`m:${modId}`)
  const source = confirmedSource(file.source)
  if (source) keys.push(`p:${source.provider}:${source.projectId}`)
  const sha1 = file.hashes?.sha1?.trim().toLowerCase()
  const sha512 = file.hashes?.sha512?.trim().toLowerCase()
  if (sha1) keys.push(`h:${sha1}`)
  else if (sha512) keys.push(`h:${sha512}`)
  // No evidence: a key only this file has, so nothing is guessed.
  if (!keys.length) keys.push(`u:${file.fileName.toLowerCase()}`)
  return keys
}

/** The key the file is grouped under: id, then project, then bytes. */
export function identityOf(file: IdentifiableFile): ModIdentity {
  const modId = file.meta?.modId?.trim().toLowerCase() || undefined
  const loaders = [...new Set((file.meta?.loaders ?? []).map((loader) => loader.toLowerCase()))].sort()
  if (modId) return { modId, loaders, key: `m:${modId}`, evidence: 'mod-id' }
  const source = confirmedSource(file.source)
  if (source) {
    return { modId, loaders, key: `p:${source.provider}:${source.projectId}`, evidence: 'project' }
  }
  const sha1 = file.hashes?.sha1?.trim().toLowerCase()
  if (sha1) return { modId, loaders, key: `h:${sha1}`, evidence: 'bytes' }
  const sha512 = file.hashes?.sha512?.trim().toLowerCase()
  if (sha512) return { modId, loaders, key: `h:${sha512}`, evidence: 'bytes' }
  return { modId, loaders, key: `u:${file.fileName.toLowerCase()}`, evidence: 'unknown' }
}

/** True when the two files provably are the same mod. */
export function sameMod(a: IdentifiableFile, b: IdentifiableFile): boolean {
  const keys = new Set(identityKeys(a))
  return identityKeys(b).some((key) => keys.has(key))
}
