/**
 * Minecraft moved from "1.21.x" to a calendar scheme ("26.1", "26.2.x") in 2026.
 * Loader metadata keeps using the old shapes, so every comparison goes through
 * these helpers instead of regexes that only understand "1.<minor>".
 */

export type McVersionScheme = 'legacy' | 'calendar'

export interface ParsedMcVersion {
  scheme: McVersionScheme
  /** 1 for "1.21.1", 26 for "26.1". */
  major: number
  minor: number
  patch: number
  /** Normalized "major.minor.patch", useful for ids and display. */
  key: string
}

const VERSION_PATTERN = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/

export function parseMcVersion(value: string | undefined | null): ParsedMcVersion | null {
  if (!value) return null
  const match = VERSION_PATTERN.exec(value.trim())
  if (!match) return null
  const major = Number(match[1])
  const minor = Number(match[2] ?? 0)
  const patch = Number(match[3] ?? 0)
  if (!Number.isFinite(major)) return null
  return {
    scheme: major === 1 ? 'legacy' : 'calendar',
    major,
    minor,
    patch,
    key: `${major}.${minor}.${patch}`
  }
}

/** Legacy "1.<minor>" number, or null for calendar versions. */
export function legacyMinor(mcVersion: string): number | null {
  const parsed = parseMcVersion(mcVersion)
  return parsed?.scheme === 'legacy' ? parsed.minor : null
}

/**
 * Compares every numeric segment, so NeoForge builds like 26.3.0.118 and
 * 26.3.0.76 order correctly (a 3-part comparison would tie and shuffle).
 */
export function compareMcVersions(a: string, b: string): number {
  const left = a.split(/[.+-]/).map(Number)
  const right = b.split(/[.+-]/).map(Number)
  if (left.some(Number.isNaN) || right.some(Number.isNaN)) {
    return a.localeCompare(b, undefined, { numeric: true })
  }
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index++) {
    const delta = (left[index] ?? 0) - (right[index] ?? 0)
    if (delta !== 0) return delta
  }
  return 0
}

/** Newest first, numeric so "26.10" sorts after "26.9". */
export function sortMcVersions<T extends string>(versions: T[]): T[] {
  return [...versions].sort((a, b) => compareMcVersions(b, a))
}

/**
 * Forge maven artifacts look like "1.21.1-52.0.0" for legacy versions. Newer
 * calendar releases may publish "26.1.0.5" directly, so the MC part is only a
 * prefix when the version does not already start with the full MC version.
 */
export function forgeArtifact(mcVersion: string, loaderVersion: string): string {
  return loaderVersion.startsWith(`${mcVersion}.`) ? loaderVersion : `${mcVersion}-${loaderVersion}`
}

/**
 * NeoForge drops the leading "1." and keeps major.minor: MC 1.21.1 → 21.1.x,
 * MC 26.1 → 26.1.x. Patch releases share the same loader line.
 */
export function neoForgePrefix(mcVersion: string): string | null {
  const parsed = parseMcVersion(mcVersion)
  if (!parsed) return null
  if (parsed.scheme === 'calendar') return `${parsed.major}.${parsed.minor}.`
  if (parsed.minor < 20 || (parsed.minor === 20 && parsed.patch < 2)) return null
  return `${parsed.minor}.${parsed.patch}.`
}
