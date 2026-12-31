import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(path.join(tmpdir(), 'unknow-matrix-'))
const outfile = path.join(dir, 'loaderMatrix.mjs')
await build({
  entryPoints: ['src/shared/loaderMatrix.ts'],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent'
})
const matrix = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`)

test('Fabric 1.12.2 comes from Legacy Fabric and is still called Fabric', () => {
  const result = matrix.buildLoaderMatrix('1.12.2', { fabric: 0, legacyfabric: 7 })
  assert.equal(result.fabric.available, true)
  assert.equal(result.fabric.legacy, true)
  assert.equal(result.fabric.label, 'Fabric')
  assert.equal(result.quilt.available, false)
})

test('Fabric 1.8.9 is available through Legacy Fabric', () => {
  const result = matrix.buildLoaderMatrix('1.8.9', { fabric: 0, legacyfabric: 3 })
  assert.equal(result.fabric.available, true)
  assert.equal(result.fabric.legacy, true)
})

test('Fabric 1.20.1 uses modern Fabric', () => {
  const result = matrix.buildLoaderMatrix('1.20.1', { fabric: 12, legacyfabric: 0 })
  assert.equal(result.fabric.available, true)
  assert.equal(result.fabric.legacy, false)
  assert.equal(result.neoforge.available, false)
})

test('26.3 accepts Fabric and NeoForge builds', () => {
  const result = matrix.buildLoaderMatrix('26.3', { fabric: 4, neoforge: 2, forge: 1 })
  assert.equal(result.fabric.available, true)
  assert.equal(result.neoforge.available, true)
  assert.equal(result.forge.available, true)
})

test('an unsupported version suggests only what really exists', () => {
  const result = matrix.buildLoaderMatrix('1.2.3', {})
  assert.equal(result.fabric.available, false)
  assert.equal(result.quilt.available, false)
  assert.equal(result.neoforge.available, false)
  assert.equal(result.forge.available, false)
  assert.deepEqual(matrix.suggestedLoaders(result), ['vanilla'])
  assert.equal(matrix.suggestionLabel(matrix.suggestedLoaders(result)), 'Vanilla')
})

test('NeoForge is closed before 1.20.2 even if the API answers', () => {
  const result = matrix.buildLoaderMatrix('1.19.2', { neoforge: 5 })
  assert.equal(result.neoforge.available, false)
})

test('suggestions never name unavailable loaders', () => {
  const result = matrix.buildLoaderMatrix('1.7.10', { forge: 1 })
  assert.deepEqual(matrix.suggestedLoaders(result), ['forge', 'vanilla'])
  assert.equal(matrix.suggestionLabel(matrix.suggestedLoaders(result)), 'Forge or Vanilla')
})

test('Forge 1.5.2 and older is disabled with Not available', () => {
  const result = matrix.buildLoaderMatrix('1.5.2', { forge: 12 })
  assert.equal(result.forge.available, false)
  assert.match(result.forge.note, /^Not available for 1\.5\.2/)
})

test('NeoForge exists from 1.20.1', () => {
  const before = matrix.buildLoaderMatrix('1.20', { neoforge: 0 })
  assert.equal(before.neoforge.available, false)
  assert.equal(before.neoforge.note, 'Not available for 1.20')
  const at = matrix.buildLoaderMatrix('1.20.1', { neoforge: 4 })
  assert.equal(at.neoforge.available, true)
})

test('Quilt starts at 1.14', () => {
  const old = matrix.buildLoaderMatrix('1.13.2', { quilt: 2 })
  assert.equal(old.quilt.available, false)
  assert.equal(old.quilt.note, 'Not available for 1.13.2')
  const modern = matrix.buildLoaderMatrix('1.14.4', { quilt: 2 })
  assert.equal(modern.quilt.available, true)
})

test.after(() => {
  rmSync(dir, { recursive: true, force: true })
})
