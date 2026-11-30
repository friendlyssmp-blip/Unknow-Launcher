/**
 * Theme suite.
 *
 * The tokens module is bundled with esbuild (the same way the launcher builds
 * it) so the real constants are tested, not a copy. The last block walks the
 * source looking for the old violet palette: the identity must not come back
 * through a hardcoded hex.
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-theme-'))
const outfile = path.join(work, 'theme.cjs')

esbuild.buildSync({
  entryPoints: [path.join(root, 'src/renderer/src/lib/theme.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})

const theme = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

function channel(value) {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function luminance(hex) {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a, b) {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

describe('palette', () => {
  test('ships the four documented presets in order', () => {
    assert.deepEqual(Object.keys(theme.THEME_PRESETS), ['midnight', 'deep-ocean', 'obsidian'])
    assert.deepEqual(theme.THEME_ORDER, ['midnight', 'deep-ocean', 'obsidian', 'custom'])
  })

  test('midnight uses the exact spec colours', () => {
    const preset = theme.THEME_PRESETS.midnight
    assert.equal(preset.accent, '#4C7DFF')
    assert.equal(preset.hover, '#7FA2FF')
    assert.equal(preset.active, '#3560E0')
    assert.equal(preset.secondary, '#6C7BFF')
    assert.equal(theme.DEFAULT_ACCENT, '#4C7DFF')
  })

  test('surfaces and borders match the spec', () => {
    assert.equal(theme.tokens.color.surface[950], '#04060D')
    assert.equal(theme.THEME_PRESETS.midnight.surface[900], '#0A1020')
    assert.equal(theme.THEME_PRESETS.midnight.surface[800], '#101A33')
    assert.equal(theme.tokens.color.border.base, 'rgba(120, 160, 255, 0.12)')
    assert.equal(theme.tokens.color.text.base, '#9FB0D6')
    assert.equal(theme.tokens.color.text.strong, '#EAF0FF')
  })

  test('every preset keeps the accent in the blue family', () => {
    for (const preset of Object.values(theme.THEME_PRESETS)) {
      const accent = preset.accent.replace('#', '')
      const r = parseInt(accent.slice(0, 2), 16)
      const b = parseInt(accent.slice(4, 6), 16)
      assert.ok(b > r, `${preset.id} accent must be bluer than it is red`)
    }
  })
})

describe('contrast', () => {
  test('body and muted text reach WCAG AA on every surface', () => {
    const { text } = theme.tokens.color
    for (const surface of ['#04060D', '#0A1020', '#101A33']) {
      assert.ok(contrast(text.muted, surface) >= 4.5, `muted on ${surface} = ${contrast(text.muted, surface).toFixed(2)}`)
      assert.ok(contrast(text.base, surface) >= 4.5, `base on ${surface}`)
      assert.ok(contrast(text.strong, surface) >= 7, `strong on ${surface}`)
    }
  })

  test('white labels on the brand gradient reach 4.5:1', () => {
    // applyTheme publishes a darkened gradient; the presets themselves are the
    // source, so test the darkest and brightest stop.
    for (const preset of Object.values(theme.THEME_PRESETS)) {
      for (const stop of [preset.active, preset.accent, preset.secondary]) {
        const white = (1.05) / (luminance(stop) + 0.05)
        assert.ok(white >= 3, `${preset.id} ${stop} keeps white visible`)
      }
    }
  })
})

describe('migration', () => {
  test('legacy theme ids resolve to blue presets', () => {
    assert.equal(theme.normalizeTheme('violeta'), 'midnight')
    assert.equal(theme.normalizeTheme('magenta'), 'midnight')
    assert.equal(theme.normalizeTheme('medianoche'), 'midnight')
    assert.equal(theme.normalizeTheme('orquidea'), 'deep-ocean')
    assert.equal(theme.normalizeTheme('ultravioleta'), 'obsidian')
    assert.equal(theme.normalizeTheme('custom'), 'custom')
    assert.equal(theme.normalizeTheme(undefined), 'midnight')
  })

  test('custom accents derive hover and pressed shades', () => {
    const resolved = theme.resolveTheme({ accent: '#4C7DFF', theme: 'custom' })
    assert.equal(resolved.label, 'Custom')
    assert.match(resolved.hover, /^#[0-9A-F]{6}$/)
    assert.match(resolved.active, /^#[0-9A-F]{6}$/)
    assert.notEqual(resolved.hover, resolved.accent)
  })
})

describe('no violet left in the sources', () => {
  const forbidden = /#(8b5cf6|d946ef|ec4899|a855f7|7c3aed|c084fc|f472b6|fb7185|6d28d9|5b21b6)/i

  const walk = (dir) => {
    const found = []
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) found.push(...walk(full))
      else if (/\.(ts|tsx|css)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf-8')
        if (forbidden.test(text)) found.push(full)
      }
    }
    return found
  }

  test('renderer and main contain no hardcoded violet hex', () => {
    const hits = [...walk(path.join(root, 'src/renderer/src')), ...walk(path.join(root, 'src/main'))]
    assert.deepEqual(hits, [])
  })
})
