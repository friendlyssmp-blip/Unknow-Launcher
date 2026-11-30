/**
 * Settings schema suite: a settings.json from any older build must come out
 * complete, valid and free of retired keys.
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-settings-'))
const outfile = path.join(work, 'schema.cjs')

esbuild.buildSync({
  entryPoints: [path.join(root, 'src/shared/settingsSchema.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})

const schema = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

describe('migration', () => {
  test('an empty file becomes the full default snapshot', () => {
    const result = schema.migrateSettings({})
    assert.equal(result.settings.theme, 'midnight')
    assert.equal(result.settings.accent, '#4C7DFF')
    assert.equal(result.settings.moonEnabled, true)
    assert.equal(result.settings.parallelDownloads, 4)
    assert.equal(result.migrated, true)
  })

  test('a violet build is moved to the new palette', () => {
    const result = schema.migrateSettings({ theme: 'violeta', accent: '#8b5cf6' })
    assert.equal(result.settings.theme, 'midnight')
    assert.equal(result.settings.accent, '#4C7DFF')
    assert.ok(result.notes.some((note) => note.includes('violeta')))
    assert.equal(result.migrated, true)
  })

  test('retired keys never survive the migration', () => {
    const result = schema.migrateSettings({ autoBackup: true, autoUpdate: false, settingsVersion: 1 })
    assert.equal('autoBackup' in result.settings, false)
    assert.equal('autoUpdate' in result.settings, false)
    assert.equal('settingsVersion' in result.settings, false)
  })

  test('numbers are clamped and booleans are validated', () => {
    const result = schema.migrateSettings({
      parallelDownloads: 99,
      ramMinMb: 4096,
      ramMaxMb: 2048,
      starDensity: 'bright',
      backgroundIntensity: -3,
      window: { width: 10, height: 99999, maximized: 'yes' }
    })
    assert.equal(result.settings.parallelDownloads, 8)
    assert.equal(result.settings.ramMaxMb, 4096, 'max heap is raised to the minimum')
    assert.equal(result.settings.starDensity, 0.8, 'a string falls back to the default')
    assert.equal(result.settings.backgroundIntensity, 0)
    assert.equal(result.settings.window.width, 320)
    assert.equal(result.settings.window.height, 4320)
    assert.equal(result.settings.window.maximized, false)
  })

  test('an invalid accent falls back instead of painting nothing', () => {
    assert.equal(schema.sanitizeHex('rgb(1,2,3)', '#4C7DFF'), '#4C7DFF')
    assert.equal(schema.sanitizeHex('#abc', '#4C7DFF'), '#ABC')
    assert.equal(schema.migrateSettings({ theme: 'custom', accent: 'blue' }).settings.accent, '#4C7DFF')
  })
})

describe('export and import', () => {
  const defaults = schema.migrateSettings({}).settings

  test('an exported file round-trips without notes', () => {
    const file = schema.buildSettingsFile(defaults)
    assert.equal(file.format, 'unknow-launcher-settings')
    assert.equal(file.version, schema.SETTINGS_SCHEMA_VERSION)
    const result = schema.readSettingsFile(JSON.stringify(file))
    assert.deepEqual(result.notes, [])
    assert.equal(result.settings.theme, defaults.theme)
    assert.equal(result.settings.accent, defaults.accent)
  })

  test('a bare settings object is accepted', () => {
    const result = schema.readSettingsFile(JSON.stringify({ theme: 'obsidian' }))
    assert.equal(result.settings.theme, 'obsidian')
  })

  test('a backup from a newer build warns instead of failing', () => {
    const result = schema.readSettingsFile(
      JSON.stringify({ format: 'unknow-launcher-settings', version: 99, settings: { theme: 'midnight' } })
    )
    assert.ok(result.notes.some((note) => note.includes('newer build')))
  })

  test('a broken file explains itself in plain language', () => {
    assert.throws(() => schema.readSettingsFile('not json'), /not a settings backup/)
    assert.throws(() => schema.readSettingsFile('[]'), /not a settings backup/)
  })
})
