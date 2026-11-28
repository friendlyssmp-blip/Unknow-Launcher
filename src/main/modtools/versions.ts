import semver from 'semver'
import { parseMcVersion } from '../../shared/mcVersion'
import type { Loader, ModMetadata } from '../../shared/types'

/**
 * Version handling for the mod tools. Minecraft targets range from "1.7.10"
 * to the calendar scheme ("26.3"), mods declare their own version in whatever
 * shape their loader uses, and dependency ranges are either Fabric semver or
 * Maven ranges. Everything below answers one of those three questions.
 */

const LOADER_TAGS: Record<Loader, string[]> = {
  vanilla: [],
  fabric: ['fabric'],
  legacyfabric: ['legacyfabric', 'legacy-fabric', 'fabric'],
  quilt: ['quilt', 'fabric'],
  forge: ['forge'],
  neoforge: ['neoforge']
}

/** Modrinth spells Legacy Fabric as "legacy-fabric". */
export function providerLoaderTag(loader: Loader): string {
  return loader === 'legacyfabric' ? 'legacy-fabric' : loader
}

/**
 * True when a mod published for `declared` runs on `target`.
 * "26.3" accepts 26.3 and 26.3.x; a patch declared on the mod side has to
 * match the target patch, and a two-part mod always accepts its patches.
 */
export function mcTargetMatches(target: string, declared: string): boolean {
  if (declared === '*' || declared.trim() === '') return true
  const left = parseMcVersion(target)
  const right = parseMcVersion(declared)
  if (!left || !right) return target.trim() === declared.trim()
  if (left.scheme !== right.scheme || left.major !== right.major || left.minor !== right.minor) return false
  // A target without a patch ("26.3") stands for the whole 26.3.x line.
  if (left.patch === 0) return true
  return right.patch === 0 || right.patch === left.patch
}

export function isMcCompatible(target: string, meta: ModMetadata): boolean {
  const range = meta.mcRange?.trim()
  if (range && range !== '*' && /[<>=~^]|[\[(]/.test(range)) return satisfiesRange(range, target)
  if (!meta.mcVersions.length) return false
  return meta.mcVersions.some((declared) => declared === '*' || mcTargetMatches(target, declared))
}

/** Quilt accepts Fabric mods; Forge and NeoForge never mix. */
export function loaderAccepts(loader: Loader, declared: string[]): boolean {
  if (!declared.length) return true
  if (loader === 'vanilla') return false
  const wanted = LOADER_TAGS[loader]
  return declared.some((entry) => wanted.includes(entry.toLowerCase()))
}

/** Game version and loader tags as published by the providers. */
export function fileMatchesTarget(
  gameVersions: string[],
  loaders: string[],
  mcVersion: string,
  loader: Loader
): boolean {
  const versionOk =
    gameVersions.length === 0 ||
    gameVersions.some((entry) => mcTargetMatches(mcVersion, entry) || mcVersion.startsWith(`${entry}.`))
  const loaderOk =
    loaders.length === 0 ||
    loader === 'vanilla' ||
    loaders.some((entry) => LOADER_TAGS[loader].includes(entry.toLowerCase()))
  return versionOk && loaderOk
}

/** Fabric ranges are semver, Forge/NeoForge use Maven brackets. */
export function satisfiesRange(range: string | undefined, version: string): boolean {
  const raw = range?.trim()
  if (!raw || raw === '*' || raw === '+' || raw === '(,)') return true
  try {
    if (/^[\[(]/.test(raw)) return mavenRange(raw, version)
    const coerced = semver.coerce(version, { loose: true })
    if (!coerced) return false
    const cleaned = raw.replace(/\s+/g, ' ').trim()
    if (semver.validRange(cleaned, { loose: true })) {
      return semver.satisfies(coerced, cleaned, { loose: true, includePrerelease: true })
    }
    // "1.20.x" and bare "1.20.1" appear in older metadata.
    if (/^[\dxX](\.[\dxX*]+)*$/.test(cleaned)) {
      return cleaned.split('.').every((part, index) => {
        if (part === '*' || part.toLowerCase() === 'x') return true
        return part === version.split('.')[index]
      })
    }
  } catch {
    // Unparseable ranges are treated as unsatisfied instead of guessing.
  }
  return false
}

function mavenRange(raw: string, version: string): boolean {
  const open = raw[0]
  const close = raw[raw.length - 1]
  const [low, high] = raw.slice(1, -1).split(',')
  if (high === undefined) return compareVersions(version, low.trim()) === 0
  if (low?.trim()) {
    const cmp = compareVersions(version, low.trim())
    if (open === '[' ? cmp < 0 : cmp <= 0) return false
  }
  if (high.trim()) {
    const cmp = compareVersions(version, high.trim())
    if (close === ']' ? cmp > 0 : cmp >= 0) return false
  }
  return true
}

/** Numeric comparison that survives "1.21.1+build.7" and "0.5.0-beta". */
export function compareVersions(a: string, b: string): number {
  const left = semver.coerce(a, { loose: true })
  const right = semver.coerce(b, { loose: true })
  if (left && right) {
    const delta = semver.compare(left, right)
    if (delta !== 0) return delta
  }
  return a.localeCompare(b, undefined, { numeric: true })
}

/** Release channel filter for "is there a newer build?". */
export function channelAllows(channel: 'release' | 'beta' | 'alpha', releaseType: string): boolean {
  const type = releaseType.toLowerCase()
  if (channel === 'release') return type === 'release'
  if (channel === 'beta') return type === 'release' || type === 'beta'
  return true
}
