/**
 * Storage model suite: the bar segments and the Clean up preview must add up
 * the same numbers the worker reports.
 *
 *   npm test
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-storage-'))
const outfile = path.join(work, 'storage.cjs')

esbuild.buildSync({
  entryPoints: [path.join(root, 'src/shared/storageModel.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})

const model = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

const entries = [
  { id: 'instance:a', category: 'instances', label: 'Fabric', bytes: 2_000_000_000, files: 9000, cleanable: false },
  { id: 'trash:a', category: 'trash', label: 'Deleted files', bytes: 500_000_000, files: 40, cleanable: true },
  { id: 'shared', category: 'shared', label: 'Shared game files', bytes: 1_500_000_000, files: 12000, cleanable: false },
  { id: 'cache', category: 'caches', label: 'Launcher cache', bytes: 120_000_000, files: 300, cleanable: true },
  { id: 'logs', category: 'logs', label: 'Logs', bytes: 4_000_000, files: 8, cleanable: true }
]

describe('summaries', () => {
  test('every category is listed in a fixed order, even when empty', () => {
    const totals = model.summarizeStorage(entries)
    assert.deepEqual(
      totals.categories.map((category) => category.id),
      ['instances', 'shared', 'runtimes', 'caches', 'backups', 'logs', 'trash', 'app', 'other']
    )
    assert.equal(totals.categories.length, 9)
  })

  test('totals add every folder exactly once', () => {
    const totals = model.summarizeStorage(entries)
    assert.equal(totals.totalBytes, 4_124_000_000)
    assert.equal(totals.cleanableBytes, 624_000_000)
    const caches = totals.categories.find((category) => category.id === 'caches')
    assert.equal(caches.bytes, 120_000_000)
    assert.equal(caches.cleanableBytes, 120_000_000)
  })

  test('instance files are never counted as cleanable', () => {
    const totals = model.summarizeStorage(entries)
    const instances = totals.categories.find((category) => category.id === 'instances')
    assert.equal(instances.cleanableBytes, 0)
  })

  test('an empty scan returns zeros instead of NaN', () => {
    const totals = model.summarizeStorage([])
    assert.equal(totals.totalBytes, 0)
    assert.equal(totals.cleanableBytes, 0)
    assert.ok(totals.categories.every((category) => category.bytes === 0))
  })

  test('labels and colours come from one place', () => {
    assert.equal(model.categoryLabel('caches'), 'Caches')
    assert.equal(model.categoryLabel('nope'), 'Other')
    assert.equal(model.categoryColor('instances'), '#4C7DFF')
  })
})

describe('cloud warning', () => {
  test('a data folder inside OneDrive is flagged once', () => {
    const warning = model.cloudWarningFor(['C:\\Users\\me\\AppData\\Roaming\\UnknowLauncher', 'D:\\OneDrive\\Games'])
    assert.ok(warning.includes('synced folder'))
    assert.ok(warning.includes('OneDrive'))
  })

  test('a local folder produces no warning', () => {
    assert.equal(model.cloudWarningFor(['C:\\Users\\me\\AppData\\Roaming\\UnknowLauncher']), null)
    assert.equal(model.isCloudPath('/home/me/.local/share'), false)
  })
})
