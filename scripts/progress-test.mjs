/**
 * Progress text: a known total gives a real percentage, an unknown one stays
 * indeterminate, and the count, speed and time left read the same everywhere.
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-progress-'))
const outfile = path.join(work, 'progress.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/shared/progress.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const progress = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

describe('progress percentages', () => {
  test('a known total gives a rounded percentage', () => {
    assert.equal(progress.progressPercent(1, 3), 33)
    assert.equal(progress.progressPercent(3, 3), 100)
  })

  test('an unknown or empty total stays indeterminate', () => {
    assert.equal(progress.progressPercent(0, 0), undefined)
    assert.equal(progress.progressPercent(undefined, 10), undefined)
    assert.equal(progress.progressPercent(5, Number.NaN), undefined)
  })

  test('a percentage never leaves 0-100', () => {
    assert.equal(progress.progressPercent(12, 10), 100)
    assert.equal(progress.progressPercent(-2, 10), 0)
  })
})

describe('progress counts', () => {
  test('counts name the item being downloaded', () => {
    assert.equal(progress.progressCount(2, 4, 'Sodium'), '2 of 4 · Sodium')
    assert.equal(progress.progressCount(2, 4), '2 of 4')
  })

  test('no total means no count', () => {
    assert.equal(progress.progressCount(2, 0), undefined)
    assert.equal(progress.progressCount(undefined, 4), undefined)
  })
})

describe('speed and time left', () => {
  test('speed is formatted in binary units', () => {
    assert.equal(progress.formatSpeed(512), '512 B/s')
    assert.equal(progress.formatSpeed(1024 * 1024 * 1.5), '1.5 MB/s')
    assert.equal(progress.formatSpeed(0), undefined)
  })

  test('time left reads in seconds, minutes and hours', () => {
    assert.equal(progress.formatEta(45), '45s left')
    assert.equal(progress.formatEta(90), '2 min left')
    assert.equal(progress.formatEta(3600), '1h left')
    assert.equal(progress.formatEta(3900), '1h 5m left')
    assert.equal(progress.formatEta(0), undefined)
  })
})
