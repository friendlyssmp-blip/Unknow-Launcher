import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const outfile = path.join(os.tmpdir(), `unknow-letter-layout-${process.pid}.mjs`)
execFileSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'),
    path.join(root, 'src', 'shared', 'letterRows.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    `--outfile=${outfile}`
  ],
  { stdio: 'inherit' }
)
const { layoutLetterLogo, measureWord } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`)
test.after(() => fs.rmSync(outfile, { force: true }))

// Natural sizes of the real assets, in source pixels.
const metrics = {
  U: { width: 679, height: 1023 },
  N: { width: 765, height: 1024 },
  K: { width: 680, height: 1023 },
  O: { width: 680, height: 1023 },
  W: { width: 925, height: 1024 },
  L: { width: 595, height: 1024 },
  A: { width: 680, height: 1023 },
  C: { width: 680, height: 1024 },
  H: { width: 680, height: 1023 },
  E: { width: 680, height: 1024 },
  R: { width: 680, height: 1023 }
}

test('the title keeps its two words, in order', () => {
  const layout = layoutLetterLogo('UNKNOW LAUNCHER', metrics, { available: 1200, size: 92 })
  assert.equal(layout.rows.length, 2)
  assert.equal(layout.rows[0].word, 'UNKNOW')
  assert.equal(layout.rows[1].word, 'LAUNCHER')
  assert.equal(layout.stacked, false)
  assert.equal(layout.scale, 1)
})

test('repeated letters reuse one metric instead of doubling the width', () => {
  const single = measureWord(['N'], metrics, 100)
  const twice = measureWord(['N', 'N'], metrics, 100)
  assert.ok(Math.abs(twice - single * 2) < 0.001)
  const word = measureWord(['U', 'N', 'K', 'N', 'O', 'W'], metrics, 100)
  assert.ok(word > 0)
})

test('kerning shortens a pair', () => {
  const plain = measureWord(['L', 'A'], metrics, 100)
  const kerned = measureWord(['L', 'A'], metrics, 100, { LA: -0.02 })
  assert.ok(kerned < plain)
})

test('a narrow window either scales down or stacks, never stretches', () => {
  const wide = layoutLetterLogo('UNKNOW LAUNCHER', metrics, { available: 1200, size: 92 })
  const narrow = layoutLetterLogo('UNKNOW LAUNCHER', metrics, { available: 620, size: 92 })
  const phone = layoutLetterLogo('UNKNOW LAUNCHER', metrics, { available: 340, size: 92 })
  assert.ok(narrow.scale < 1 && narrow.scale >= 0.62)
  assert.equal(narrow.stacked, false)
  assert.equal(phone.stacked, true)
  assert.ok(phone.scale > 0 && phone.scale <= 1)
  for (const result of [wide, narrow, phone]) {
    for (const row of result.rows) assert.ok(row.width > 0 && Number.isFinite(row.width))
  }
})
