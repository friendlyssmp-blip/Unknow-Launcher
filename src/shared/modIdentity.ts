/**
 * Duplicate detection for installed mods.
 *
 * A duplicate is the same mod twice, and a mod is only the same mod when its
 * declared id matches exactly (fabric.mod.json, quilt.mod.json, mods.toml or
 * mcmod.info), or when both files resolve to the same provider project id.
 * Names are never compared: Entity Texture Features and Entity Model Features
 * are different mods, and so are Sodium and Sodium Extra. Prefix matching,
 * dice coefficients and "looks similar" heuristics are what delete a user's
 * mods, so they are not used anywhere here.
 */

export interface ModIdentityEntry {
  /** Path inside the instance; unique. */
  relPath: string
  /** Exact id declared inside the jar, when the jar declares one. */
  modId?: string
  /** Exact provider project id, when the file is known to a provider. */
  projectId?: string
  provider?: string
  /** Visible name, only for the preview. */
  name?: string
  /** Version string, used to pick which copy stays. */
  version?: string
  installedAt?: number
  /** False when the copy cannot run on this instance's version or loader. */
  compatible?: boolean
}

export interface DuplicateGroup {
  /** Why these files are the same mod; shown in the preview. */
  reason: 'mod-id' | 'project-id'
  modId?: string
  projectId?: string
  /** The copy that stays. */
  keep: ModIdentityEntry
  /** The copies that go to the backup folder. */
  remove: ModIdentityEntry[]
}

export interface DuplicatePlan {
  groups: DuplicateGroup[]
  /** Every file that would be removed, flattened for the caller. */
  remove: ModIdentityEntry[]
}

function compareVersionsDesc(a: string, b: string): number {
  const split = (value: string): (number | string)[] =>
    value
      .split(/[.\-+_]/)
      .filter(Boolean)
      .map((part) => (/^\d+$/.test(part) ? Number(part) : part))
  const left = split(a)
  const right = split(b)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index++) {
    const one = left[index]
    const two = right[index]
    if (one === two) continue
    if (one === undefined) return -1
    if (two === undefined) return 1
    if (typeof one === 'number' && typeof two === 'number') return two - one
    return String(two).localeCompare(String(one), undefined, { numeric: true })
  }
  return 0
}

/**
 * Picks the copy to keep: a compatible build first, then the newest version,
 * then the most recently installed file. Ties keep the first in path order so
 * the choice is stable between runs.
 */
export function chooseKeeper(entries: ModIdentityEntry[]): ModIdentityEntry {
  return [...entries].sort((a, b) => {
    if (Boolean(a.compatible) !== Boolean(b.compatible)) return a.compatible ? -1 : 1
    const byVersion = compareVersionsDesc(a.version ?? '', b.version ?? '')
    if (byVersion !== 0) return byVersion
    const byTime = (b.installedAt ?? 0) - (a.installedAt ?? 0)
    if (byTime !== 0) return byTime
    return a.relPath.localeCompare(b.relPath)
  })[0]
}

/**
 * Groups identical mods. Entries without a mod id and without a project id
 * are left alone: there is no honest way to call them duplicates.
 */
export function planDuplicateRemoval(entries: ModIdentityEntry[]): DuplicatePlan {
  const byModId = new Map<string, ModIdentityEntry[]>()
  const byProject = new Map<string, ModIdentityEntry[]>()
  for (const entry of entries) {
    const id = entry.modId?.trim()
    if (id) {
      const list = byModId.get(id) ?? []
      list.push(entry)
      byModId.set(id, list)
    }
    const project = entry.projectId?.trim()
    if (project) {
      const key = `${entry.provider ?? ''}:${project}`
      const list = byProject.get(key) ?? []
      list.push(entry)
      byProject.set(key, list)
    }
  }

  const groups: DuplicateGroup[] = []
  const handled = new Set<string>()
  for (const [modId, list] of byModId) {
    if (list.length < 2) continue
    const keep = chooseKeeper(list)
    const remove = list.filter((entry) => entry.relPath !== keep.relPath)
    if (!remove.length) continue
    for (const entry of list) handled.add(entry.relPath)
    groups.push({ reason: 'mod-id', modId, keep, remove })
  }

  // Same exact project id but different jar ids: still the same mod file
  // installed twice (an old version next to a new one).
  for (const [key, list] of byProject) {
    const pending = list.filter((entry) => !handled.has(entry.relPath))
    if (pending.length < 2) continue
    const keep = chooseKeeper(pending)
    const remove = pending.filter((entry) => entry.relPath !== keep.relPath)
    if (!remove.length) continue
    groups.push({ reason: 'project-id', projectId: key.split(':').slice(1).join(':'), keep, remove })
  }

  return { groups, remove: groups.flatMap((group) => group.remove) }
}

/* --------------------------- provider identity ---------------------------- */

/** The same project on both providers, once either side is known. */
export interface ProviderIds {
  modrinth?: string
  curseforge?: string
}

/** Adds one provider id without dropping the other one. */
export function mergeProviderIds(
  existing: ProviderIds | undefined,
  provider: 'modrinth' | 'curseforge',
  projectId: string
): ProviderIds {
  return { ...(existing ?? {}), [provider]: projectId }
}

/**
 * True when the project is installed under either provider's id. Project ids
 * are the only cross-provider identity; names and slugs are never compared.
 */
export function installedByProviderIds(
  items: { projectIds?: ProviderIds }[],
  provider: 'modrinth' | 'curseforge',
  projectId: string
): boolean {
  return items.some((item) => item.projectIds?.[provider] === projectId)
}
