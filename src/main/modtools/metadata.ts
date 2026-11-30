import fs from 'node:fs'
import type { Loader, ModMetadata } from '../../shared/types'
import { parseJar, fallbackByFileName, versionFromFileName, type ParsedJar } from './jar'
import { storeIcon } from './iconCache'

/**
 * One normalized view of the metadata every loader ships in its own format.
 *
 * The jar is opened as a zip and never extracted: the icon, when declared, is
 * decoded once, shrunk and served through the launcher protocol. An instance
 * with 70 mods used to send almost 2 MB of base64 on every scan.
 */

export interface ParsedModFile {
  meta: ModMetadata
  iconUrl?: string
  broken?: string
}

export { fallbackByFileName, versionFromFileName }

/** Reads a jar and caches its icon; the scan worker uses `parseJar` instead. */
export function parseModFile(filePath: string, loader: Loader): ParsedModFile {
  const parsed: ParsedJar = parseJar(filePath, loader)
  const iconUrl = parsed.icon ? storeIcon(parsed.icon.bytes) : undefined
  return { meta: parsed.meta, iconUrl, broken: parsed.broken }
}

/** File stats kept next to the parsed metadata by the scanner. */
export function readModFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size
  } catch {
    return 0
  }
}
