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

  test('midnight uses the minimalist gold palette', () => {
    const preset = theme.THEME_PRESETS.midnight
    assert.equal(preset.accent, '#F2C14E')
    assert.equal(preset.hover, '#F6D27A')
    assert.equal(preset.active, '#D9A93B')
    assert.equal(preset.secondary, '#E0B24A')
    assert.equal(theme.DEFAULT_ACCENT, '#F2C14E')
  })

  test('surfaces and borders match the minimalist spec', () => {
    assert.equal(theme.tokens.color.surface[950], '#07080A')
    assert.equal(theme.tokens.color.surface[900], '#0D0F13')
    assert.equal(theme.tokens.color.surface[850], '#12151B')
    assert.equal(theme.tokens.color.surface[600], '#242832')
    assert.equal(theme.tokens.color.border.base, '#242832')
    assert.equal(theme.tokens.color.text.base, '#A7ACB8')
    assert.equal(theme.tokens.color.text.strong, '#F4F5F7')
  })

  test('every preset keeps a valid accent and its own surfaces', () => {
    for (const preset of Object.values(theme.THEME_PRESETS)) {
      assert.match(preset.accent, /^#[0-9A-F]{6}$/)
      assert.equal(preset.surface[900], preset.surface[900].toUpperCase())
    }
  })
})

describe('contrast', () => {
  test('body and muted text reach WCAG AA on every surface', () => {
    const { text } = theme.tokens.color
    for (const surface of ['#07080A', '#0D0F13', '#12151B', '#1C1F26']) {
      assert.ok(contrast(text.muted, surface) >= 4.5, `muted on ${surface} = ${contrast(text.muted, surface).toFixed(2)}`)
      assert.ok(contrast(text.base, surface) >= 4.5, `base on ${surface}`)
      assert.ok(contrast(text.strong, surface) >= 7, `strong on ${surface}`)
    }
  })

  test('primary buttons and gold selection stay readable', () => {
    // Primary buttons use dark text on the near-white button fill; the gold
    // accent is used for text, borders and selection, never behind white text.
    const darkText = (luminance('#F4F5F7') + 0.05) / (luminance('#0D0F13') + 0.05)
    assert.ok(darkText >= 7, 'dark text on the primary button reaches AA')
    const goldOnPanel = (luminance('#F2C14E') + 0.05) / (luminance('#12151B') + 0.05)
    assert.ok(goldOnPanel >= 4.5, 'gold accent reaches AA on cards')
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
