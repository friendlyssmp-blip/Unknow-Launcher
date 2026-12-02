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
  /** Files written by this call, removed again if a later entry fails. */
  const written: string[] = []
  /** Case-folded destinations: Windows and macOS cannot hold both spellings. */
  const seen = new Set<string>()

  try {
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
      // `Mods/A.jar` and `mods/a.jar` are one file on Windows and on macOS. The
      // second entry used to overwrite the first without a word.
      const key = destination.toLowerCase()
      if (seen.has(key)) {
        throw new Error(
          `This archive lists ${relative} twice (or twice with a different letter case), which cannot be extracted safely.`
        )
      }
      seen.add(key)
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
        const data = entry.getData()
        // A header can claim a small size and still expand: the real bytes
        // decide, so a forged entry cannot fill the disk.
        if (data.length > maxEntryBytes || bytes - size + data.length > maxTotalBytes) {
          throw new Error(`${relative} is larger than its header claims.`)
        }
        // Written through a temp file: a write that dies halfway never leaves
        // a truncated file that looks complete.
        const temp = `${destination}.unknow-part`
        fs.writeFileSync(temp, data)
        fs.renameSync(temp, destination)
        written.push(destination)
      } catch (error) {
        if (error instanceof Error && /larger than its header claims/.test(error.message)) throw error
        throw new Error(`Could not write ${relative} while extracting the archive.`)
      }
      files += 1
    }
  } catch (error) {
    // Half an extraction is worse than none: the import used to leave the
    // files written before the bad entry behind in the target folder.
    for (const file of written) {
      try {
        fs.rmSync(file, { force: true })
      } catch {
        // A locked leftover is reported by the caller's own error.
      }
    }
    throw error
  }
  return { files, bytes }
}
