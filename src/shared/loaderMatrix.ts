import type { Loader } from './types'

/**
 * Which mod loaders can actually run one Minecraft version. The UI disables the
 * ones with no builds and only suggests loaders that exist, so a version like
 * 1.2.3 never recommends Quilt or NeoForge.
 */

export interface LoaderAvailability {
  loader: Loader
  label: string
  available: boolean
  /** Fabric builds served by Legacy Fabric for old versions. */
  legacy?: boolean
  /** One short, human reason shown in the tooltip. */
  note: string
}

export type LoaderMatrix = Record<Loader, LoaderAvailability>

const LABELS: Record<Loader, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  legacyfabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt'
}

function parseMc(mcVersion: string): { major: number; minor: number } | null {
  const match = /^(\d+)\.(\d+)/.exec(mcVersion.trim())
  if (!match) return null
  return { major: Number(match[1]), minor: Number(match[2]) }
}

/** NeoForge starts at 1.20.1; the calendar scheme (26.x) is always new enough. */
export function neoForgeCanExist(mcVersion: string): boolean {
  const parsed = parseMc(mcVersion)
  if (!parsed) return false
  if (parsed.major >= 26) return true
  if (parsed.major !== 1) return false
  const patch = Number(mcVersion.split('.')[2] ?? 0)
  return parsed.minor > 20 || (parsed.minor === 20 && patch >= 1)
}

/** Quilt starts at 1.14. */
export function quiltCanExist(mcVersion: string): boolean {
  const parsed = parseMc(mcVersion)
  if (!parsed) return false
  if (parsed.major >= 26) return true
  if (parsed.major !== 1) return false
  return parsed.minor >= 14
}

/** Forge 1.5.2 and older patch the Minecraft jar; this launcher does not. */
export function forgeNeedsJarPatch(mcVersion: string): boolean {
  const parsed = parseMc(mcVersion)
  return Boolean(parsed && parsed.major === 1 && parsed.minor < 6)
}

/** Legacy Fabric covers 1.3 through 1.13.2. */
export function legacyFabricEra(mcVersion: string): boolean {
  const parsed = parseMc(mcVersion)
  if (!parsed || parsed.major !== 1) return false
  if (parsed.minor >= 14) return false
  return parsed.minor > 3 || (parsed.minor === 3 && Number(mcVersion.split('.')[2] ?? 0) >= 1)
}

/**
 * Builds the matrix from real build counts (0 means the API returned nothing).
 * Vanilla always works, since Mojang ships every version.
 */
export function buildLoaderMatrix(mcVersion: string, counts: Partial<Record<Loader, number>>): LoaderMatrix {
  const fabricCount = counts.fabric ?? 0
  const legacyCount = counts.legacyfabric ?? 0
  const fabricUsesLegacy = fabricCount === 0 && legacyCount > 0
  const quilt = quiltCanExist(mcVersion) ? counts.quilt ?? 0 : 0
  const forge = forgeNeedsJarPatch(mcVersion) ? 0 : counts.forge ?? 0
  const neoCanExist = neoForgeCanExist(mcVersion)
  const neo = neoCanExist ? counts.neoforge ?? 0 : 0

  return {
    vanilla: { loader: 'vanilla', label: LABELS.vanilla, available: true, note: 'Always available.' },
    fabric: {
      loader: 'fabric',
      label: LABELS.fabric,
      available: fabricCount > 0 || legacyCount > 0,
      legacy: fabricUsesLegacy,
      note:
        fabricCount > 0 || legacyCount > 0
          ? 'Fabric builds are available.'
          : 'Fabric has no builds for this Minecraft version.'
    },
    legacyfabric: {
      loader: 'legacyfabric',
      label: LABELS.fabric,
      available: legacyCount > 0,
      legacy: true,
      note: legacyCount > 0 ? 'Fabric builds are available.' : 'Fabric has no builds for this version.'
    },
    quilt: {
      loader: 'quilt',
      label: LABELS.quilt,
      available: quilt > 0,
      note: !quiltCanExist(mcVersion)
        ? `Not available for ${mcVersion}`
        : quilt > 0
          ? 'Quilt builds are available.'
          : 'Quilt has no builds for this Minecraft version.'
    },
    forge: {
      loader: 'forge',
      label: LABELS.forge,
      available: forge > 0,
      note: forgeNeedsJarPatch(mcVersion)
        ? `Not available for ${mcVersion}: Forge 1.5.2 and older patch the game jar.`
        : forge > 0
          ? 'Forge builds are available.'
          : 'Forge has no builds for this Minecraft version.'
    },
    neoforge: {
      loader: 'neoforge',
      label: LABELS.neoforge,
      available: neo > 0,
      note: !neoCanExist
        ? `Not available for ${mcVersion}`
        : neo > 0
          ? 'NeoForge builds are available.'
          : 'NeoForge has no builds for this Minecraft version.'
    }
  }
}

/** Deduplicated list of loaders that can run this version, best first. */
export function suggestedLoaders(matrix: LoaderMatrix): Loader[] {
  const order: Loader[] = ['fabric', 'forge', 'neoforge', 'quilt', 'vanilla']
  const valid = order.filter((loader) => matrix[loader]?.available)
  return valid.length ? valid : ['vanilla']
}

export function suggestionLabel(loaders: Loader[]): string {
  if (!loaders.length) return 'another Minecraft version'
  if (loaders.length === 1) return LABELS[loaders[0]] ?? loaders[0]
  return `${loaders.slice(0, -1).map((loader) => LABELS[loader] ?? loader).join(', ')} or ${LABELS[loaders.at(-1)!] ?? loaders.at(-1)}`
}
