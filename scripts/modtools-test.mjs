/**
 * Mod tools test suite.
 *
 * The main process is bundled with esbuild (the same way the launcher itself
 * is built) and `electron` is aliased to a stub, so the real scanner runs in
 * plain Node. Fixtures are jars generated in a temp folder: no binary jars are
 * committed and nothing touches the network (fetch answers 404 immediately).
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
const AdmZip = require('adm-zip')
const esbuild = require('esbuild')

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-modtools-'))
const dataDir = path.join(work, 'data')
fs.mkdirSync(dataDir, { recursive: true })
process.env.UNKNOW_TEST_DATA = dataDir

const STUB = path.join(work, 'electron-stub.cjs')
const LOG_STUB = path.join(work, 'log-stub.cjs')
const ENTRY = path.join(work, 'entry.ts')
const BUNDLE = path.join(work, 'modtools.cjs')

fs.writeFileSync(
  STUB,
  `const fs = require('node:fs')
const path = require('node:path')
const root = process.env.UNKNOW_TEST_DATA
const dir = (name) => { const value = path.join(root, name); fs.mkdirSync(value, { recursive: true }); return value }
const app = {
  setName() {},
  getPath: (name) => dir(name),
  getVersion: () => '0.0.0-test',
  getAppPath: () => process.cwd(),
  isPackaged: false,
  whenReady: () => Promise.resolve(),
  on() {}, once() {},
  quit() {},
  requestSingleInstanceLock: () => true,
  setLoginItemSettings() {},
  setAppUserModelId() {}
}
module.exports = {
  app,
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (value) => Buffer.from(value),
    decryptString: (value) => value.toString()
  },
  dialog: { showMessageBox: async () => ({ response: 1 }), showOpenDialog: async () => ({ canceled: true }) },
  shell: { openPath: async () => '', openExternal: async () => '', showItemInFolder() {} },
  BrowserWindow: class {},
  Notification: class { static isSupported() { return false } show() {} },
  ipcMain: { on() {}, handle() {} },
  session: { defaultSession: { setPermissionRequestHandler() {} } },
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  net: { fetch: async () => ({ ok: false, status: 404 }) },
  contextBridge: { exposeInMainWorld() {} },
  ipcRenderer: { invoke: async () => undefined, on() {}, removeListener() {} }
}
`
)

fs.writeFileSync(
  LOG_STUB,
  `const log = {
  transports: { file: { level: 'info', maxSize: 0, resolvePathFn: () => '' }, console: { level: 'debug' } },
  initialize() {},
  scope() { return { info() {}, warn() {}, error() {}, debug() {}, verbose() {} } },
  info() {}, warn() {}, error() {}, debug() {}, verbose() {}
}
module.exports = log
module.exports.default = log
`
)

const imports = (file) => `'${path.join(projectRoot, file).replace(/\\/g, '/')}'`
fs.writeFileSync(
  ENTRY,
  `
export { scanInstanceMods, diagnoseScan, isOutdated, availableIds, classifyMod, summarizeMods, HEALTH_ORDER, HEALTH_OK, duplicateGroups, findLeftoverCopies, flagsFor } from ${imports('src/main/modtools/scan.ts')}
export { identityOf, identityKeys, sameMod, confirmedSource } from ${imports('src/main/modtools/identity.ts')}
export { readInstalledIndex, writeInstalledIndex, installedIndexFrom, sourceFromIndex, installedIndexPath } from ${imports('src/main/modtools/installedIndex.ts')}
export { parseTolerantJson } from ${imports('src/main/modtools/json.ts')}
export { tasks } from ${imports('src/main/tasks.ts')}
export { requiresRestart, restartSensitiveKeys, reloadHint } from ${imports('src/shared/contentTypes.ts')}
export { rangeVerdict, satisfiesRange, mcCompatibility, loaderAccepts, mcTargetMatches } from ${imports('src/main/modtools/versions.ts')}
export { parseModFile } from ${imports('src/main/modtools/metadata.ts')}
export { planClean } from ${imports('src/main/modtools/clean.ts')}
export { updateRowsFor } from ${imports('src/main/modtools/updates.ts')}
export { DEFAULT_SETTINGS } from ${imports('src/shared/defaults.ts')}
export { restoreMoved } from ${imports('src/main/modtools/fsio.ts')}
export { cfLoaderOk, cfVersionOk } from ${imports('src/main/providers.ts')}
export { restoreContentRows } from ${imports('src/main/instances.ts')}
export { contentStore } from ${imports('src/main/store.ts')}
`
)

await esbuild.build({
  entryPoints: [ENTRY],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: BUNDLE,
  logLevel: 'error',
  alias: { electron: STUB, 'electron-log/main': LOG_STUB }
})

const mods = require(BUNDLE)

// Every provider call answers 404 immediately: identification is skipped
// without waiting for retries, and no test depends on the network.
globalThis.fetch = async () => ({
  ok: false,
  status: 404,
  headers: { get: () => null },
  json: async () => ({}),
  arrayBuffer: async () => new ArrayBuffer(0),
  body: null
})

const settings = { ...mods.DEFAULT_SETTINGS, modtoolsCheckUpdates: false, modtoolsAutoResolve: false }

let instanceCounter = 0
function makeInstance(overrides = {}) {
  instanceCounter += 1
  return {
    id: `instance-${instanceCounter}`,
    name: `Test ${instanceCounter}`,
    description: '',
    mcVersion: '26.3',
    loader: 'fabric',
    loaderVersion: '0.16.9',
    created: Date.now(),
    playtimeMs: 0,
    status: 'idle',
    settings: {},
    ...overrides
  }
}

function fabricMeta(options) {
  return JSON.stringify({
    schemaVersion: 1,
    id: options.id,
    name: options.name ?? options.id,
    version: options.version ?? '1.0.0',
    depends: { minecraft: options.minecraft ?? '>=26.3- <26.4-', ...(options.depends ?? {}) },
    provides: options.provides ?? [],
    breaks: options.breaks ?? {}
  })
}

function nestedJar(meta) {
  const zip = new AdmZip()
  zip.addFile('fabric.mod.json', Buffer.from(fabricMeta(meta)))
  return zip.toBuffer()
}

function writeJar(file, entries) {
  const zip = new AdmZip()
  for (const [name, data] of Object.entries(entries)) {
    zip.addFile(name, Buffer.isBuffer(data) ? data : Buffer.from(data))
  }
  zip.writeZip(file)
}

function instanceFolder(name) {
  const root = path.join(work, name)
  fs.mkdirSync(path.join(root, 'mods'), { recursive: true })
  return root
}

async function scan(root, instance = makeInstance(), overrides = {}) {
  return mods.scanInstanceMods(instance, root, { ...settings, ...overrides })
}

const JARS = {
  'fabric-api.jar': (target = '26.3') => ({
    'fabric.mod.json': fabricMeta({
      id: 'fabric-api',
      name: 'Fabric API',
      version: '0.116.18+1.21.1',
      minecraft: `>=${target}- <26.4-`,
      provides: ['fabric']
    }),
    'META-INF/jars/fabric-resource-loader-v0.jar': nestedJar({
      id: 'fabric-resource-loader-v0',
      name: 'Fabric Resource Loader',
      minecraft: '>=26.3- <26.4-'
    }),
    'META-INF/jars/fabric-screen-api-v1.jar': nestedJar({
      id: 'fabric-screen-api-v1',
      name: 'Fabric Screen API',
      minecraft: '>=26.3- <26.4-'
    }),
    'META-INF/jars/fabric-key-binding-api-v1.jar': nestedJar({
      id: 'fabric-key-binding-api-v1',
      name: 'Fabric Key Binding API',
      minecraft: '>=26.3- <26.4-'
    })
  }),
  'sodium.jar': {
    'fabric.mod.json': fabricMeta({ id: 'sodium', name: 'Sodium', version: '0.8.13+mc26.3', minecraft: ['26.3', '26.3.1'] })
  },
  'modmenu.jar': {
    'fabric.mod.json': fabricMeta({
      id: 'modmenu',
      name: 'Mod Menu',
      version: '11.0.5',
      minecraft: '>=26.3-beta.2',
      depends: { 'fabric-api': '*', 'fabric-screen-api-v1': '*' }
    })
  },
  'placeholder-api.jar': {
    'fabric.mod.json': fabricMeta({
      id: 'placeholder-api',
      name: 'Placeholder API',
      version: '2.4.2+26.3',
      minecraft: '>=26.3-',
      depends: { 'fabric-api': '*' }
    })
  }
}

function goldenFolder(name) {
  const root = instanceFolder(name)
  for (const [fileName, build] of Object.entries(JARS)) {
    writeJar(path.join(root, 'mods', fileName), typeof build === 'function' ? build() : build)
  }
  return root
}

after(() => {
  try {
    fs.rmSync(work, { recursive: true, force: true })
  } catch {
    // Windows may keep a handle briefly; the temp folder is disposable.
  }
})

/* ------------------------------ the golden case ----------------------------- */

describe('Fabric 26.3 golden case', () => {
  test('four real mods with nested jars report zero problems and full health', async () => {
    const root = goldenFolder('golden')
    const instance = makeInstance()
    const result = await scan(root, instance)

    assert.equal(result.summary.total, 4)
    assert.equal(result.summary.incompatible, 0, result.files.map((f) => `${f.fileName}: ${f.incompatible}`).join('\n'))
    assert.equal(result.summary.missing, 0, JSON.stringify(result.files.flatMap((f) => f.missing)))
    assert.equal(result.summary.duplicates, 0)
    assert.equal(result.summary.unknown, 0)
    assert.equal(result.summary.healthy, 4)
    assert.equal(result.summary.health, 100)
    assert.equal(result.summary.outdated, 0)

    // Every mod reads its three nested jars from META-INF/jars.
    const fabricApi = result.files.find((file) => file.meta.modId === 'fabric-api')
    assert.equal(fabricApi.meta.nested.length, 3)
    assert.equal(fabricApi.compatibility, 'compatible')

    const plan = await mods.planClean({ instance, scan: result, settings, taskId: 'golden' })
    assert.equal(plan.changes.length, 0)
    assert.deepEqual(plan.summary, { remove: 0, replace: 0, add: 0, keep: 4 })
  })

  test('nested jars satisfy a dependency and the detail shows where it was found', async () => {
    const root = goldenFolder('nested')
    const instance = makeInstance()
    const result = await scan(root, instance)
    const modmenu = result.files.find((file) => file.meta.modId === 'modmenu')
    assert.deepEqual(modmenu.missing, [])

    const diagnosis = mods.diagnoseScan(result)
    const entry = diagnosis.mods.find((item) => item.modId === 'modmenu')
    const dependency = entry.dependencies.find((item) => item.modId === 'fabric-screen-api-v1')
    assert.equal(dependency.status, 'found')
    assert.match(dependency.foundIn, /fabric-api\.jar \(bundled\)/)

    const present = mods.availableIds(result.files)
    assert.ok(present.has('fabric-resource-loader-v0'))
    assert.ok(present.has('fabric-screen-api-v1'))
  })

  test('provides aliases satisfy dependencies', async () => {
    const root = instanceFolder('provides')
    writeJar(path.join(root, 'mods', 'library.jar'), {
      'fabric.mod.json': fabricMeta({ id: 'library', name: 'Library', provides: ['library-api'] })
    })
    writeJar(path.join(root, 'mods', 'consumer.jar'), {
      'fabric.mod.json': fabricMeta({ id: 'consumer', name: 'Consumer', depends: { 'library-api': '*' } })
    })
    const result = await scan(root)
    assert.equal(result.summary.missing, 0)
    assert.equal(result.files.find((file) => file.meta.modId === 'consumer').missing.length, 0)
  })
})

/* --------------------------------- loaders --------------------------------- */

describe('loader manifests', () => {
  test('Forge mods.toml is read, including the Maven Minecraft range', () => {
    const file = path.join(work, 'forge.jar')
    writeJar(file, {
      'META-INF/mods.toml': `
modLoader="javafml"
loaderVersion="[47,)"
[[mods]]
modId="example"
version="1.2.3"
displayName="Example Mod"
[[dependencies.example]]
modId="minecraft"
mandatory=true
versionRange="[1.20.1,1.20.4]"
[[dependencies.example]]
modId="other"
mandatory=true
versionRange="[2.0,)"
`
    })
    const parsed = mods.parseModFile(file, 'forge')
    assert.equal(parsed.meta.modId, 'example')
    assert.equal(parsed.meta.mcRange, '[1.20.1,1.20.4]')
    assert.equal(mods.mcCompatibility('1.20.1', parsed.meta).verdict, 'compatible')
    assert.equal(mods.mcCompatibility('1.21', parsed.meta).verdict, 'incompatible')
    assert.ok(parsed.meta.depends.some((entry) => entry.modId === 'other'))
  })

  test('NeoForge neoforge.mods.toml uses the same reader', () => {
    const file = path.join(work, 'neoforge.jar')
    writeJar(file, {
      'META-INF/neoforge.mods.toml': `
[[mods]]
modId="neo"
version="3.0.0"
displayName="Neo"
[[dependencies.neo]]
modId="minecraft"
versionRange="[1.21,1.21.1]"
`
    })
    const parsed = mods.parseModFile(file, 'neoforge')
    assert.equal(parsed.meta.modId, 'neo')
    assert.equal(parsed.meta.loaders[0], 'neoforge')
    assert.equal(mods.mcCompatibility('1.21.1', parsed.meta).verdict, 'compatible')
  })

  test('old Forge mcmod.info is still understood', () => {
    const file = path.join(work, 'old-forge.jar')
    writeJar(file, {
      'mcmod.info': JSON.stringify([
        { modid: 'old', name: 'Old Forge Mod', version: '1.0', mcversion: '1.12.2', acceptedMinecraftVersions: '[1.12,1.12.2]' }
      ])
    })
    const parsed = mods.parseModFile(file, 'forge')
    assert.equal(parsed.meta.modId, 'old')
    assert.equal(parsed.meta.mcVersions[0], '1.12.2')
    assert.equal(mods.mcCompatibility('1.12.2', parsed.meta).verdict, 'compatible')
  })

  test('Quilt accepts Fabric mods', async () => {
    const root = goldenFolder('quilt')
    const result = await scan(root, makeInstance({ loader: 'quilt' }))
    assert.equal(result.summary.incompatible, 0)
    assert.equal(mods.loaderAccepts('quilt', ['fabric']), true)
    assert.equal(mods.loaderAccepts('forge', ['fabric']), false)
  })

  test('Legacy Fabric accepts Fabric-era mods and rejects another loader', async () => {
    assert.equal(mods.loaderAccepts('legacyfabric', ['fabric']), true)
    assert.equal(mods.loaderAccepts('legacyfabric', ['forge']), false)
    const root = instanceFolder('legacy')
    writeJar(path.join(root, 'mods', 'old.jar'), {
      'fabric.mod.json': fabricMeta({ id: 'old', name: 'Old', minecraft: '1.12.2' })
    })
    const result = await scan(root, makeInstance({ loader: 'legacyfabric', mcVersion: '1.12.2' }))
    assert.equal(result.summary.incompatible, 0)
  })
})

/* ------------------------------- range parser ------------------------------ */

describe('version ranges', () => {
  const cases = [
    ['>=26.3- <26.4-', '26.3', 'compatible'],
    ['>=26.3- <26.4-', '26.3.1', 'compatible'],
    ['>=26.3- <26.4-', '26.4', 'incompatible'],
    ['>=26.3-beta.2', '26.3', 'compatible'],
    ['>=26.3-beta.2', '26.2', 'incompatible'],
    ['>=1.21- <1.21.2-', '1.21.1', 'compatible'],
    ['>=1.21- <1.21.2-', '1.21.11', 'incompatible'],
    ['>=1.21- <1.21.2-', '1.22', 'incompatible'],
    ['~26.3', '26.3.1', 'compatible'],
    ['>=1.21', '1.21.11', 'compatible'],
    ['[1.20.1,1.20.4]', '1.20.4', 'compatible'],
    ['[1.20.1,1.20.4]', '1.21', 'incompatible'],
    ['1.20.x', '1.20.1', 'compatible'],
    ['>=24w14a', '24w14a', 'unknown']
  ]
  for (const [range, version, expected] of cases) {
    test(`${range} against ${version} is ${expected}`, () => {
      assert.equal(mods.rangeVerdict(range, version).verdict, expected)
    })
  }

  test('ranges that cannot be parsed are unknown, never incompatible', () => {
    assert.equal(mods.rangeVerdict('not a range', '26.3').verdict, 'unknown')
    assert.equal(mods.satisfiesRange('not a range', '26.3'), false)
  })

  test('mcTargetMatches understands 1.20.1, 1.21.11, 26.3 and 26.3.1', () => {
    assert.equal(mods.mcTargetMatches('1.20.1', '1.20.1'), true)
    // A two-part declaration stands for its whole patch line.
    assert.equal(mods.mcTargetMatches('1.20.1', '1.20'), true)
    assert.equal(mods.mcTargetMatches('1.20.1', '1.19'), false)
    // A two-part target stands for the whole line, so 1.20 accepts 1.20.1.
    assert.equal(mods.mcTargetMatches('1.20', '1.20.1'), true)
    assert.equal(mods.mcTargetMatches('26.3', '26.3.1'), true)
    assert.equal(mods.mcTargetMatches('26.3.1', '26.3'), true)
    assert.equal(mods.mcTargetMatches('26.3.1', '26.3.2'), false)
    assert.equal(mods.mcTargetMatches('1.21.11', '1.21.1'), false)
  })
})

/* --------------------------- problems and cleaning -------------------------- */

describe('problem detection', () => {
  test('a mod without Minecraft evidence is unknown, not incompatible', async () => {
    const root = instanceFolder('unknown')
    writeJar(path.join(root, 'mods', 'mystery.jar'), {
      'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id: 'mystery', version: '1.0' })
    })
    const result = await scan(root)
    assert.equal(result.summary.incompatible, 0)
    assert.equal(result.summary.unknown, 1)
    const file = result.files[0]
    assert.equal(file.compatibility, 'unknown')
    assert.equal(file.incompatible, undefined)
    const plan = await mods.planClean({ instance: makeInstance(), scan: result, settings, taskId: 'unknown' })
    assert.equal(plan.changes.filter((change) => change.kind === 'remove').length, 0)
  })

  test('a real incompatibility is detected and Clean mods leaves it alone', async () => {
    const root = instanceFolder('incompatible')
    writeJar(path.join(root, 'mods', 'old.jar'), {
      'fabric.mod.json': fabricMeta({ id: 'ancient', name: 'Ancient', minecraft: '>=1.21- <1.22-' })
    })
    const instance = makeInstance()
    const result = await scan(root, instance)
    assert.equal(result.summary.incompatible, 1)
    assert.match(result.files[0].incompatible, /excludes 26\.3/)
    const plan = await mods.planClean({ instance, scan: result, settings, taskId: 'bad' })
    // Cleaning removes redundancy, never a mod that simply does not fit.
    assert.equal(plan.changes.filter((change) => change.category === 'incompatible').length, 0)
    assert.ok(plan.unresolved.some((line) => /Solve incompatible mods/.test(line)))
  })

  test('two dirty spellings of the same bytes are one duplicate', async () => {
    const root = instanceFolder('dirty-versions')
    const first = path.join(root, 'mods', 'zeta-0.167.0-26.3.jar')
    writeJar(first, {
      'fabric.mod.json': fabricMeta({ id: 'zeta', name: 'Zeta', version: '0.167.0-26.3' })
    })
    // The same build saved under the other separator, byte for byte.
    fs.copyFileSync(first, path.join(root, 'mods', 'zeta-0.167.0+26.3.jar'))
    const instance = makeInstance()
    const result = await scan(root, instance)
    assert.equal(result.summary.duplicates, 1, result.files.map((file) => `${file.fileName}:${file.duplicateOf ?? '-'}`).join(', '))
    const plan = await mods.planClean({ instance, scan: result, settings, taskId: 'dirty' })
    assert.equal(plan.changes.filter((change) => change.category === 'duplicate').length, 1)
  })

  test('a duplicate is flagged and only the extra copy is removed', async () => {
    const root = instanceFolder('duplicate')
    writeJar(path.join(root, 'mods', 'sodium.jar'), JARS['sodium.jar'])
    writeJar(path.join(root, 'mods', 'sodium-copy.jar'), JARS['sodium.jar'])
    const instance = makeInstance()
    const result = await scan(root, instance)
    assert.equal(result.summary.duplicates, 1)
    const plan = await mods.planClean({ instance, scan: result, settings, taskId: 'dupe' })
    const removals = plan.changes.filter((change) => change.category === 'duplicate')
    assert.equal(removals.length, 1)
    assert.equal(removals[0].checked, true)
  })

  test('outdated is decided by build identity, not by the display name', () => {
    const file = {
      relPath: 'mods/x.jar',
      fileName: 'x.jar',
      enabled: true,
      sizeBytes: 10,
      modified: 1,
      meta: { version: '[1.21.1] Fabric API 0.116.18+1.21.1', loaders: ['fabric'], mcVersions: [], provides: [], depends: [], breaks: [] },
      hashes: { sha1: 'aaa', sha512: 'bbb', murmur2: 1 },
      source: { provider: 'modrinth', projectId: 'p', versionId: 'old', confidence: 'hash' },
      latest: { provider: 'modrinth', projectId: 'p', versionId: 'new', versionName: '0.116.18+1.21.1', fileName: 'x.jar', releaseType: 'release', date: '2026-01-01', sha1: 'ccc' },
      copyCount: 1,
      missing: [],
      conflicts: [],
      flags: []
    }
    assert.equal(mods.isOutdated(file), true)
    assert.equal(mods.isOutdated({ ...file, latest: { ...file.latest, versionId: 'old' } }), false)
    assert.equal(mods.isOutdated({ ...file, latest: { ...file.latest, sha1: 'aaa' } }), false)
    assert.equal(mods.isOutdated({ ...file, latest: undefined }), false)
  })

  test('health counts healthy mods over the total', async () => {
    const broken = instanceFolder('broken')
    fs.writeFileSync(path.join(broken, 'mods', 'broken.jar'), 'not a zip')
    const scanResult = await scan(broken)
    assert.equal(scanResult.summary.total, 1)
    assert.equal(scanResult.summary.healthy, 0)
    assert.equal(scanResult.summary.health, 0)
    assert.equal(scanResult.summary.categories.broken, 1)
  })
})

/* ------------------------------- health score ------------------------------ */

describe('health buckets', () => {
  /** Minimal ModFileInfo with a source and no problems. */
  function modFile(overrides = {}) {
    const fileName = overrides.fileName ?? 'mod.jar'
    return {
      relPath: `mods/${fileName}`,
      fileName,
      enabled: true,
      sizeBytes: 10,
      modified: 1,
      meta: {
        modId: 'mod',
        name: overrides.name ?? 'Mod',
        version: '1.0',
        loaders: ['fabric'],
        mcVersions: ['26.3'],
        provides: [],
        depends: [],
        breaks: []
      },
      copyCount: 1,
      missing: [],
      conflicts: [],
      flags: ['up-to-date'],
      compatibility: 'compatible',
      source: { provider: 'modrinth', projectId: 'p', versionId: 'v1', confidence: 'hash' },
      ...overrides
    }
  }

  const total = (summary) =>
    mods.HEALTH_ORDER.reduce((count, category) => count + summary.categories[category], 0)

  test('four up-to-date mods are 100% and fully green', () => {
    const summary = mods.summarizeMods([
      modFile({ fileName: 'a.jar' }),
      modFile({ fileName: 'b.jar' }),
      modFile({ fileName: 'c.jar' }),
      modFile({ fileName: 'd.jar' })
    ])
    assert.equal(summary.total, 4)
    assert.equal(summary.health, 100)
    assert.equal(summary.categories.healthy, 4)
    assert.equal(summary.categories.outdated, 0)
    assert.equal(total(summary), summary.total)
    assert.deepEqual(summary.issues, [])
  })

  test('three mods plus one outdated is 75% with one amber bucket', () => {
    const outdated = modFile({
      fileName: 'old.jar',
      name: 'Sodium',
      flags: ['outdated'],
      latest: {
        provider: 'modrinth',
        projectId: 'p',
        versionId: 'v2',
        versionName: '2.0',
        fileName: 'sodium.jar',
        releaseType: 'release',
        date: '2026-01-01',
        sha1: 'bbb'
      }
    })
    const summary = mods.summarizeMods([
      modFile({ fileName: 'a.jar' }),
      modFile({ fileName: 'b.jar' }),
      modFile({ fileName: 'c.jar' }),
      outdated
    ])
    assert.equal(summary.health, 75)
    assert.equal(summary.categories.outdated, 1)
    assert.equal(summary.categories.healthy, 3)
    assert.equal(total(summary), 4)
    assert.equal(summary.issues.length, 1)
    assert.match(summary.issues[0].reason, /Update available/)
  })

  test('three mods plus one incompatible is 75% with a red bucket', () => {
    const summary = mods.summarizeMods([
      modFile({ fileName: 'a.jar' }),
      modFile({ fileName: 'b.jar' }),
      modFile({ fileName: 'c.jar' }),
      modFile({
        fileName: 'bad.jar',
        name: 'Ancient',
        compatibility: 'incompatible',
        incompatible: 'Built for 1.21, this instance is 26.3.',
        compatibilityDetail: 'Built for 1.21, this instance is 26.3.'
      })
    ])
    assert.equal(summary.health, 75)
    assert.equal(summary.categories.incompatible, 1)
    assert.equal(total(summary), 4)
  })

  test('three mods plus one unverified is 75% with a grey bucket', () => {
    const summary = mods.summarizeMods([
      modFile({ fileName: 'a.jar' }),
      modFile({ fileName: 'b.jar' }),
      modFile({ fileName: 'c.jar' }),
      modFile({ fileName: 'mystery.jar', name: 'Mystery', compatibility: 'unknown' })
    ])
    assert.equal(summary.health, 75)
    assert.equal(summary.categories.unverified, 1)
    assert.equal(total(summary), 4)
  })

  test('a mod with no recognisable state still lands in exactly one bucket', () => {
    const sparse = { ...modFile({ fileName: 'weird.jar' }), compatibility: undefined, source: undefined, flags: [] }
    const category = mods.classifyMod(sparse)
    assert.ok(mods.HEALTH_ORDER.includes(category))
    assert.equal(category, 'local')
    const summary = mods.summarizeMods([sparse, modFile({ fileName: 'a.jar' })])
    assert.equal(total(summary), summary.total)
    assert.equal(summary.categories.local, 1)
  })

  test('local mods do not lower the score', () => {
    const summary = mods.summarizeMods([
      modFile({ fileName: 'a.jar' }),
      modFile({ fileName: 'local.jar', source: undefined })
    ])
    assert.equal(summary.health, 100)
    assert.equal(summary.categories.local, 1)
    assert.equal(total(summary), 2)
  })

  test('no mods shows no percentage instead of 0 or 100', () => {
    const summary = mods.summarizeMods([])
    assert.equal(summary.total, 0)
    assert.equal(summary.health, undefined)
    assert.equal(total(summary), 0)
  })

  test('the golden Fabric folder sums to its total', async () => {
    const result = await scan(goldenFolder('health-golden'), makeInstance())
    assert.equal(total(result.summary), result.summary.total)
    assert.equal(result.summary.health, 100)
  })
})

/* ---------------------------------- tasks ---------------------------------- */

describe('task service', () => {
  test('four downloads of one operation produce one card, not four', () => {
    const before = mods.tasks.list().length
    mods.tasks.syncDownloads(
      ['Sodium', 'Text Placeholder API', 'Mod Menu', 'Fabric API'].map((label, index) => ({
        id: `dl-${Date.now()}-${index}`,
        label,
        kind: 'mod',
        state: 'downloading',
        total: 100,
        received: 50,
        speed: 10,
        createdAt: Date.now()
      }))
    )
    assert.equal(mods.tasks.list().length, before, 'content transfers must not add cards')
  })

  test('finish always reaches done at 100%', () => {
    const id = mods.tasks.create({ title: 'Installing mods', kind: 'mods', instanceId: 'task-a' })
    mods.tasks.progress(id, { current: 1, total: 4, detail: 'Installing Sodium...' })
    mods.tasks.finish(id, '4 mods installed')
    const task = mods.tasks.get(id)
    assert.equal(task.state, 'done')
    assert.equal(task.percent, 100)
    assert.ok(task.endedAt)
  })

  test('a new phase reuses the finished card instead of duplicating it', () => {
    const key = 'instance:phase-test'
    mods.tasks.trackProgress(
      { key, title: 'Preparing Instance 1', kind: 'launch', instanceId: 'phase-1' },
      { stage: 'loader', current: 1, total: 1, detail: 'Loader ready' }
    )
    const first = mods.tasks.list().find((task) => task.instanceId === 'phase-1')
    assert.ok(first)
    mods.tasks.trackProgress({ key, title: 'Preparing Instance 1', kind: 'launch', instanceId: 'phase-1' }, { stage: 'done', current: 1, total: 1, done: true, detail: 'Ready' })
    mods.tasks.trackProgress(
      { key, title: 'Preparing Instance 1', kind: 'launch', instanceId: 'phase-1' },
      { stage: 'content', current: 0, total: 4, detail: 'Downloading mods' }
    )
    const cards = mods.tasks.list().filter((task) => task.instanceId === 'phase-1')
    assert.equal(cards.length, 1, 'one operation must stay one card')
    assert.equal(cards[0].state, 'running')
  })

  test('only mods require a restart', () => {
    assert.equal(mods.requiresRestart('mod'), true)
    for (const type of ['resourcepack', 'shader', 'datapack', 'world', 'modpack']) {
      assert.equal(mods.requiresRestart(type), false, `${type} must not ask for a restart`)
    }
    assert.ok(mods.reloadHint('resourcepack'))
    assert.equal(mods.reloadHint('world'), undefined)
  })

  test('a pending mod does not make a new resource pack pending too', () => {
    const items = [
      { key: 'mod:a', type: 'mod' },
      { key: 'rp:b', type: 'resourcepack' },
      { key: 'shader:c', type: 'shader' },
      { key: 'world:d', type: 'world' }
    ]
    assert.deepEqual(mods.restartSensitiveKeys(items, ['mod:a', 'rp:b', 'shader:c', 'world:d']), ['mod:a'])
    // Unknown keys never inherit the label from an earlier mod install.
    assert.deepEqual(mods.restartSensitiveKeys(items, ['gone:now']), [])
  })

  test('a task that stops reporting is marked as failed by the watchdog', () => {
    const id = mods.tasks.create({ title: 'Stuck install', kind: 'mods', instanceId: 'stuck' })
    mods.tasks.sweepStalled(Date.now() + 10 * 60 * 1000, 150 * 1000)
    const task = mods.tasks.get(id)
    assert.equal(task.state, 'error')
    assert.match(task.error, /No progress/)
  })
})

/* ----------------------- curseforge file matching ----------------------- */

describe('curseforge file filters', () => {
  test('quilt and legacy fabric accept Fabric builds', () => {
    const file = { gameVersions: ['1.21.1', 'Fabric', 'Client', 'Server'] }
    assert.equal(mods.cfLoaderOk(file, 'quilt'), true)
    assert.equal(mods.cfLoaderOk(file, 'legacyfabric'), true)
    assert.equal(mods.cfLoaderOk(file, 'fabric'), true)
    assert.equal(mods.cfLoaderOk(file, 'neoforge'), false)
    assert.equal(mods.cfLoaderOk(file, 'forge'), false)
    // Resource packs and worlds carry no loader tag: never refused.
    assert.equal(mods.cfLoaderOk({ gameVersions: ['1.21.1', 'Client'] }, 'forge'), true)
  })

  test('version tags match the 1.21 / 1.21.1 spellings both ways', () => {
    const file = { gameVersions: ['1.21', 'Fabric'] }
    assert.equal(mods.cfVersionOk(file, '1.21.1'), true)
    assert.equal(mods.cfVersionOk(file, '1.21'), true)
    assert.equal(mods.cfVersionOk(file, '1.20.1'), false)
    assert.equal(mods.cfVersionOk(file, '1.2'), false)
    assert.equal(mods.cfVersionOk({ gameVersions: ['Fabric'] }, '1.21.1'), true)
  })
})

/* ---------------------------- journal safety ---------------------------- */

describe('journal safety', () => {
  test('a failed replacement puts the installed jar back', () => {
    const root = instanceFolder('rollback')
    const installed = path.join(root, 'mods', 'sodium.jar')
    fs.writeFileSync(installed, Buffer.alloc(64, 1))
    const trash = path.join(root, '.unknow-trash', 'op-1', 'mods', 'sodium.jar')
    fs.mkdirSync(path.dirname(trash), { recursive: true })
    fs.renameSync(installed, trash)
    // The new build may already be on disk when the failure surfaces.
    fs.writeFileSync(installed, Buffer.alloc(32, 2))

    const restored = mods.restoreMoved(root, {
      from: 'mods/sodium.jar',
      to: '.unknow-trash/op-1/mods/sodium.jar'
    })
    assert.equal(restored, true)
    assert.equal(fs.readFileSync(installed).length, 64, 'the original jar must win')
    assert.equal(fs.existsSync(trash), false)

    // A path outside the instance is refused instead of deleting anything.
    assert.equal(mods.restoreMoved(root, { from: '../escape.jar', to: '.unknow-trash/op-1/mods/x.jar' }), false)
  })

  test('undo puts the Content row of the replaced jar back', () => {
    const id = 'content-restore'
    const row = {
      key: 'modrinth:sodium',
      provider: 'modrinth',
      projectId: 'sodium',
      type: 'mod',
      fileName: 'sodium-1.0.jar',
      relPath: 'mods/sodium-1.0.jar',
      versionId: 'v1',
      versionName: '1.0',
      enabled: true,
      installedAt: 1
    }
    // The update rewrote the row to the new build, then Undo reverted the jar.
    mods.contentStore.set({ [id]: [{ ...row, fileName: 'sodium-2.0.jar', relPath: 'mods/sodium-2.0.jar', versionId: 'v2', versionName: '2.0' }] })
    mods.restoreContentRows(id, [row])
    const rows = mods.contentStore.get()[id]
    assert.equal(rows.length, 1)
    assert.equal(rows[0].fileName, 'sodium-1.0.jar')
    assert.equal(rows[0].relPath, 'mods/sodium-1.0.jar')
    assert.equal(rows[0].versionId, 'v1')
    assert.equal(rows[0].versionName, '1.0')
  })
})

/* ------------------------- live update results ------------------------- */

describe('streamed update rows', () => {
  test('a known mod shows as checking until its newest build is resolved', async () => {
    const root = goldenFolder('streamed-rows')
    const result = await mods.scanInstanceMods(makeInstance(), root, { ...settings })
    const files = result.files.map((file) => ({
      ...file,
      source: { provider: 'modrinth', projectId: 'sodium', versionId: 'v1', confidence: 'hash' }
    }))

    const pending = mods.updateRowsFor(files, [])
    assert.equal(pending.length, files.length)
    assert.equal(pending.filter((row) => row.status === 'checking').length, files.length)
    assert.match(pending[0].detail, /Checking/)

    const resolved = mods.updateRowsFor(files, files.map((file) => file.relPath))
    assert.equal(resolved.some((row) => row.status === 'checking'), false)
    // A local jar keeps saying it is local, never "checking".
    const local = mods.updateRowsFor(files.map((file) => ({ ...file, source: undefined })), [])
    assert.equal(local.every((row) => row.status === 'local'), true)
  })

  test('the folder is listed before hashing or the network', async () => {
    const root = goldenFolder('streamed-phases')
    const phases = []
    const result = await mods.scanInstanceMods(
      makeInstance(),
      root,
      { ...settings },
      undefined,
      (partial) => phases.push(partial)
    )
    assert.ok(phases.length >= 1)
    assert.equal(phases[0].phase, 'local')
    assert.equal(phases[0].files.length, 4)
    assert.equal(result.files.length, 4)
  })

  test('an approximate project match is marked and left for the review', async () => {
    const root = goldenFolder('approximate-match')
    const result = await mods.scanInstanceMods(makeInstance(), root, { ...settings })
    const latest = {
      provider: 'modrinth',
      projectId: 'sodium',
      versionId: 'v2',
      versionName: '2.0.0',
      fileName: 'sodium-2.0.0.jar',
      releaseType: 'release',
      date: new Date().toISOString(),
      sha1: 'abc'
    }
    const files = result.files.map((file) => ({
      ...file,
      source: { provider: 'modrinth', projectId: 'sodium', versionId: 'v1', name: 'Sodium', confidence: 'name' },
      latest
    }))
    const checked = files.map((file) => file.relPath)
    const approximate = mods.updateRowsFor(files, checked)
    assert.equal(approximate[0].status, 'update')
    assert.match(approximate[0].detail, /approximate match/)

    const exact = mods.updateRowsFor(
      files.map((file) => ({ ...file, source: { ...file.source, confidence: 'hash' } })),
      checked
    )
    assert.doesNotMatch(exact[0].detail, /approximate match/)
  })
})

/* --------------------------- responsive scanning --------------------------- */

describe('responsive scanning', () => {
  test('the scan hands the event loop back while it reads jars', async () => {
    const root = instanceFolder('responsive-scan')
    for (let index = 0; index < 12; index += 1) {
      writeJar(path.join(root, 'mods', `mod-${index}.jar`), {
        'fabric.mod.json': fabricMeta({ id: `mod-${index}`, version: '1.0.0' })
      })
    }

    let finished = false
    let timerRan = false
    const scanning = scan(root).then((result) => {
      finished = true
      return result
    })
    // A timer is a later phase of the event loop: it can only run if reading
    // the folder gives the thread back instead of parsing every jar in a row.
    await new Promise((resolve) =>
      setTimeout(() => {
        timerRan = true
        resolve()
      }, 0)
    )
    assert.equal(timerRan, true)
    assert.equal(finished, false, 'the scan must let timers run before it finishes')

    const result = await scanning
    assert.equal(result.files.length, 12)
  })
})

/* ------------------------------ cancellation ------------------------------ */

describe('cancelling a scan', () => {
  test('a cancelled scan stops instead of finishing the work', async () => {
    const root = goldenFolder('cancelled-scan')
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      () => mods.scanInstanceMods(makeInstance(), root, { ...settings }, undefined, undefined, controller.signal),
      /Cancelled/
    )
  })

  test('a scan with a live signal still returns every mod', async () => {
    const root = goldenFolder('live-signal')
    const controller = new AbortController()
    const result = await mods.scanInstanceMods(
      makeInstance(),
      root,
      { ...settings },
      undefined,
      undefined,
      controller.signal
    )
    assert.equal(result.files.length, 4)
  })
})

/* ---------------------------- manifest reading ---------------------------- */

describe('manifest reading', () => {
  test('a manifest with a raw control character is still read', async () => {
    const root = instanceFolder('raw-control-char')
    const raw = (id, name) =>
      `{\n  "schemaVersion": 1,\n  "id": "${id}",\n  "version": "1.0.0",\n  "name": "${name}",\n  "description": "First line\nSecond line\tand a tab",\n  "depends": { "minecraft": ">=26.3- <26.4-" }\n}`
    const trio = [
      ['entity_model_features-3.3.12.jar', 'entity_model_features', 'Entity Model Features'],
      ['entity_sound_features-0.8.2.jar', 'entity_sound_features', 'Entity Sound Features'],
      ['entity_texture_features-7.2.8.jar', 'entity_texture_features', 'Entity Texture Features']
    ]
    for (const [file, id, name] of trio) {
      writeJar(path.join(root, 'mods', file), { 'fabric.mod.json': raw(id, name) })
    }
    const result = await scan(root)
    assert.deepEqual(
      result.files.map((file) => file.meta.modId).sort(),
      ['entity_model_features', 'entity_sound_features', 'entity_texture_features']
    )
    assert.equal(result.summary.broken, 0)
    // The invented "entity" id used to turn three mods into three copies.
    assert.equal(result.summary.duplicates, 0)
  })

  test('a BOM, a trailing comma and a Windows path are read, not guessed', () => {
    const text = '\uFEFF{"id":"example","path":"C:\\Users\\Sodium\\icon.png","list":[1,2,],}'
    assert.deepEqual(mods.parseTolerantJson(text), {
      id: 'example',
      path: 'C:\\Users\\Sodium\\icon.png',
      list: [1, 2]
    })
    // Damage beyond that is still a broken file, never a guess.
    assert.equal(mods.parseTolerantJson('{"id":'), null)
  })

  test('a jar without a manifest gets a name but never an invented mod id', () => {
    const file = path.join(work, 'entity_model_features-3.3.12.jar')
    writeJar(file, { 'assets/entity/note.txt': 'no manifest' })
    const parsed = mods.parseModFile(file, 'fabric')
    assert.equal(parsed.meta.modId, undefined)
    assert.match(parsed.meta.name, /entity model features/i)
    assert.equal(parsed.meta.version, '3.3.12')
  })
})

/* ------------------------------ file identity ------------------------------ */

describe('file identity', () => {
  const record = (fileName, extra = {}) => ({
    fileName,
    sizeBytes: 10,
    meta: { modId: undefined, loaders: [] },
    ...extra
  })

  test('the declared mod id is the identity', () => {
    const identity = mods.identityOf(record('anything.jar', { meta: { modId: ' Zeta ', loaders: ['Fabric'] } }))
    assert.equal(identity.modId, 'zeta')
    assert.equal(identity.key, 'm:zeta')
    assert.equal(identity.evidence, 'mod-id')
  })

  test('a name search is never identity', () => {
    const approximate = { provider: 'modrinth', projectId: 'sodium', confidence: 'name' }
    assert.equal(mods.confirmedSource(approximate), undefined)
    const identity = mods.identityOf(record('sodium.jar', { source: approximate }))
    assert.equal(identity.evidence, 'unknown')
    assert.equal(
      mods.sameMod(
        record('sodium.jar', { source: approximate }),
        record('sodium-extra.jar', { source: approximate })
      ),
      false
    )
  })

  test('a project matched by hash is identity even without metadata', () => {
    const source = { provider: 'curseforge', projectId: '394468', confidence: 'hash' }
    assert.equal(mods.confirmedSource(source), source)
    assert.equal(mods.identityOf(record('a.jar', { source })).key, 'p:curseforge:394468')
    assert.equal(mods.sameMod(record('a.jar', { source }), record('b.jar', { source })), true)
  })

  test('identical bytes are identity and two unknown jars are not', () => {
    const hashes = { sha1: 'abc', sha512: 'def', murmur2: 1 }
    assert.equal(mods.sameMod(record('one.jar', { hashes }), record('two.jar', { hashes })), true)
    const first = record('entity_model_features-1.jar')
    const second = record('entity_sound_features-1.jar')
    assert.notEqual(mods.identityOf(first).key, mods.identityOf(second).key)
    assert.equal(mods.sameMod(first, second), false)
  })
})

/* ---------------------------- installed index ---------------------------- */

describe('installed index', () => {
  const scannedFile = (relPath, extra = {}) => ({
    relPath,
    fileName: path.posix.basename(relPath),
    enabled: true,
    sizeBytes: 10,
    modified: 1,
    meta: { modId: undefined, loaders: [], mcVersions: [], provides: [], depends: [], breaks: [] },
    hashes: { sha1: 'abc', sha512: 'def', murmur2: 1 },
    copyCount: 1,
    missing: [],
    conflicts: [],
    flags: [],
    ...extra
  })

  test('a scan records every installed jar atomically', async () => {
    const root = goldenFolder('index-scan')
    const instance = makeInstance()
    await scan(root, instance)
    const index = mods.readInstalledIndex(root, instance.id)
    assert.equal(Object.keys(index.mods).length, 4)
    assert.equal(index.mods['mods/sodium.jar'].modId, 'sodium')
    assert.ok(index.mods['mods/sodium.jar'].sha1)
    assert.equal(fs.existsSync(`${mods.installedIndexPath(root)}.tmp`), false)
  })

  test('a corrupt or foreign index is ignored instead of failing the scan', () => {
    const root = instanceFolder('index-corrupt')
    fs.mkdirSync(path.join(root, '.unknow'), { recursive: true })
    fs.writeFileSync(mods.installedIndexPath(root), '{not json')
    assert.deepEqual(mods.readInstalledIndex(root, 'instance-1'), {
      version: 1,
      instanceId: 'instance-1',
      mods: {}
    })
    mods.writeInstalledIndex(root, mods.installedIndexFrom('instance-1', []))
    assert.deepEqual(mods.readInstalledIndex(root, 'instance-2'), {
      version: 1,
      instanceId: 'instance-2',
      mods: {}
    })
  })

  test('a cached source is only reused for the same bytes', () => {
    const root = instanceFolder('index-source')
    const instance = makeInstance()
    const source = { provider: 'modrinth', projectId: 'sodium', versionId: 'v1', confidence: 'hash' }
    mods.writeInstalledIndex(
      root,
      mods.installedIndexFrom(instance.id, [scannedFile('mods/sodium.jar', { source })])
    )
    const index = mods.readInstalledIndex(root, instance.id)
    const reused = mods.sourceFromIndex(index, { relPath: 'mods/sodium.jar', hashes: { sha1: 'abc' } })
    assert.equal(reused.provider, 'modrinth')
    assert.equal(reused.projectId, 'sodium')
    // A replaced file must not inherit the old identity.
    assert.equal(
      mods.sourceFromIndex(index, { relPath: 'mods/sodium.jar', hashes: { sha1: 'zzz' } }),
      undefined
    )
    // A source that was never confirmed by a hash is never stored at all.
    const approximate = mods.installedIndexFrom(instance.id, [
      scannedFile('mods/x.jar', { source: { provider: 'modrinth', projectId: 'x', confidence: 'name' } })
    ])
    assert.equal(approximate.mods['mods/x.jar'].source, undefined)
    assert.equal(fs.existsSync(`${mods.installedIndexPath(root)}.tmp`), false)
  })
})

/* ---------------------------- duplicate identity ---------------------------- */

/** A normalized file record, the shape the scanner produces. */
function modFile(fileName, modId, version, extra = {}) {
  return {
    relPath: 'mods/' + fileName,
    fileName,
    enabled: !fileName.endsWith('.disabled'),
    sizeBytes: 1024,
    modified: 1,
    meta: { modId, version, loaders: ['fabric'], mcVersions: [], provides: [], depends: [], breaks: [] },
    copyCount: 1,
    missing: [],
    conflicts: [],
    flags: [],
    ...extra
  }
}

describe('duplicate identity', () => {
  test('one mod matched by CurseForge and by Modrinth is one mod', () => {
    const groups = mods.duplicateGroups([
      modFile('sodium-fabric-0.9.4-beta.2+mc26.3.jar', 'sodium', '0.9.4-beta.2', {
        source: { provider: 'modrinth', projectId: 'AANobbMI', confidence: 'hash' }
      }),
      modFile('sodium-fabric-0.9.4-beta.2-mc26.3.jar', 'sodium', '0.9.4-beta.2', {
        source: { provider: 'curseforge', projectId: '394468', confidence: 'hash' }
      })
    ])
    assert.equal(groups.length, 1)
    assert.equal(groups[0].length, 2)
  })

  test('two different mod ids are two mods, whatever their file names', () => {
    const groups = mods.duplicateGroups([
      modFile('alpha-1.0.0.jar', 'alpha', '1.0.0'),
      modFile('alpha-extra-1.0.0.jar', 'beta', '1.0.0')
    ])
    assert.equal(groups.filter((group) => group.length > 1).length, 0)
  })

  test('a jar without metadata is never merged with a declared id', () => {
    const groups = mods.duplicateGroups([
      modFile('zeta-0.167.0-26.3.jar', 'zeta', '0.167.0-26.3'),
      modFile('zeta-0.167.0+26.3.jar', undefined, undefined)
    ])
    assert.equal(groups.length, 2)
    assert.equal(groups.filter((group) => group.length > 1).length, 0)
  })

  test('a jar without metadata is never merged with two different ids', () => {
    const groups = mods.duplicateGroups([
      modFile('alpha-1.0.0.jar', 'alpha', '1.0.0'),
      modFile('alpha-2.0.0.jar', 'beta', '2.0.0'),
      modFile('alpha-3.0.0-loose.jar', undefined, undefined)
    ])
    assert.equal(
      groups.length,
      3,
      groups.map((group) => group.map((entry) => entry.fileName).join(',')).join(' | ')
    )
  })

  test('provides never makes two mods copies of each other', () => {
    const groups = mods.duplicateGroups([
      modFile('fabric-api-0.168.0+26.3.jar', 'fabric-api', '0.168.0+26.3', {
        meta: {
          modId: 'fabric-api',
          version: '0.168.0+26.3',
          loaders: ['fabric'],
          mcVersions: [],
          provides: ['fabric'],
          depends: [],
          breaks: []
        }
      }),
      modFile('fabric-1.0.0.jar', 'fabric', '1.0.0')
    ])
    assert.equal(groups.filter((group) => group.length > 1).length, 0)
  })

  test('identical bytes are an exact copy even without metadata', () => {
    const groups = mods.duplicateGroups([
      modFile('mystery.jar', undefined, undefined, { hashes: { sha1: 'abc', sha512: 'def', murmur2: 1 } }),
      modFile('mystery-copy.jar', undefined, undefined, { hashes: { sha1: 'abc', sha512: 'def', murmur2: 1 } })
    ])
    assert.equal(groups.length, 1)
  })
})

describe('copy handling in a real folder', () => {
  test('a .jar.disabled next to its active jar is a disabled copy, never a duplicate', async () => {
    const root = instanceFolder('disabled-copy')
    writeJar(path.join(root, 'mods', 'sodium.jar'), JARS['sodium.jar'])
    writeJar(path.join(root, 'mods', 'sodium-older.jar.disabled'), {
      'fabric.mod.json': fabricMeta({ id: 'sodium', name: 'Sodium', version: '0.8.12+mc26.3' })
    })
    const instance = makeInstance()
    const result = await scan(root, instance)
    assert.equal(result.summary.duplicates, 0)
    assert.equal(result.summary.categories.disabled, 1)
    const copy = result.files.find((file) => file.fileName.endsWith('.disabled'))
    assert.equal(copy.disabledCopyOf, 'sodium.jar')
    const plan = await mods.planClean({ instance, scan: result, settings, taskId: 'disabled' })
    assert.equal(plan.changes.length, 0)
  })

  test('the leftover older build is found offline and the newest one is kept', async () => {
    const root = instanceFolder('leftovers')
    writeJar(path.join(root, 'mods', 'sodium-0.8.13+mc26.3.jar'), {
      'fabric.mod.json': fabricMeta({ id: 'sodium', name: 'Sodium', version: '0.8.13+mc26.3' })
    })
    writeJar(path.join(root, 'mods', 'sodium-0.8.12+mc26.3.jar'), {
      'fabric.mod.json': fabricMeta({ id: 'sodium', name: 'Sodium', version: '0.8.12+mc26.3' })
    })
    const leftovers = await mods.findLeftoverCopies(makeInstance(), root)
    assert.equal(leftovers.length, 1, JSON.stringify(leftovers))
    assert.equal(leftovers[0].fileName, 'sodium-0.8.12+mc26.3.jar')
    assert.equal(leftovers[0].kept, 'sodium-0.8.13+mc26.3.jar')
  })

  test('every mod falls in exactly one health category', async () => {
    const root = goldenFolder('invariant')
    const result = await scan(root)
    const counted = Object.values(result.summary.categories).reduce((total, value) => total + value, 0)
    assert.equal(counted, result.summary.total)
    const ok = result.files.filter((file) => mods.HEALTH_OK.includes(mods.classifyMod(file))).length
    assert.equal(result.summary.healthy, ok)
  })
})
