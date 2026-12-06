/**
 * A mod name is never a Minecraft version and never a placeholder. Forge ships
 * `displayNameVersion = "${file.jarVersion}"` in many jars, and the fallbacks
 * used to end up showing `1.20.1` as the name of a mod.
 */

const MC_VERSION = /^\d+(\.\d+){1,3}([-+][0-9a-z.-]+)?$/i
const PLACEHOLDER = /^\$\{|^%[A-Za-z_]+%$|\{\{/

export function usableName(value: string | undefined | null): string | undefined {
  const clean = value?.trim()
  if (!clean) return undefined
  if (PLACEHOLDER.test(clean)) return undefined
  if (MC_VERSION.test(clean)) return undefined
  if (clean.length > 80) return undefined
  return clean
}

/** `sodium-fabric-0.5.8+build.1.jar` → `sodium`; the last resort for a name. */
const VERSION_SUFFIX = /[-_+ .]?v?\d[\w.+-]*$/i

export function fileNameLabel(fileName: string): string {
  const base = fileName.replace(/\.disabled$/i, '').replace(/\.(jar|zip)$/i, '')
  const trimmed = base.replace(VERSION_SUFFIX, '')
  return usableName(trimmed) ?? usableName(base) ?? base
}
