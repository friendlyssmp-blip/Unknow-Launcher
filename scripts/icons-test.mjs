/**
 * Icon resolution tests.
 *
 * The jar reader is pure Node (no Electron), so it is bundled with esbuild and
 * exercised here against jars generated in a temp folder. The cases are the
 * ones that used to fall back to the generated letter: an icon above the old
 * 256 KB cap, a declared path with "./" or backslashes, an icon that only
 * exists inside a nested jar, and a renamed text file.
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-icons-'))
// The bundle lives inside the project so `adm-zip` resolves from node_modules.
const cache = path.join(projectRoot, 'node_modules', '.cache', 'unknow-icons')
fs.mkdirSync(cache, { recursive: true })
const bundle = path.join(cache, 'jar.cjs')

await esbuild.build({
  entryPoints: [path.join(projectRoot, 'src/main/modtools/jar.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: bundle,
  external: ['adm-zip'],
  logLevel: 'silent'
})

const jar = require(bundle)

/** A real 1x1 PNG, padded when a test needs a large file. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

after(() => {
  fs.rmSync(work, { recursive: true, force: true })
  fs.rmSync(cache, { recursive: true, force: true })
})

function makeJar(name, build) {
  const file = path.join(work, name)
  const zip = new AdmZip()
  build(zip)
  zip.writeZip(file)
  return file
}

function fabricManifest(icon, id = 'skinlayers3d') {
  return JSON.stringify({ schemaVersion: 1, id, version: '1.0.0', name: 'Skin Layers 3D', icon })
}

describe('mod icons', () => {
  test('reads an icon above the old 256 KB cap', () => {
    const big = Buffer.concat([PNG, Buffer.alloc(350 * 1024)])
    const file = makeJar('big.zip', (zip) => {
      zip.addFile('fabric.mod.json', Buffer.from(fabricManifest('icon.png')))
      zip.addFile('icon.png', big)
    })
    const parsed = jar.parseJar(file, 'fabric')
    assert.ok(parsed.icon, 'the declared icon is read')
    assert.equal(parsed.icon.entry, 'icon.png')
    assert.ok(parsed.icon.bytes.length > 256 * 1024)
  })

  test('normalises "./" and backslashes in the declared path', () => {
    for (const declared of ['./assets/skinlayers3d/icon.png', 'assets\\skinlayers3d\\icon.png']) {
      const file = makeJar(`path-${declared.length}.zip`, (zip) => {
        zip.addFile('fabric.mod.json', Buffer.from(fabricManifest(declared)))
        zip.addFile('assets/skinlayers3d/icon.png', PNG)
      })
      const parsed = jar.parseJar(file, 'fabric')
      assert.ok(parsed.icon, `resolved ${declared}`)
      assert.equal(parsed.icon.entry, 'assets/skinlayers3d/icon.png')
    }
  })

  test('finds an icon declared only inside a nested jar', () => {
    const inner = new AdmZip()
    inner.addFile('fabric.mod.json', Buffer.from(fabricManifest('icon.png', 'embedded')))
    inner.addFile('icon.png', PNG)
    const file = makeJar('nested.zip', (zip) => {
      zip.addFile('fabric.mod.json', Buffer.from(fabricManifest('./missing.png', 'embedded')))
      zip.addFile('META-INF/jars/embedded.jar', inner.toBuffer())
    })
    const parsed = jar.parseJar(file, 'fabric')
    assert.ok(parsed.icon, 'the nested icon is used')
    assert.ok(parsed.icon.bytes.length > 0)
  })

  test('a text file named icon.png is not an icon', () => {
    const file = makeJar('fake.zip', (zip) => {
      zip.addFile('fabric.mod.json', Buffer.from(fabricManifest('icon.png')))
      zip.addFile('icon.png', Buffer.from('this is not an image, it is a readme'))
    })
    const parsed = jar.parseJar(file, 'fabric')
    assert.equal(parsed.icon, undefined)
  })

  test('an enormous file is skipped instead of decoded', () => {
    const huge = Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)])
    const file = makeJar('huge.zip', (zip) => {
      zip.addFile('fabric.mod.json', Buffer.from(fabricManifest('icon.png')))
      zip.addFile('icon.png', huge)
    })
    const parsed = jar.parseJar(file, 'fabric')
    assert.equal(parsed.icon, undefined)
  })
})
