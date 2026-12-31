import { parentPort } from 'node:worker_threads'
// Imported straight from jar.ts: hash.ts imports the logger, which needs
// Electron and cannot load inside a worker thread.
import { computeHashes } from './jar'

/**
 * Worker entry: the main process sends one file at a time and gets its three
 * hashes back. Hashing large jars here keeps the UI responsive.
 */

parentPort?.on('message', (message: { file: string }) => {
  try {
    parentPort?.postMessage({ ok: true, hashes: computeHashes(message.file) })
  } catch (error) {
    parentPort?.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : 'Hashing failed'
    })
  }
})
