/**
 * Design tokens for Unknow Launcher.
 *
 * The palette is midnight blue on near-black: the accent is a highlight, never
 * a background flood. Everything visual (surfaces, borders, type, radii,
 * motion) is defined here once, and applyTheme() publishes the values as CSS
 * variables so components and index.css never disagree with each other.
 *
 * Rules of the system:
 * - Three surface levels: 950 (window), 900 (panels), 800 (raised cards).
 * - Radii: 10 small, 14 cards, 22 hero panels. Nothing sharper than 8.
 * - Type: display face for headings and numbers, system sans for body,
 *   monospace only for logs.
 * - Brand gradients run active -> accent -> secondary; semantic colors keep
 *   their meaning and are never used for the identity.
 */

import type { AppSettings, ThemePalette } from '../../../shared/types'

export type ThemeId = 'midnight' | 'deep-ocean' | 'obsidian' | 'custom'

export interface ThemeSurface {
  950: string
  900: string
  850: string
  800: string
  750: string
  700: string
  600: string
  500: string
}

export interface ThemePreset {
  id: Exclude<ThemeId, 'custom'>
  label: string
  /** Main accent, used for buttons, active icons and focus. */
  accent: string
  /** Hover shade of the accent. */
  hover: string
  /** Pressed shade of the accent. */
  active: string
  /** Second brand stop (indigo side of the gradient). */
  secondary: string
  /** Third, lighter stop for small highlights. */
  fuchsia: string
  surface: ThemeSurface
}

const MIDNIGHT: ThemeSurface = {
  950: '#04060D',
  900: '#0A1020',
  850: '#0D1527',
  800: '#101A33',
  750: '#16223F',
  700: '#1D2C4E',
  600: '#243860',
  500: '#2E4573'
}

const DEEP_OCEAN: ThemeSurface = {
  950: '#03070D',
  900: '#061019',
  850: '#081723',
  800: '#0B1E2E',
  750: '#0F273A',
  700: '#143147',
  600: '#1A3D58',
  500: '#224C6B'
}

const OBSIDIAN: ThemeSurface = {
  950: '#050608',
  900: '#0A0C10',
  850: '#0D1016',
  800: '#111419',
  750: '#161A21',
  700: '#1D222B',
  600: '#252B36',
  500: '#2F3744'
}

type Rgb = { r: number; g: number; b: number }

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  const step = clamp(amount, 0, 1)
  return {
    r: from.r + (to.r - from.r) * step,
    g: from.g + (to.g - from.g) * step,
    b: from.b + (to.b - from.b) * step
  }
}

/**
 * The chosen background colour becomes the whole surface ramp: the window stays
 * near-black, the panels take the colour and the raised cards a lighter step,
 * so the text keeps the same 950..500 shape the presets have.
 */
function surfaceFrom(hex: string): ThemeSurface | null {
  const input = parseHex(hex)
  if (!input) return null
  // The tint is capped before the ramp is built: a bright colour (#2DD4BF,
  // white) would otherwise leave white-on-light panels. Clamping the lightness
  // keeps the 950..500 shape of the presets, so the AA text tokens stay above
  // 4.5:1 on every surface no matter which colour is typed.
  const hsl = rgbToHsl(input.r, input.g, input.b)
  const base = parseHex(hslToHex(hsl.h, hsl.s, clamp(hsl.l, 0.1, 0.32))) ?? input
  const black = { r: 4, g: 6, b: 13 }
  const white = { r: 255, g: 255, b: 255 }
  return {
    950: toHex(mix(base, black, 0.78)),
    900: toHex(mix(base, black, 0.6)),
    850: toHex(mix(base, black, 0.48)),
    800: toHex(mix(base, black, 0.34)),
    750: toHex(mix(base, black, 0.2)),
    700: toHex(mix(base, black, 0.08)),
    600: toHex(mix(base, white, 0.06)),
    500: toHex(mix(base, white, 0.16))
  }
}

export const THEME_PRESETS: Record<Exclude<ThemeId, 'custom'>, ThemePreset> = {
  midnight: {
    id: 'midnight',
    label: 'Midnight',
    accent: '#4C7DFF',
    hover: '#7FA2FF',
    active: '#3560E0',
    secondary: '#6C7BFF',
    fuchsia: '#A9C4FF',
    surface: MIDNIGHT
  },
  'deep-ocean': {
    id: 'deep-ocean',
    label: 'Deep Ocean',
    accent: '#3E8EF7',
    hover: '#6FB4FF',
    active: '#2A6FD0',
    secondary: '#5B8DEF',
    fuchsia: '#9BC7FF',
    surface: DEEP_OCEAN
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian',
    accent: '#6C7BFF',
    hover: '#93A0FF',
    active: '#4F5BE0',
    secondary: '#4C7DFF',
    fuchsia: '#A9C4FF',
    surface: OBSIDIAN
  }
}

export const THEME_ORDER: ThemeId[] = ['midnight', 'deep-ocean', 'obsidian', 'custom']

/** Default accent used by new installs and by the Appearance reset. */
export const DEFAULT_ACCENT = THEME_PRESETS.midnight.accent

/**
 * Preset ids stored by older builds. They all resolve to a blue preset so a
 * saved violet theme never leaves a purple screen behind after an update.
 */
const LEGACY_THEMES: Record<string, ThemeId> = {
  dark: 'midnight',
  midnight: 'midnight',
  medianoche: 'midnight',
  violeta: 'midnight',
  violet: 'midnight',
  magenta: 'midnight',
  orquidea: 'deep-ocean',
  orchid: 'deep-ocean',
  ultravioleta: 'obsidian',
  ultraviolet: 'obsidian',
  graphite: 'obsidian'
}

export function normalizeTheme(value: string | undefined): ThemeId {
  if (value && value in THEME_PRESETS) return value as ThemeId
  if (value === 'custom') return 'custom'
  return LEGACY_THEMES[value ?? ''] ?? 'midnight'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function parseHex(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim()
  const expanded = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  // `#RRGGBBAA` keeps its RGB here; the alpha travels with the theme.
  const value = expanded.length === 8 ? expanded.slice(0, 6) : expanded
  if (value.length !== 6) return null
  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  if (![r, g, b].every(Number.isFinite)) return null
  return { r, g, b }
}

function toHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const part = (value: number): string => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return { h, s, l }
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 1) + 1) % 1
  const sat = clamp(s, 0, 1)
  const light = clamp(l, 0, 1)
  if (sat === 0) {
    const gray = Math.round(light * 255)
    return toHex({ r: gray, g: gray, b: gray })
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
  const p = 2 * light - q
  const channel = (t: number): number => {
    let value = t
    if (value < 0) value += 1
    if (value > 1) value -= 1
    if (value < 1 / 6) return p + (q - p) * 6 * value
    if (value < 1 / 2) return q
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
    return p
  }
  return toHex({ r: channel(hue + 1 / 3) * 255, g: channel(hue) * 255, b: channel(hue - 1 / 3) * 255 })
}

/**
 * One accent colour in, a whole family out: hover lighter, active darker and
 * the indigo/highlight partners rotated around the same saturation. A custom
 * colour can never produce a stray orange chip because every variant comes
 * from this derivation.
 */
export function deriveAccent(hex: string): { accent: string; hover: string; active: string; secondary: string; fuchsia: string } {
  const rgb = parseHex(hex)
  if (!rgb) {
    return deriveAccent(DEFAULT_ACCENT)
  }
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b)
  const light = clamp(l, 0.42, 0.68)
  return {
    accent: toHex(rgb),
    hover: hslToHex(h, s, clamp(light + 0.1, 0, 0.82)),
    active: hslToHex(h, s, clamp(light - 0.08, 0.28, 0.72)),
    secondary: hslToHex(h + 0.055, clamp(s + 0.05, 0, 1), clamp(light + 0.04, 0, 0.78)),
    fuchsia: hslToHex(h + 0.085, clamp(s + 0.08, 0, 1), clamp(light + 0.06, 0, 0.8))
  }
}

/** Alpha of a `#RRGGBBAA` colour; 1 for every shorter hex. */
function alphaOf(hex: string): number {
  const clean = hex.replace('#', '').trim()
  if (clean.length !== 8) return 1
  const value = parseInt(clean.slice(6, 8), 16)
  if (!Number.isFinite(value)) return 1
  return Math.min(1, Math.max(0, value / 255))
}

/** Resolves the active palette for one settings snapshot. */
export function resolveTheme(
  settings: Pick<AppSettings, 'accent' | 'theme' | 'backgroundColor' | 'backgroundPaletteMode'>,
  palette?: ThemePalette | null
): {
  id: ThemeId
  label: string
  accent: string
  hover: string
  active: string
  secondary: string
  fuchsia: string
  surface: ThemeSurface
  /** Opacity the picker asked for; it tints the brand gradient and the glow. */
  alpha: number
} {
  const id = normalizeTheme(settings.theme)
  // The background colour belongs to the Custom theme only: the two rows that
  // set it are hidden for the presets, so a colour saved earlier can never
  // tint Midnight, Deep Ocean or Obsidian behind the user's back.
  const chosen =
    id === 'custom' && settings.backgroundColor ? surfaceFrom(settings.backgroundColor) : null
  const base =
    id === 'custom'
      ? {
          id,
          label: 'Custom',
          ...deriveAccent(settings.accent),
          surface: chosen ?? MIDNIGHT,
          alpha: alphaOf(settings.accent)
        }
      : (() => {
          const preset = THEME_PRESETS[id]
          return {
            id,
            label: preset.label,
            accent: preset.accent,
            hover: preset.hover,
            active: preset.active,
            secondary: preset.secondary,
            fuchsia: preset.fuchsia,
            surface: chosen ?? preset.surface,
            alpha: 1
          }
        })()
  // The image only tints the accent; the manual colour still wins.
  if (!palette || settings.backgroundPaletteMode === 'manual') return base
  return { ...base, ...deriveAccent(palette.accent), label: `${base.label} + image`, alpha: 1 }
}

export const tokens = {
  color: {
    surface: MIDNIGHT,
    accent: THEME_PRESETS.midnight.accent,
    text: {
      strong: '#EAF0FF',
      base: '#9FB0D6',
      // 5.6:1 on surface-900 and 5.1:1 on surface-800: AA for small text.
      muted: '#7C8CB0'
    },
    border: {
      base: 'rgba(120, 160, 255, 0.12)',
      strong: 'rgba(120, 160, 255, 0.24)'
    },
    state: {
      success: '#34D399',
      warning: '#FBBF24',
      danger: '#F87171',
      info: '#7FA2FF'
    }
  },
  // Compact scale: controls are 6 px, cards 8 px, panels 10 px. Nothing on
  // screen needs a 22 px corner, and the tighter radius reads calmer.
  radius: {
    sm: '6px',
    md: '8px',
    lg: '10px',
    xl: '12px',
    pill: '999px'
  },
  spacing: {
    /** 4px base scale; components use 1x..6x. */
    unit: 4,
    gutter: '24px',
    section: '28px'
  },
  shadow: {
    raise: '0 6px 18px -14px rgba(2, 4, 10, 0.9)',
    float: '0 16px 40px -26px rgba(2, 4, 10, 0.95)',
    accent: '0 8px 20px -14px rgba(76, 125, 255, 0.4)'
  },
  font: {
    // Sora gives headlines and counters their own voice; Inter carries the UI.
    display: "'Sora Variable', 'Sora', 'Segoe UI', system-ui, sans-serif",
    body: "'Inter Variable', 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
    mono: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace"
  },
  motion: {
    fast: '140ms cubic-bezier(0.22, 1, 0.36, 1)',
    base: '220ms cubic-bezier(0.22, 1, 0.36, 1)'
  }
} as const

function hexToChannels(hex: string): string | null {
  const rgb = parseHex(hex)
  if (!rgb) return null
  return `${rgb.r} ${rgb.g} ${rgb.b}`
}

/** WCAG contrast of white text over a solid colour. */
function whiteContrast(hex: string): number {
  const rgb = parseHex(hex)
  if (!rgb) return 21
  const channel = (value: number): number => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  const luminance = 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
  return 1.05 / (luminance + 0.05)
}

/**
 * Buttons put white labels on the brand gradient, so each stop is darkened
 * until it reaches AA. The hue stays the same, which keeps the midnight blue
 * sweep from the spec while the 12px labels stay readable.
 */
function legibleOnWhite(hex: string): string {
  const rgb = parseHex(hex)
  if (!rgb) return hex
  let current = { ...rgb }
  for (let step = 0; step < 24 && whiteContrast(toHex(current)) < 4.6; step += 1) {
    current = { r: current.r * 0.94, g: current.g * 0.94, b: current.b * 0.94 }
  }
  return toHex(current)
}

/**
 * Publishes the tokens as CSS custom properties. Called on boot and whenever
 * the theme changes, so CSS transitions between presets without a reload.
 */
export function applyTheme(
  settings: Pick<AppSettings, 'accent' | 'theme' | 'backgroundColor' | 'backgroundPaletteMode'>,
  palette?: ThemePalette | null
): void {
  try {
    const theme = resolveTheme(settings, palette)
    const root = document.documentElement.style

    const accent = hexToChannels(theme.accent)
    const hover = hexToChannels(theme.hover)
    const active = hexToChannels(theme.active)
    const secondary = hexToChannels(theme.secondary)
    const fuchsia = hexToChannels(theme.fuchsia)
    if (accent) root.setProperty('--accent', accent)
    if (hover) root.setProperty('--accent-hover', hover)
    if (active) root.setProperty('--accent-active', active)
    if (secondary) root.setProperty('--accent-2', secondary)
    if (fuchsia) root.setProperty('--accent-3', fuchsia)

    // Two forms per level: the hex one for plain CSS, and the channel triple
    // Tailwind's `ink` palette composes with its opacity modifier. Without the
    // triple, `bg-ink-800/60` could not follow the chosen background colour.
    for (const [level, value] of Object.entries(theme.surface)) {
      root.setProperty(`--surface-${level}`, value)
      const channels = hexToChannels(value)
      if (channels) root.setProperty(`--surface-${level}-rgb`, channels)
    }
    // 650 sits between 600 and 700 and has no preset entry of its own.
    const between = parseHex(theme.surface[600])
    const upper = parseHex(theme.surface[700])
    if (between && upper) {
      const middle = mix({ r: between.r, g: between.g, b: between.b }, { r: upper.r, g: upper.g, b: upper.b }, 0.5)
      root.setProperty('--surface-650-rgb', `${Math.round(middle.r)} ${Math.round(middle.g)} ${Math.round(middle.b)}`)
    }

    root.setProperty('--text-strong', tokens.color.text.strong)
    root.setProperty('--text-base', tokens.color.text.base)
    root.setProperty('--text-muted', tokens.color.text.muted)
    root.setProperty('--border-base', tokens.color.border.base)
    root.setProperty('--border-strong', tokens.color.border.strong)
    root.setProperty('--radius-sm', tokens.radius.sm)
    root.setProperty('--radius-md', tokens.radius.md)
    root.setProperty('--radius-lg', tokens.radius.lg)
    root.setProperty('--radius-xl', tokens.radius.xl)
    root.setProperty('--shadow-raise', tokens.shadow.raise)
    root.setProperty('--shadow-float', tokens.shadow.float)
    root.setProperty('--font-display', tokens.font.display)
    root.setProperty('--font-body', tokens.font.body)
    root.setProperty('--font-mono', tokens.font.mono)
    root.setProperty('--motion-fast', tokens.motion.fast)
    root.setProperty('--motion-base', tokens.motion.base)
    // The opacity from the picker tints the brand gradient and the glow. The
    // accent tokens stay opaque channel triples: every rule composes its own
    // opacity from them and a fourth channel here would break `rgb(a / b)`.
    const stop = (hex: string): string => {
      const rgb = parseHex(hex)
      if (!rgb) return hex
      return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${theme.alpha.toFixed(2)})`
    }
    const glow = parseHex(legibleOnWhite(theme.accent))
    root.setProperty('--accent-alpha', theme.alpha.toFixed(2))
    root.setProperty(
      '--gradient-brand',
      `linear-gradient(135deg, ${stop(legibleOnWhite(theme.active))} 0%, ${stop(legibleOnWhite(theme.accent))} 52%, ${stop(legibleOnWhite(theme.secondary))} 100%)`
    )
    root.setProperty(
      '--shadow-accent',
      glow
        ? `0 8px 20px -14px rgba(${glow.r}, ${glow.g}, ${glow.b}, ${(0.4 * theme.alpha).toFixed(2)})`
        : tokens.shadow.accent
    )

    document.documentElement.dataset.theme = theme.id
    document.documentElement.dataset.accent = theme.accent.replace('#', '')
  } catch (error) {
    console.error('Could not apply the theme tokens', error)
  }
}
