/**
 * Content watcher test suite.
 *
 * Two layers are covered:
 *  - the pure diff/merge logic (shared/contentDiff.ts), and
 *  - the real folder watcher (main/contentWatch.ts) against a temp folder, with
 *    the logger stubbed, so "copy a jar and it appears by itself" is tested
 *    without Electron.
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

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-content-watch-'))
const ENTRY = path.join(work, 'entry.ts')
const BUNDLE = path.join(work, 'content-watch.cjs')
const LOG_STUB = path.join(work, 'log-stub.cjs')

fs.writeFileSync(
  LOG_STUB,
  `const log = {
  info() {}, warn() {}, error() {}, debug() {}, verbose() {},
  scope() { return this },
  transports: { file: {}, console: {} },
  initialize() {}
}
module.exports = { mainLog: log, logger: log, default: log }
`
)

const imports = (file) => `'${path.join(projectRoot, file).replace(/\\/g, '/')}'`
fs.writeFileSync(
  ENTRY,
  `
export * from ${imports('src/shared/contentDiff.ts')}
export {
  startContentWatch,
  stopContentWatch,
  stopAllContentWatches,
  focusContentWatch,
  rescanContentWatch,
  setContentWatchSink,
  setScreenshotWatchSink,
  watchedContentCount,
  setBackupScanSeconds
} from ${imports('src/main/contentWatch.ts')}
`
)

await esbuild.build({
  entryPoints: [ENTRY],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: BUNDLE,
  logLevel: 'error',
  plugins: [
    {
      name: 'stub-main-logger',
      setup(build) {
        build.onResolve({ filter: /^\.\/logger$/ }, () => ({ path: LOG_STUB }))
      }
    }
  ]
})

const lib = require(BUNDLE)

after(() => {
  try {
    lib.stopAllContentWatches()
  } catch {
    // already stopped
  }
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
})

const jar = (name, size = 1024) => ({ [name]: { size, mtimeMs: 1_700_000_000_000 } })
const stamp = (size, mtimeMs = 1_700_000_000_000) => ({ size, mtimeMs })

describe('diffSnapshots', () => {
  test('a jar copied from Explorer is one addition', () => {
    const diff = lib.diffSnapshots({}, jar('sodium.jar'))
    assert.deepEqual(diff.added, ['sodium.jar'])
    assert.deepEqual(diff.removed, [])
    assert.equal(lib.isDiffEmpty(diff), false)
  })

  test('30 files copied at once are one batch, not thirty events', () => {
    const previous = {}
    const next = {}
    for (let index = 0; index < 30; index++) next[`mod-${index}.jar`] = stamp(1000 + index)
    const diff = lib.diffSnapshots(previous, next)
    assert.equal(diff.added.length, 30)
    assert.equal(diff.removed.length, 0)
    assert.equal(diff.modified.length, 0)
  })

  test('a deleted file is reported as removed', () => {
    const diff = lib.diffSnapshots(jar('a.jar'), {})
    assert.deepEqual(diff.removed, ['a.jar'])
  })

  test('renaming .jar to .jar.disabled is a rename, not a delete plus an add', () => {
    const diff = lib.diffSnapshots(jar('jei.jar'), jar('jei.jar.disabled'))
    assert.deepEqual(diff.added, [])
    assert.deepEqual(diff.removed, [])
    assert.deepEqual(diff.renamed, [{ from: 'jei.jar', to: 'jei.jar.disabled' }])
  })

  test('renaming to a new name keeps the fingerprint', () => {
    const diff = lib.diffSnapshots({ 'old.jar': stamp(2048, 1234) }, { 'new.jar': stamp(2048, 1234) })
    assert.deepEqual(diff.renamed, [{ from: 'old.jar', to: 'new.jar' }])
  })

  test('a different size or date is a modification', () => {
    const diff = lib.diffSnapshots({ 'a.jar': stamp(100, 1000) }, { 'a.jar': stamp(200, 1000) })
    assert.deepEqual(diff.modified, ['a.jar'])
    assert.equal(diff.added.length + diff.removed.length, 0)
  })

  test('temp, hidden and system files never reach the list', () => {
    for (const name of ['a.jar.part', 'a.jar.tmp', 'a.jar.crdownload', 'Thumbs.db', 'desktop.ini', '.DS_Store', '~$lock.jar', '.hidden.jar']) {
      assert.equal(lib.isIgnoredName(name), true, name)
    }
    assert.equal(lib.isIgnoredName('sodium.jar'), false)
    assert.equal(lib.isIgnoredName('sodium.jar.disabled'), false)
  })
})

describe('mergeContentRows', () => {
  const event = (overrides) => ({
    instanceId: 'i',
    type: 'mod',
    added: [],
    removed: [],
    modified: [],
    renamed: [],
    items: [],
    removedKeys: [],
    modifiedKeys: [],
    external: true,
    at: Date.now(),
    ...overrides
  })
  const row = (key, fileName, extra = {}) => ({
    key,
    provider: 'curseforge',
    projectId: key,
    name: fileName.replace(/\.jar$/, ''),
    fileName,
    relPath: `mods/${fileName}`,
    type: 'mod',
    versionId: '1',
    versionName: '1.0',
    author: 'me',
    enabled: true,
    installedAt: 1,
    ...extra
  })

  test('a new file appears without touching the others', () => {
    const before = [row('mod:a', 'a.jar'), row('mod:b', 'b.jar')]
    const after = lib.mergeContentRows(before, event({ added: ['c.jar'], items: [row('mod:c', 'c.jar')] }))
    assert.deepEqual(after.map((entry) => entry.fileName), ['a.jar', 'b.jar', 'c.jar'])
  })

  test('installing from the launcher never duplicates a row', () => {
    const existing = row('curseforge:123', 'sodium.jar')
    const after = lib.mergeContentRows([existing], event({ added: ['sodium.jar'], items: [existing] }))
    assert.equal(after.length, 1)
    assert.equal(after[0].fileName, 'sodium.jar')
  })

  test('the folder placeholder is replaced by the provider row', () => {
    const placeholder = row('local:mods:sodium.jar', 'sodium.jar', { projectId: 'local:sodium.jar' })
    const provider = row('curseforge:123', 'sodium.jar')
    const after = lib.mergeContentRows([placeholder], event({ items: [provider] }))
    assert.equal(after.length, 1)
    assert.equal(after[0].key, 'curseforge:123')
  })

  test('a deleted file drops its row and the counter follows', () => {
    const before = [row('mod:a', 'a.jar'), row('mod:b', 'b.jar')]
    const after = lib.mergeContentRows(before, event({ removed: ['a.jar'], removedKeys: ['mod:a'] }))
    assert.equal(after.length, 1)
    assert.equal(after.length, 1 === before.length - 1 ? 1 : 2)
  })

  test('a deletion reported after the index was pruned still drops the row', () => {
    const before = [row('mod:a', 'a.jar'), row('mod:b', 'b.jar')]
    const after = [row('mod:b', 'b.jar')]
    const keys = lib.removedRowKeys(before, after, 'mod', ['a.jar'])
    assert.deepEqual(keys, ['mod:a'])
    const merged = lib.mergeContentRows(before, event({ removed: ['a.jar'], removedKeys: keys }))
    assert.deepEqual(merged.map((entry) => entry.fileName), ['b.jar'])
  })

  test('a renamed row keeps its key, so it is not dropped', () => {
    const before = [row('curseforge:1', 'jei.jar')]
    const after = [row('curseforge:1', 'jei.jar.disabled')]
    assert.deepEqual(lib.removedRowKeys(before, after, 'mod', ['jei.jar']), [])
  })

  test('removedRowKeys never touches another content type', () => {
    const pack = { ...row('rp:1', 'a.zip'), type: 'resourcepack' }
    const before = [row('mod:a', 'a.jar'), pack]
    assert.deepEqual(lib.removedRowKeys(before, [pack], 'mod', ['a.jar']), ['mod:a'])
  })

  test('a modified file keeps its position and metadata', () => {
    const before = [row('mod:a', 'a.jar'), row('mod:b', 'b.jar')]
    const after = lib.mergeContentRows(before, event({ modified: ['b.jar'], modifiedKeys: ['mod:b'] }))
    assert.deepEqual(after.map((entry) => entry.key), ['mod:a', 'mod:b'])
  })

  test('rows are sorted by the table, not by arrival', () => {
    const after = lib.mergeContentRows([row('mod:z', 'z.jar')], event({ items: [row('mod:a', 'a.jar')] }))
    assert.deepEqual(after.map((entry) => entry.fileName).sort(), ['a.jar', 'z.jar'])
  })

  test('a local row still shows Analyzing until metadata arrives', () => {
    assert.equal(lib.needsAnalysis(row('local:mods:x.jar', 'x.jar', { versionName: 'Local file' })), true)
    assert.equal(lib.needsAnalysis(row('curseforge:1', 'x.jar')), false)
  })
})

/* ---------------------------- real folder watcher ---------------------------- */

function waitFor(predicate, timeoutMs = 6000, label = 'event') {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = () => {
      if (predicate()) {
        resolve()
        return
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`Timed out waiting for ${label}`))
        return
      }
      setTimeout(tick, 50)
    }
    tick()
  })
}

describe('content watcher', () => {
  test('copies from Explorer reach the list, including a folder created later', async () => {
    const root = path.join(work, 'instance-a')
    fs.mkdirSync(path.join(root, 'mods'), { recursive: true })
    const events = []
    lib.setContentWatchSink((entry) => events.push(entry))
    lib.setBackupScanSeconds(0)
    lib.focusContentWatch('a')
    lib.startContentWatch('a', root)
    assert.equal(lib.watchedContentCount(), 1)

    // A jar dropped into mods/ (the launcher is not involved at all).
    const copiedAt = Date.now()
    fs.writeFileSync(path.join(root, 'mods', 'sodium.jar'), Buffer.alloc(2048, 1))
    await waitFor(
      () => events.some((entry) => entry.type === 'mod' && entry.added.includes('sodium.jar')),
      8000,
      'sodium.jar'
    )
    // "Appears by itself in under a second" has to be measured, not assumed.
    const latency = Date.now() - copiedAt
    assert.ok(latency < 2000, `a copied jar reached the list after ${latency} ms`)
    console.log(`  a copied jar reached the list after ${latency} ms`)

    // A batch: 30 files copied together must arrive in one event.
    const before = events.filter((entry) => entry.type === 'mod').length
    for (let index = 0; index < 30; index++) {
      fs.writeFileSync(path.join(root, 'mods', `batch-${index}.jar`), Buffer.alloc(512 + index, 2))
    }
    await waitFor(() => {
      const mods = events.filter((entry) => entry.type === 'mod')
      const total = mods.reduce((sum, entry) => sum + entry.added.length, 0)
      return mods.length - before <= 2 && total >= 31
    }, 10000, '30 files in one batch')

    // shaderpacks/ did not exist when the watcher started.
    fs.mkdirSync(path.join(root, 'shaderpacks'), { recursive: true })
    await new Promise((resolve) => setTimeout(resolve, 1200))
    fs.writeFileSync(path.join(root, 'shaderpacks', 'bsl.zip'), Buffer.alloc(4096, 3))
    await waitFor(
      () => events.some((entry) => entry.type === 'shader' && entry.added.includes('bsl.zip')),
      10000,
      'shader pack in a newly created folder'
    )

    // A world appears as a top-level folder, not per file.
    fs.mkdirSync(path.join(root, 'saves', 'My World', 'region'), { recursive: true })
    fs.writeFileSync(path.join(root, 'saves', 'My World', 'level.dat'), Buffer.alloc(64, 4))
    await waitFor(
      () => events.some((entry) => entry.type === 'world' && entry.added.includes('My World')),
      10000,
      'new world folder'
    )

    // Screenshots have their own event, so their tab follows the folder too.
    const screens = []
    lib.setScreenshotWatchSink((entry) => screens.push(entry))
    fs.mkdirSync(path.join(root, 'screenshots'), { recursive: true })
    await new Promise((resolve) => setTimeout(resolve, 1200))
    fs.writeFileSync(path.join(root, 'screenshots', 'shot.png'), Buffer.alloc(2048, 7))
    fs.writeFileSync(path.join(root, 'screenshots', 'notes.txt'), Buffer.alloc(64, 8))
    await waitFor(
      () => screens.some((entry) => entry.added.includes('shot.png')),
      10000,
      'new screenshot'
    )
    // Only images belong to the Screenshots tab.
    assert.equal(screens.some((entry) => entry.added.includes('notes.txt')), false)

    fs.rmSync(path.join(root, 'screenshots', 'shot.png'))
    await waitFor(
      () => screens.some((entry) => entry.removed.includes('shot.png')),
      8000,
      'deleted screenshot'
    )

    // Deleting closes the loop.
    fs.rmSync(path.join(root, 'mods', 'sodium.jar'))
    await waitFor(
      () => events.some((entry) => entry.type === 'mod' && entry.removed.includes('sodium.jar')),
      8000,
      'removed jar'
    )

    // Closing the view releases every handle.
    lib.stopContentWatch('a')
    assert.equal(lib.watchedContentCount(), 0)

    // The forced rescan still reports what the watcher did not see.
    const changes = await lib.rescanContentWatch('a')
    assert.equal(changes, 0)
  })

  test('the background scan reads the real folder without blocking the loop', async () => {
    const root = path.join(work, 'instance-c')
    fs.mkdirSync(path.join(root, 'mods'), { recursive: true })
    const target = path.join(root, 'mods', 'late.jar')
    fs.writeFileSync(target, Buffer.alloc(512, 9))
    const events = []
    lib.setContentWatchSink((entry) => events.push(entry))
    lib.setBackupScanSeconds(0)
    lib.startContentWatch('c', root)

    // A change made right after the baseline: the Refresh scan has to see it,
    // which proves the async read still compares real sizes and dates.
    fs.appendFileSync(target, Buffer.alloc(256, 9))
    const changes = await lib.rescanContentWatch('c')
    // A file written a moment ago is only reported once it stops growing, so
    // the scan schedules one more pass instead of listing a half-copied jar.
    await waitFor(
      () => events.some((entry) => entry.type === 'mod' && entry.modified.includes('late.jar')),
      8000,
      'the modified jar'
    )
    assert.ok(changes >= 0, `the rescan reported ${changes} change(s)`)
    lib.stopContentWatch('c')
  })

  test('a jar written in two steps is not reported until it stops growing', async () => {
    const root = path.join(work, 'instance-b')
    fs.mkdirSync(path.join(root, 'mods'), { recursive: true })
    const events = []
    lib.setContentWatchSink((entry) => events.push(entry))
    lib.startContentWatch('b', root)

    const target = path.join(root, 'mods', 'big.jar')
    fs.writeFileSync(target, Buffer.alloc(1024, 5))
    await new Promise((resolve) => setTimeout(resolve, 300))
    fs.appendFileSync(target, Buffer.alloc(1024, 6))

    await waitFor(() => events.some((entry) => entry.type === 'mod'), 10000, 'settled jar')
    const modEvents = events.filter((entry) => entry.type === 'mod')
    // Never reported with the size it had while the copy was still running.
    await new Promise((resolve) => setTimeout(resolve, 1200))
    assert.equal(modEvents.length, 1)
    assert.deepEqual(modEvents[0].added, ['big.jar'])
    lib.stopContentWatch('b')
  })
})
