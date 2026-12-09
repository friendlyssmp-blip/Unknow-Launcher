/**
 * What the icon service reads from an image header before deciding whether to
 * build a thumbnail: the real format (a .png URL can serve WebP) and whether it
 * is animated (an animated logo must not be frozen at banner size).
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-image-format-'))
const outfile = path.join(work, 'image-format.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/shared/imageFormat.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const format = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

const pad = (bytes, size = 64) => {
  const buffer = Buffer.alloc(size)
  Buffer.from(bytes).copy(buffer)
  return buffer
}

const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0])

function gifHeader() {
  // GIF89a, 2x2, no global colour table.
  return [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 2, 0, 2, 0, 0, 0, 0]
}

function gifFrame() {
  // Image descriptor + LZW minimum code size + empty data + block end.
  return [0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 0]
}

function gif(buffer) {
  return pad(buffer, Math.max(64, buffer.length))
}

const STATIC_GIF = gif([...gifHeader(), ...gifFrame(), 0x3b])
const TWO_FRAME_GIF = gif([...gifHeader(), ...gifFrame(), ...gifFrame(), 0x3b])
const LOOPING_GIF = gif([
  ...gifHeader(),
  0x21,
  0xff,
  0x0b,
  ...Buffer.from('NETSCAPE2.0', 'ascii'),
  0x03,
  0x01,
  0x00,
  0x00,
  0x00,
  ...gifFrame(),
  0x3b
])

function webp({ animated }) {
  const buffer = Buffer.alloc(64)
  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(56, 4)
  buffer.write('WEBP', 8, 'ascii')
  buffer.write('VP8X', 12, 'ascii')
  buffer.writeUInt32LE(10, 16)
  buffer[20] = animated ? 0x02 : 0x00
  return buffer
}

describe('image format', () => {
  test('the real format comes from the bytes, not the URL', () => {
    assert.equal(format.imageFormat(PNG), 'png')
    assert.equal(format.imageFormat(JPEG), 'jpeg')
    assert.equal(format.imageFormat(STATIC_GIF), 'gif')
    assert.equal(format.imageFormat(webp({ animated: false })), 'webp')
  })

  test('an unknown or truncated buffer is not an image', () => {
    assert.equal(format.imageFormat(Buffer.alloc(4)), 'unknown')
    assert.equal(format.imageFormat(Buffer.from('this is not an image at all')), 'unknown')
  })

  test('every format has the mime its decoder expects', () => {
    assert.equal(format.mimeFor('webp'), 'image/webp')
    assert.equal(format.mimeFor('gif'), 'image/gif')
    assert.equal(format.mimeFor('avif'), 'image/avif')
    assert.equal(format.mimeFor('unknown'), 'application/octet-stream')
  })
})

describe('animation detection', () => {
  test('a still picture is not animated', () => {
    assert.equal(format.isAnimatedImage(PNG), false)
    assert.equal(format.isAnimatedImage(JPEG), false)
    assert.equal(format.isAnimatedImage(STATIC_GIF), false)
    assert.equal(format.isAnimatedImage(webp({ animated: false })), false)
  })

  test('a GIF with two frames is animated', () => {
    assert.equal(format.isAnimatedImage(TWO_FRAME_GIF), true)
  })

  test('a GIF with a Netscape loop block is animated', () => {
    assert.equal(format.isAnimatedImage(LOOPING_GIF), true)
  })

  test('a WebP with the ANIM flag is animated', () => {
    assert.equal(format.isAnimatedImage(webp({ animated: true })), true)
  })
})
