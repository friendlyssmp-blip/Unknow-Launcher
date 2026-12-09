/**
 * Icon sizing rules: what a slot asks for, what the service produces, and which
 * cache key a request names. These are the rules that keep a 400 px logo from
 * being decoded into a 34 px row.
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-image-url-'))
const outfile = path.join(work, 'image-url.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/shared/imageUrl.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const helpers = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

describe('width on an image URL', () => {
  test('adds the width as a query parameter', () => {
    assert.equal(helpers.withWidth('unknow://img/abc', 128), 'unknow://img/abc?w=128')
    assert.equal(helpers.withWidth('unknow://img/abc?a=1', 512), 'unknow://img/abc?a=1&w=512')
  })

  test('no width means the original file', () => {
    assert.equal(helpers.withWidth('unknow://img/abc'), 'unknow://img/abc')
    assert.equal(helpers.withWidth(undefined, 128), undefined)
  })
})

describe('reading a request back', () => {
  const key = 'a'.repeat(24)

  test('the cache key is read with or without a width', () => {
    assert.equal(helpers.imgKey(`unknow://img/${key}`), key)
    assert.equal(helpers.imgKey(`unknow://img/${key}?w=128`), key)
  })

  test('a malformed or foreign URL has no key', () => {
    assert.equal(helpers.imgKey('https://cdn.modrinth.com/data/x/icon.png'), null)
    assert.equal(helpers.imgKey('unknow://img/short'), null)
    assert.equal(helpers.imgKey(undefined), null)
    assert.equal(helpers.imgKey(`/media/${key}`), null)
  })

  test('the requested width is read back', () => {
    assert.equal(helpers.imgWidth(`unknow://img/${key}?w=128`), 128)
    assert.equal(helpers.imgWidth(`unknow://img/${key}`), 0)
  })
})

describe('thumbnail size', () => {
  test('a large picture is reduced to the requested width', () => {
    assert.equal(helpers.thumbnailWidth(400, helpers.ICON_WIDTH), 128)
    assert.equal(helpers.thumbnailWidth(1920, helpers.BANNER_WIDTH), 512)
  })

  test('a picture that already fits is served untouched', () => {
    assert.equal(helpers.thumbnailWidth(96, helpers.ICON_WIDTH), 0)
    assert.equal(helpers.thumbnailWidth(128, helpers.ICON_WIDTH), 0)
  })

  test('a nonsense size never produces a thumbnail', () => {
    assert.equal(helpers.thumbnailWidth(0, 128), 0)
    assert.equal(helpers.thumbnailWidth(400, 0), 0)
    assert.equal(helpers.thumbnailWidth(Number.NaN, 128), 0)
  })
})
