/**
 * Export selection suite: the rules the dialog, the picker and the node tests
 * share. Every count and every preset comes from here, so a wrong count would
 * show up twice.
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-export-'))

function bundle(entry, name) {
  const outfile = path.join(work, name)
  esbuild.buildSync({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    outfile,
    logLevel: 'silent'
  })
  return require(outfile)
}

const selection = bundle('src/shared/exportSelection.ts', 'export-selection.cjs')

after(() => fs.rmSync(work, { recursive: true, force: true }))

function item(key, extra = {}) {
  return { key, name: key, shareable: true, ...extra }
}

function plan() {
  return {
    name: 'Fabric Adventure',
    mcVersion: '1.21.1',
    loader: 'fabric',
    packVersion: '1.0.0',
    ramMb: 4096,
    configs: 3,
    options: true,
    sections: [
      {
        part: 'mods',
        title: 'Mods',
        bytes: 160,
        items: [
          item('alpha', { sizeBytes: 100 }),
          item('beta', { sizeBytes: 50 }),
          item('local-jar', { shareable: false, sizeBytes: 10 })
        ]
      },
      { part: 'resourcepacks', title: 'Resource packs', bytes: 0, items: [] },
      { part: 'shaders', title: 'Shaders', bytes: 0, items: [] },
      { part: 'datapacks', title: 'Data packs', bytes: 0, items: [] },
      {
        part: 'worlds',
        title: 'Worlds',
        bytes: 1000,
        items: [item('world-one', { sizeBytes: 1000 })]
      }
    ]
  }
}

describe('export selection', () => {
  test('a code leaves worlds and local jars out by default', () => {
    const state = selection.defaultContent(plan(), 'code')
    assert.deepEqual(state.keys.mods.sort(), ['alpha', 'beta'])
    assert.deepEqual(state.keys.worlds, [])
    assert.equal(selection.countOf(state, 'code'), 4)
    assert.equal(selection.sizeOf(plan(), state), 150)
  })

  test('a .zip carries the files themselves, local jar and world included', () => {
    const state = selection.defaultContent(plan(), 'zip')
    assert.deepEqual(state.keys.mods.sort(), ['alpha', 'beta', 'local-jar'])
    assert.deepEqual(state.keys.worlds, ['world-one'])
    assert.equal(selection.countOf(state, 'zip'), 6)
    assert.equal(selection.sizeOf(plan(), state), 1160)
  })

  test('a .mrpack keeps a local jar out until the licence box is ticked', () => {
    const source = plan()
    let state = selection.defaultContent(source, 'mrpack')
    assert.equal(selection.canTake(item('local-jar', { shareable: false }), 'mrpack', false), false)
    assert.equal(selection.canTake(item('local-jar', { shareable: false }), 'mrpack', true), true)
    assert.deepEqual(state.keys.mods.sort(), ['alpha', 'beta'])
    state = selection.withLocalMods(source, 'mrpack', state, true)
    assert.deepEqual(state.keys.mods.sort(), ['alpha', 'beta', 'local-jar'])
    // Mods, the world that a file export carries by default, configs and options.
    assert.equal(selection.countOf(state, 'mrpack'), 6)
    state = selection.withLocalMods(source, 'mrpack', state, false)
    assert.deepEqual(state.keys.mods.sort(), ['alpha', 'beta'])
  })

  test('nothing selected is custom, not "Mods only"', () => {
    const empty = selection.selectNone(selection.defaultContent(plan(), 'code'))
    assert.equal(selection.countOf(empty, 'code'), 0)
    assert.equal(selection.presetOf(plan(), 'code', empty), 'custom')
    const applied = selection.applyPreset(plan(), 'code', empty, 'mods')
    assert.deepEqual(applied.keys.mods.sort(), ['alpha', 'beta'])
    assert.equal(applied.configs, false)
    assert.equal(selection.presetOf(plan(), 'code', applied), 'mods')
  })

  test('presets move the boxes and the state together', () => {
    const source = plan()
    const modsConfigs = selection.applyPreset(
      source,
      'code',
      selection.defaultContent(source, 'code'),
      'mods-configs'
    )
    assert.equal(selection.presetOf(source, 'code', modsConfigs), 'mods-configs')
    assert.equal(modsConfigs.configs, true)
    assert.equal(modsConfigs.options, false)
    const everything = selection.applyPreset(
      source,
      'code',
      modsConfigs,
      'everything'
    )
    assert.equal(selection.presetOf(source, 'code', everything), 'everything')
    assert.equal(everything.options, true)
  })

  test('Select all follows the search, None clears every section', () => {
    const source = plan()
    const empty = selection.selectNone(selection.defaultContent(source, 'code'))
    const searched = selection.selectEvery(source, 'code', empty, 'bet')
    assert.deepEqual(searched.keys.mods, ['beta'])
    assert.equal(searched.configs, true)
    const all = selection.selectEvery(source, 'code', empty, '')
    assert.deepEqual(all.keys.mods.sort(), ['alpha', 'beta'])
    assert.equal(selection.countOf(all, 'code'), 4)
  })

  test('a section toggle only touches the visible rows', () => {
    const source = plan()
    const state = selection.defaultContent(source, 'code')
    const off = {
      ...state,
      keys: selection.toggleKeys(state.keys, 'mods', ['alpha', 'beta'], false)
    }
    assert.deepEqual(off.keys.mods, [])
    const on = { ...off, keys: selection.toggleKeys(off.keys, 'mods', ['beta'], true) }
    assert.deepEqual(on.keys.mods, ['beta'])
  })

  test('shift-click covers the range, backwards or with no anchor', () => {
    assert.deepEqual(selection.rangeKeys(['a', 'b', 'c', 'd'], 'd', 'b'), ['b', 'c', 'd'])
    assert.deepEqual(selection.rangeKeys(['a', 'b', 'c', 'd'], 'a', 'c'), ['a', 'b', 'c'])
    assert.deepEqual(selection.rangeKeys(['a', 'b', 'c'], null, 'b'), ['b'])
    assert.deepEqual(selection.rangeKeys(['a', 'b', 'c'], 'gone', 'b'), ['b'])
  })

  test('parts follow the path: a code and a .mrpack never list worlds', () => {
    assert.deepEqual(selection.partsFor('code'), [
      'mods',
      'resourcepacks',
      'shaders',
      'datapacks'
    ])
    assert.equal(selection.partsFor('mrpack').includes('worlds'), true)
    assert.equal(selection.partsFor('zip').includes('worlds'), true)
  })

  test('search matches a name or a version, case-insensitively', () => {
    assert.equal(selection.matchesSearch({ key: 'x', name: 'Sodium', version: '0.5.11', shareable: true }, 'sod'), true)
    assert.equal(selection.matchesSearch({ key: 'x', name: 'Sodium', version: '0.5.11', shareable: true }, '0.5'), true)
    assert.equal(selection.matchesSearch({ key: 'x', name: 'Sodium', version: '0.5.11', shareable: true }, 'iris'), false)
  })
})
