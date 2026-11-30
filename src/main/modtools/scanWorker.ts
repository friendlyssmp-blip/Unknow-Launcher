import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { parentPort } from 'node:worker_threads'
import { parseJar, computeHashes } from './jar'
import type { ModMetadata } from '../../shared/types'

/**
 * Worker entry for the mod scan. Reading 70 jars and fingerprinting them is
 * CPU and disk work: doing it here keeps the main process free to answer the
 * window, so a check no longer shows "Not Responding".
 *
 * Every file is sent back on its own, so the table paints while the rest of
 * the folder is still being read and no giant message is cloned at once.
 */

interface ParseRequest {
  id: number
  op: 'parse'
  modsDir: string
  loader: 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge' | 'legacyfabric'
}

interface SnapshotRequest {
  id: number
  op: 'snapshot'
  modsDir: string
  target: string
  extras: { path: string; folder: string }[]
}

export interface ScannedFile {
  relPath: string
  fileName: string
  enabled: boolean
  sizeBytes: number
  modified: number
  meta: ModMetadata
  icon?: { bytes: Buffer; ext: string }
  hashes?: { sha1: string; sha512: string; murmur2: number }
  broken?: string
}

const MOD_PATTERN = /\.jar(\.disabled)?$/i
const PROGRESS_MS = 120

function parseMods(request: ParseRequest): void {
  const { id, modsDir, loader } = request
  let names: string[] = []
  try {
    names = fs
      .readdirSync(modsDir)
      .filter((name) => MOD_PATTERN.test(name) && !name.endsWith('.part') && !name.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    parentPort?.postMessage({ id, type: 'done', total: 0 })
    return
  }

  const total = names.length
  parentPort?.postMessage({ id, type: 'progress', done: 0, total, detail: 'Reading mod files...' })

  let lastReport = 0
  for (let index = 0; index < names.length; index += 1) {
    const fileName = names[index]
    const full = path.join(modsDir, fileName)
    let stat: fs.Stats
    try {
      stat = fs.statSync(full)
    } catch {
      continue
    }
    const parsed = parseJar(full, loader)
    let hashes: ScannedFile['hashes']
    try {
      hashes = computeHashes(full)
    } catch {
      hashes = undefined
    }
    const file: ScannedFile = {
      relPath: path.join('mods', fileName).replace(/\\/g, '/'),
      fileName,
      enabled: !fileName.endsWith('.disabled'),
      sizeBytes: stat.size,
      modified: stat.mtimeMs,
      meta: parsed.meta,
      icon: parsed.icon ? { bytes: parsed.icon.bytes, ext: parsed.icon.ext } : undefined,
      hashes,
      broken: parsed.broken
    }
    parentPort?.postMessage({ id, type: 'file', file })

    const now = Date.now()
    if (now - lastReport >= PROGRESS_MS) {
      lastReport = now
      parentPort?.postMessage({
        id,
        type: 'progress',
        done: index + 1,
        total,
        detail: `Reading mod files (${index + 1}/${total})...`
      })
    }
  }
  parentPort?.postMessage({ id, type: 'done', total })
}

function writeSnapshot(request: SnapshotRequest): void {
  const { id, modsDir, target, extras } = request
  try {
    const zip = new AdmZip()
    zip.addLocalFolder(modsDir, 'mods')
    for (const extra of extras) {
      if (fs.existsSync(extra.path)) zip.addLocalFile(extra.path, extra.folder)
    }
    zip.writeZip(target)
    parentPort?.postMessage({ id, type: 'snapshot-done', target })
  } catch (error) {
    parentPort?.postMessage({
      id,
      type: 'error',
      error: error instanceof Error ? error.message : 'The snapshot could not be written'
    })
  }
}

parentPort?.on('message', (message: ParseRequest | SnapshotRequest) => {
  try {
    if (message.op === 'parse') parseMods(message)
    else if (message.op === 'snapshot') writeSnapshot(message)
  } catch (error) {
    parentPort?.postMessage({
      id: message.id,
      type: 'error',
      error: error instanceof Error ? error.message : 'The scan worker failed'
    })
  }
})
