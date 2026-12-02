import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { safeCodePath } from '../shared/instanceCode'

/**
 * Extracts a downloaded archive without ever writing outside its folder.
 *
 * `AdmZip.extractAllTo` follows whatever name each entry carries, so a crafted
 * `.zip` could write into the launcher folder or into `%APPDATA%`. Here every
 * entry is validated first: absolute paths, drive letters, `..`, symlinks,
 * Windows reserved names and oversized entries are refused before a byte is
 * written.
 */

export interface ExtractLimits {
  entries?: number
  entryBytes?: number
  totalBytes?: number
}

export const MAX_ARCHIVE_ENTRIES = 20_000
export const MAX_ARCHIVE_ENTRY_BYTES = 1024 * 1024 * 1024
export const MAX_ARCHIVE_TOTAL_BYTES = 4 * 1024 * 1024 * 1024

/** Junk that macOS adds to every archive and that should never be imported. */
function junk(name: string): boolean {
  return name === '__MACOSX' || name.startsWith('__MACOSX/') || name.endsWith('.DS_Store')
}

function isSymlink(entry: AdmZip.IZipEntry): boolean {
  const attr = (entry as unknown as { attr?: number }).attr ?? 0
  return ((attr >>> 16) & 0xf000) === 0xa000
}

export interface ExtractResult {
  files: number
  bytes: number
}

export function extractArchive(
  archivePath: string,
  targetDir: string,
  limits: ExtractLimits = {}
): ExtractResult {
  const maxEntries = limits.entries ?? MAX_ARCHIVE_ENTRIES
  const maxEntryBytes = limits.entryBytes ?? MAX_ARCHIVE_ENTRY_BYTES
  const maxTotalBytes = limits.totalBytes ?? MAX_ARCHIVE_TOTAL_BYTES
  const base = path.resolve(targetDir)
  fs.mkdirSync(base, { recursive: true })

  let zip: AdmZip
  try {
    zip = new AdmZip(archivePath)
  } catch {
    throw new Error('This archive could not be opened. It may be corrupt or not a .zip file.')
  }
  const entries = zip.getEntries()
  if (entries.length > maxEntries) {
    throw new Error(`This archive has ${entries.length} entries; the limit is ${maxEntries}.`)
  }

  let files = 0
  let bytes = 0
  for (const entry of entries) {
    if (junk(entry.entryName)) continue
    if (isSymlink(entry)) {
      throw new Error(`This archive contains a symlink (${entry.entryName.slice(0, 80)}), which is refused.`)
    }
    const relative = safeCodePath(entry.entryName)
    if (!relative) {
      throw new Error(`This archive contains an unsafe path: ${entry.entryName.slice(0, 80)}`)
    }
    const destination = path.resolve(base, relative)
    if (destination !== base && !destination.startsWith(base + path.sep)) {
      throw new Error(`This archive tries to write outside its folder: ${entry.entryName.slice(0, 80)}`)
    }
    if (entry.isDirectory) {
      fs.mkdirSync(destination, { recursive: true })
      continue
    }
    const size = Number(entry.header.size) || 0
    if (size > maxEntryBytes) {
      throw new Error(`${relative} is larger than ${Math.round(maxEntryBytes / 1024 / 1024)} MB.`)
    }
    bytes += size
    if (bytes > maxTotalBytes) {
      throw new Error('This archive is larger than the 4 GB import limit.')
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    try {
      fs.writeFileSync(destination, entry.getData())
    } catch {
      throw new Error(`Could not write ${relative} while extracting the archive.`)
    }
    files += 1
  }
  return { files, bytes }
}
