import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { Worker } from 'node:worker_threads'
import type { InstalledContent } from '../../shared/types'
import { BACKUPS_DIR, ensureDir } from '../paths'
import { mainLog } from '../logger'

/**
 * File safety for every mod tools operation: snapshots, the instance trash and
 * the journal that makes Undo possible. Nothing is ever deleted outright.
 */

export const TRASH_DIR = '.unknow-trash'
export const JOURNAL_DIR = '.unknow-journal'

export function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
}

/** Every touched path must resolve inside the instance folder. */
export function safeRel(root: string, relPath: string): string {
  const base = path.resolve(root)
  const resolved = path.resolve(base, relPath)
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('Refusing to touch a file outside the instance folder.')
  }
  return resolved
}

export function snapshotPrefix(instanceName: string): string {
  return `${sanitizeFileName(instanceName)}-mods-`
}

/**
 * Zips the mods folder plus the instance manifest. Located in the shared
 * backups folder so the existing "delete backups with the instance" flow and
 * the backups list already know about it.
 */
/** The worker that zips the folder, so a 100 MB snapshot no longer freezes
 * the window for fifteen seconds. */
function scanWorkerFile(): string | null {
  if (typeof __dirname !== 'string') return null
  const candidates = [
    path.join(__dirname, 'modtools', 'scanWorker.js'),
    path.join(__dirname, 'scanWorker.js')
  ]
  return candidates.find((entry) => fs.existsSync(entry)) ?? null
}

function writeSnapshotInWorker(
  modsDir: string,
  target: string,
  extras: { path: string; folder: string }[]
): Promise<boolean> {
  const file = scanWorkerFile()
  if (!file) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    let worker: Worker | null = null
    const settle = (ok: boolean): void => {
      void worker?.terminate().catch(() => undefined)
      resolve(ok)
    }
    try {
      worker = new Worker(file)
    } catch (error) {
      mainLog.warn('The snapshot worker could not start; zipping in the main process', error)
      resolve(false)
      return
    }
    worker.on('message', (message: { type?: string }) => {
      if (message.type === 'snapshot-done') settle(true)
      if (message.type === 'error') {
        mainLog.warn('The snapshot worker failed; zipping in the main process')
        settle(false)
      }
    })
    worker.on('error', (error) => {
      mainLog.warn('The snapshot worker crashed; zipping in the main process', error)
      settle(false)
    })
    worker.on('exit', () => settle(fs.existsSync(target)))
    worker.postMessage({ id: 1, op: 'snapshot', modsDir, target, extras })
  })
}

export async function snapshotMods(
  instanceName: string,
  root: string,
  keep: number
): Promise<string | null> {
  const modsDir = path.join(root, 'mods')
  if (!fs.existsSync(modsDir)) return null
  try {
    ensureDir(BACKUPS_DIR)
    const prefix = snapshotPrefix(instanceName)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const target = path.join(BACKUPS_DIR, `${prefix}${stamp}.zip`)
    const extras: { path: string; folder: string }[] = []
    for (const extra of ['instance.json', path.join('.unknow', 'manifest.json')]) {
      const full = path.join(root, extra)
      if (!fs.existsSync(full)) continue
      extras.push({ path: full, folder: path.dirname(extra) === '.' ? '' : path.dirname(extra) })
    }
    const written = await writeSnapshotInWorker(modsDir, target, extras)
    if (!written) {
      const zip = new AdmZip()
      zip.addLocalFolder(modsDir, 'mods')
      for (const extra of extras) zip.addLocalFile(extra.path, extra.folder)
      zip.writeZip(target)
    }
    pruneSnapshots(prefix, keep)
    mainLog.info(`Mod snapshot written to ${target}`)
    return target
  } catch (error) {
    mainLog.warn(`Could not snapshot the mods folder of ${instanceName}`, error)
    return null
  }
}

function pruneSnapshots(prefix: string, keep: number): void {
  const limit = Math.max(1, Math.round(keep))
  try {
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((name) => name.startsWith(prefix) && name.endsWith('.zip'))
      .sort()
    while (files.length > limit) {
      const oldest = files.shift()
      if (oldest) fs.rmSync(path.join(BACKUPS_DIR, oldest), { force: true })
    }
  } catch (error) {
    mainLog.warn('Could not trim old mod snapshots', error)
  }
}

export interface JournalMove {
  from: string
  to: string
}

export interface JournalEntry {
  id: string
  instanceId: string
  action: string
  at: number
  snapshot?: string
  /** Files the operation created, relative to the instance root. */
  created: string[]
  /** Files moved to the trash, relative to the instance root. */
  moved: JournalMove[]
  /**
   * Content rows as they were before the operation. Undo restored the jars but
   * left the index describing the build that was just reverted, so the Content
   * tab kept the new version (or lost the row a removal deleted).
   */
  content?: InstalledContent[]
  /** Origin state so Undo can put the pack metadata back. */
  originBefore?: unknown
  targetInstanceId?: string
}

export function journalPath(root: string, id: string): string {
  return path.join(root, JOURNAL_DIR, `${id}.json`)
}

export function writeJournal(root: string, entry: JournalEntry): string | null {
  const file = journalPath(root, entry.id)
  try {
    ensureDir(path.dirname(file))
    fs.writeFileSync(file, JSON.stringify(entry, null, 2), 'utf-8')
    return file
  } catch (error) {
    mainLog.warn('Could not write the mod tools journal', error)
    return null
  }
}

export function readJournal(root: string, id: string): JournalEntry | null {
  try {
    return JSON.parse(fs.readFileSync(journalPath(root, id), 'utf-8')) as JournalEntry
  } catch {
    return null
  }
}

/** Moves a file into the instance trash instead of deleting it. */
export function moveToTrash(root: string, opId: string, relPath: string): string | null {
  const source = safeRel(root, relPath)
  if (!fs.existsSync(source)) return null
  const target = safeRel(root, path.join(TRASH_DIR, opId, relPath))
  ensureDir(path.dirname(target))
  let finalTarget = target
  for (let index = 2; fs.existsSync(finalTarget); index++) {
    finalTarget = `${target}.${index}`
  }
  fs.renameSync(source, finalTarget)
  return finalTarget
}

export function removeTrash(root: string, opId: string): void {
  try {
    fs.rmSync(safeRel(root, path.join(TRASH_DIR, opId)), { recursive: true, force: true })
  } catch (error) {
    mainLog.warn('Could not clear the mods trash', error)
  }
}

/**
 * Puts one trashed file back where it came from. Used by Undo and, more
 * importantly, to roll a single replacement back when its download fails: the
 * old jar must never be lost because the new one could not be fetched.
 */
export function restoreMoved(root: string, move: JournalMove): boolean {
  try {
    const current = safeRel(root, move.to)
    const original = safeRel(root, move.from)
    if (!fs.existsSync(current)) return false
    ensureDir(path.dirname(original))
    // A failed replacement may already have written the new file on top.
    if (fs.existsSync(original)) fs.rmSync(original, { force: true })
    fs.renameSync(current, original)
    mainLog.info(`Restored ${move.from} from the mods trash`)
    return true
  } catch (error) {
    mainLog.warn(`Could not restore ${move.from} from the mods trash`, error)
    return false
  }
}

/** Restores everything the journal recorded; created files go away again. */
export function undoJournal(root: string, entry: JournalEntry): { restored: number; removed: number } {
  let restored = 0
  let removed = 0
  for (const move of entry.moved) {
    if (restoreMoved(root, move)) restored += 1
  }
  for (const relPath of entry.created) {
    const file = safeRel(root, relPath)
    if (!fs.existsSync(file)) continue
    if (moveToTrash(root, `${entry.id}-undo`, relPath)) removed += 1
  }
  return { restored, removed }
}
