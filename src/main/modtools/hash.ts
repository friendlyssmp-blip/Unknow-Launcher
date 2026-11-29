import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { mainLog } from '../logger'

/**
 * Hashes used to identify mods:
 * - SHA-1 and SHA-512 for Modrinth's version_files lookup.
 * - MurmurHash2 with seed 1 for the CurseForge fingerprint endpoint, computed
 *   over the file with whitespace removed, which is what CurseForge hashes.
 */

export interface FileHashes {
  sha1: string
  sha512: string
  murmur2: number
  size: number
}

/** Jars above this size are not fingerprinted; they are almost never mods. */
const MAX_HASH_BYTES = 160 * 1024 * 1024

export function murmur2Fingerprint(buffer: Buffer): number {
  // CurseForge strips tab, line feed, carriage return and space before hashing.
  const filtered = Buffer.allocUnsafe(buffer.length)
  let length = 0
  for (let index = 0; index < buffer.length; index++) {
    const byte = buffer[index]
    if (byte === 9 || byte === 10 || byte === 13 || byte === 32) continue
    filtered[length++] = byte
  }

  const m = 0x5bd1e995
  const r = 24
  let h = 1 ^ length
  let index = 0
  while (length - index >= 4) {
    let k =
      (filtered[index] & 0xff) |
      ((filtered[index + 1] & 0xff) << 8) |
      ((filtered[index + 2] & 0xff) << 16) |
      ((filtered[index + 3] & 0xff) << 24)
    k = Math.imul(k, m)
    k ^= k >>> r
    k = Math.imul(k, m)
    h = Math.imul(h, m) ^ k
    index += 4
  }
  const remaining = length - index
  if (remaining === 3) h ^= (filtered[index + 2] & 0xff) << 16
  if (remaining >= 2) h ^= (filtered[index + 1] & 0xff) << 8
  if (remaining >= 1) {
    h ^= filtered[index] & 0xff
    h = Math.imul(h, m)
  }
  h ^= h >>> 13
  h = Math.imul(h, m)
  h ^= h >>> 15
  return h >>> 0
}

export function computeHashes(file: string): FileHashes {
  const buffer = fs.readFileSync(file)
  if (buffer.length > MAX_HASH_BYTES) {
    throw new Error(`${path.basename(file)} is too large to fingerprint.`)
  }
  return {
    sha1: crypto.createHash('sha1').update(buffer).digest('hex'),
    sha512: crypto.createHash('sha512').update(buffer).digest('hex'),
    murmur2: murmur2Fingerprint(buffer),
    size: buffer.length
  }
}

/** The compiled worker sits next to the bundled main entry. */
function workerFile(): string | null {
  if (typeof __dirname !== 'string') return null
  const candidates = [
    path.join(__dirname, 'hashWorker.js'),
    path.join(__dirname, 'modtools', 'hashWorker.js')
  ]
  return candidates.find((entry) => fs.existsSync(entry)) ?? null
}

/**
 * Hashes every file in a worker so scanning a large mods folder never freezes
 * the launcher. Any worker problem falls back to the main thread instead of
 * failing the whole scan.
 */
export async function hashFiles(
  files: string[],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<Map<string, FileHashes>> {
  const output = new Map<string, FileHashes>()
  let done = 0
  const tick = (): void => {
    done += 1
    onProgress?.(done, files.length)
  }
  const workerPath = workerFile()
  if (workerPath && files.length) {
    let worker: Worker | null = null
    try {
      worker = new Worker(workerPath)
      for (const file of files) {
        if (signal?.aborted) throw new Error('Cancelled')
        const hashes = await new Promise<FileHashes>((resolve, reject) => {
          const onMessage = (message: { ok: boolean; hashes?: FileHashes; error?: string }): void => {
            worker?.off('message', onMessage)
            worker?.off('error', onError)
            if (message.ok && message.hashes) resolve(message.hashes)
            else reject(new Error(message.error ?? 'Hashing failed'))
          }
          const onError = (error: Error): void => {
            worker?.off('message', onMessage)
            worker?.off('error', onError)
            reject(error)
          }
          worker?.on('message', onMessage)
          worker?.on('error', onError)
          worker?.postMessage({ file })
        })
        output.set(file, hashes)
        tick()
      }
      return output
    } catch (error) {
      // A cancelled scan must not be swallowed as a worker failure.
      if (signal?.aborted) throw new Error('Cancelled')
      mainLog.warn('Hashing worker failed; falling back to the main thread', error)
    } finally {
      await worker?.terminate().catch(() => undefined)
    }
  }

  for (const file of files) {
    if (signal?.aborted) throw new Error('Cancelled')
    if (output.has(file)) continue
    try {
      output.set(file, computeHashes(file))
    } catch (error) {
      mainLog.warn(`Could not hash ${file}`, error)
    }
    tick()
    // No worker available: hashing here is CPU work too, so the window gets a
    // turn between two jars instead of waiting for the whole folder.
    await new Promise((resolve) => setImmediate(resolve))
  }
  return output
}
