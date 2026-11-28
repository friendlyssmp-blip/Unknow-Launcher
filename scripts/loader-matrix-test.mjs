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
  const result = matrix.buildLoaderMatrix('1.2.3', { forge: 1 })
  assert.deepEqual(matrix.suggestedLoaders(result), ['forge', 'vanilla'])
  assert.equal(matrix.suggestionLabel(matrix.suggestedLoaders(result)), 'Forge or Vanilla')
})

test.after(() => {
  rmSync(dir, { recursive: true, force: true })
})
