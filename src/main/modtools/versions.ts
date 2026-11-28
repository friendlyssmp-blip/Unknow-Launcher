import semver from 'semver'
import { parseMcVersion } from '../../shared/mcVersion'
import type { Loader, ModCompatibility, ModMetadata } from '../../shared/types'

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

export interface McCompatibility {
  verdict: ModCompatibility
  /** Human readable sentence for the row and the technical detail. */
  detail: string
  evidence: 'range' | 'listed' | 'api' | 'none'
}

/**
 * Decides whether a mod supports the instance's Minecraft version using the
 * evidence it actually ships. A range that cannot be parsed is "unknown", not
 * "incompatible": guessing was what marked every Fabric mod as broken.
 */
export function mcCompatibility(target: string, meta: ModMetadata): McCompatibility {
  const range = meta.mcRange?.trim()
  if (range && range !== '*' && range !== '+' && range !== '(,)') {
    const parsed = rangeVerdict(range, target)
    if (parsed.verdict === 'compatible') {
      return { verdict: 'compatible', detail: `Declares ${range}, which includes ${target}.`, evidence: 'range' }
    }
    if (parsed.verdict === 'incompatible') {
      return { verdict: 'incompatible', detail: `Declares ${range}, which excludes ${target}.`, evidence: 'range' }
    }
    return { verdict: 'unknown', detail: `The declared range "${range}" could not be read.`, evidence: 'range' }
  }
  if (meta.mcVersions.length) {
    if (meta.mcVersions.some((declared) => declared === '*' || mcTargetMatches(target, declared))) {
      return {
        verdict: 'compatible',
        detail: `Lists Minecraft ${meta.mcVersions.slice(0, 4).join(', ') || target}.`,
        evidence: 'listed'
      }
    }
    return {
      verdict: 'incompatible',
      detail: `Lists only Minecraft ${meta.mcVersions.slice(0, 4).join(', ')}.`,
      evidence: 'listed'
    }
  }
  return { verdict: 'unknown', detail: 'The jar does not declare a Minecraft version.', evidence: 'none' }
}

/** Boolean form used where a candidate build must not be rejected on a guess. */
export function isMcCompatible(target: string, meta: ModMetadata): boolean {
  return mcCompatibility(target, meta).verdict !== 'incompatible'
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

export interface RangeVerdict {
  verdict: ModCompatibility
  /** Parsed comparator list, useful for the technical detail. */
  normalized?: string
}

/**
 * Fabric ranges are semver with a few quirks that `semver.validRange` rejects
 * outright: `>=26.3- <26.4-` (the trailing dash is an open prerelease) and
 * `>=26.3-beta.2` (two-part version plus prerelease). Forge/NeoForge use Maven
 * brackets. Anything else is reported as unknown instead of guessed.
 */
export function rangeVerdict(range: string | undefined, version: string): RangeVerdict {
  const raw = range?.trim()
  if (!raw || raw === '*' || raw === '+' || raw === '(,)') return { verdict: 'compatible' }
  try {
    if (/^[[(]/.test(raw)) return { verdict: mavenRange(raw, version) ? 'compatible' : 'incompatible' }
    const normalized = normalizeFabricRange(raw)
    if (normalized && semver.validRange(normalized, { loose: true })) {
      const coerced = semver.coerce(version, { loose: true })
      if (!coerced) return { verdict: 'unknown' }
      const ok = semver.satisfies(coerced, normalized, { loose: true, includePrerelease: true })
      return { verdict: ok ? 'compatible' : 'incompatible', normalized }
    }
    // "1.20.x" and bare "1.20.1" appear in older metadata.
    if (/^[\dxX]([.\dxX*]+)*$/.test(raw)) {
      const ok = raw.split('.').every((part, index) => {
        if (part === '*' || part.toLowerCase() === 'x') return true
        return part === version.split('.')[index]
      })
      return { verdict: ok ? 'compatible' : 'incompatible', normalized: raw }
    }
  } catch {
    // Unparseable ranges stay unknown; callers never delete on a guess.
  }
  return { verdict: 'unknown' }
}

/** Kept for the resolver, which only needs a yes/no answer. */
export function satisfiesRange(range: string | undefined, version: string): boolean {
  return rangeVerdict(range, version).verdict === 'compatible'
}

/**
 * Turns `>=26.3- <26.4-` into `>=26.3.0-0 <26.4.0-0` and pads two-part
 * versions, so the semver engine can evaluate the range the mod really means.
 */
function normalizeFabricRange(raw: string): string | null {
  const tokens = raw.replace(/,/g, ' ').split(/\s+/).filter(Boolean)
  if (!tokens.length) return null
  const parts: string[] = []
  for (const token of tokens) {
    const match = /^(>=|<=|>|<|=|~|\^)?\s*(.+)$/.exec(token)
    if (!match) return null
    const operator = match[1] ?? ''
    const value = normalizeVersionToken(match[2])
    if (!value) return null
    parts.push(`${operator}${value}`)
  }
  return parts.join(' ')
}

function normalizeVersionToken(token: string): string | null {
  let value = token.trim().replace(/^v/i, '')
  if (!value) return null
  // The naked dash in `26.3-` is the lowest possible prerelease.
  let prerelease: string | undefined
  const dash = value.indexOf('-')
  if (dash >= 0) {
    prerelease = value.slice(dash + 1)
    value = value.slice(0, dash)
  }
  if (!/^\d+(\.\d+)*$/.test(value)) return null
  // Two-part versions ('26.3') mean the whole patch line.
  const numbers = value.split('.')
  while (numbers.length < 3) numbers.push('0')
  const base = numbers.slice(0, 3).join('.')
  if (prerelease === '') return `${base}-0`
  if (prerelease && !/^[0-9A-Za-z.-]+$/.test(prerelease)) return null
  return prerelease ? `${base}-${prerelease}` : base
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
