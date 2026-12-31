import type { Loader } from './types'

/**
 * Fabric API (or Legacy Fabric API on old versions) is a required part of a
 * Fabric instance: mods declare it as a dependency. These helpers are shared
 * by the main process and the UI so the same jar is protected everywhere.
 */
export interface FabricApiCandidate {
  modId?: string
  name?: string
  fileName?: string
  relPath?: string
  projectId?: string
  projectIds?: { modrinth?: string; curseforge?: string }
  key?: string
}

const FABRIC_API_PROJECT_IDS = new Set(['PZ1pGVkD', '306612'])
// Matches fabric-api-*.jar, legacy-fabric-api-*.jar and the .disabled variants.
const FABRIC_API_FILE = /(^|[\\/])(legacy-)?fabric[-_ ]?api([-_.]|$)/i

export function isFabricApiIdentity(candidate: FabricApiCandidate | null | undefined): boolean {
  if (!candidate) return false
  const modId = (candidate.modId ?? '').toLowerCase()
  if (modId === 'fabric-api' || modId === 'legacy-fabric-api') return true
  const name = (candidate.name ?? '').trim().toLowerCase()
  if (name === 'fabric api' || name === 'legacy fabric api') return true
  const file = candidate.fileName ?? candidate.relPath ?? ''
  if (FABRIC_API_FILE.test(file)) return true
  const path = candidate.relPath ?? ''
  if (path && FABRIC_API_FILE.test(path)) return true
  const id = candidate.projectId ?? ''
  if (FABRIC_API_PROJECT_IDS.has(id)) return true
  if (candidate.projectIds?.modrinth && FABRIC_API_PROJECT_IDS.has(candidate.projectIds.modrinth)) return true
  if (candidate.projectIds?.curseforge && FABRIC_API_PROJECT_IDS.has(candidate.projectIds.curseforge)) return true
  const key = candidate.key ?? ''
  if (key.includes('PZ1pGVkD') || key.includes('306612')) return true
  return false
}

export function isFabricFamily(loader: Loader | string | undefined | null): boolean {
  return loader === 'fabric' || loader === 'legacyfabric' || loader === 'quilt'
}

export const FABRIC_API_LOCKED_MESSAGE =
  'Fabric API is required for Fabric and cannot be removed or disabled.'
