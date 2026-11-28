import { parentPort } from 'node:worker_threads'
import { computeHashes } from './hash'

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
