/**
 * Design tokens for Unknow Launcher.
 *
 * The palette is violet on a deep night background: the accent is a highlight,
 * never a background flood. Everything visual (surfaces, borders, type, radii,
 * motion) is defined here once, and applyTheme() publishes the values as CSS
 * variables so components and index.css never disagree with each other.
 *
 * Rules of the system:
 * - Three surface levels: 950 (window), 900 (panels), 800 (raised cards).
 * - Radii: 10 small, 14 cards, 22 hero panels. Nothing sharper than 8.
 * - Type: display face for headings and numbers, system sans for body,
 *   monospace only for logs.
 * - Brand gradients run brand → magenta; semantic colors keep their meaning.
 */

import type { AppSettings } from '../../../shared/types'

export type ThemeId = 'violeta' | 'magenta' | 'medianoche' | 'orquidea' | 'ultravioleta' | 'custom'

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
  id: ThemeId
  label: string
  /** Main accent, used for buttons, active icons and focus. */
  accent: string
  /** Second brand stop (magenta side of the gradient). */
  secondary: string
  /** Third, brighter stop for small highlights. */
  fuchsia: string
  surface: ThemeSurface
}

const NIGHT: ThemeSurface = {
  950: '#0a0712',
  900: '#120d1f',
  850: '#150f26',
  800: '#1a1330',
  750: '#211840',
  700: '#2a1e52',
  600: '#342765',
  500: '#433580'
}

const MIDNIGHT: ThemeSurface = {
  950: '#070a14',
  900: '#0c1120',
  850: '#101730',
  800: '#141c3a',
  750: '#1a2348',
  700: '#222c58',
  600: '#2b376b',
  500: '#3a4785'
}

export const THEME_PRESETS: Record<Exclude<ThemeId, 'custom'>, ThemePreset> = {
  violeta: {
    id: 'violeta',
    label: 'Violet',
    accent: '#8b5cf6',
    secondary: '#d946ef',
    fuchsia: '#ec4899',
    surface: NIGHT
  },
  magenta: {
    id: 'magenta',
    label: 'Magenta',
    accent: '#d946ef',
    secondary: '#a855f7',
    fuchsia: '#f472b6',
    surface: NIGHT
  },
  medianoche: {
    id: 'medianoche',
    label: 'Midnight',
    accent: '#6366f1',
    secondary: '#8b5cf6',
    fuchsia: '#c084fc',
    surface: MIDNIGHT
  },
  orquidea: {
    id: 'orquidea',
    label: 'Orchid',
    accent: '#c084fc',
    secondary: '#f472b6',
    fuchsia: '#fb7185',
    surface: NIGHT
  },
  ultravioleta: {
    id: 'ultravioleta',
    label: 'Ultraviolet',
    accent: '#7c3aed',
    secondary: '#a855f7',
    fuchsia: '#d946ef',
    surface: {
      950: '#08050f',
      900: '#0f0a1c',
      850: '#120c22',
      800: '#170f2e',
      750: '#1d1439',
      700: '#251a49',
      600: '#2e2159',
      500: '#3c2c72'
    }
  }
}

export const THEME_ORDER: ThemeId[] = ['violeta', 'magenta', 'medianoche', 'orquidea', 'ultravioleta', 'custom']

/** Default accent used by new installs and by the Appearance reset. */
export const DEFAULT_ACCENT = THEME_PRESETS.violeta.accent

/** Old installs stored these names; they map to the new presets. */
const LEGACY_THEMES: Record<string, ThemeId> = {
  dark: 'violeta',
  midnight: 'medianoche',
  graphite: 'medianoche'
}

export function normalizeTheme(value: string | undefined): ThemeId {
  if (value && value in THEME_PRESETS) return value as ThemeId
  if (value === 'custom') return 'custom'
  return LEGACY_THEMES[value ?? ''] ?? 'violeta'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function parseHex(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim()
  const value = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  if (value.length !== 6) return null
  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  if (![r, g, b].every(Number.isFinite)) return null
  return { r, g, b }
}

function toHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const part = (value: number): string => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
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
 * the magenta/fuchsia partners rotated around the same saturation. A custom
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

/** Resolves the active palette for one settings snapshot. */
export function resolveTheme(settings: Pick<AppSettings, 'accent' | 'theme'>): {
  id: ThemeId
  label: string
  accent: string
  hover: string
  active: string
  secondary: string
  fuchsia: string
  surface: ThemeSurface
} {
  const id = normalizeTheme(settings.theme)
  if (id === 'custom') {
    const derived = deriveAccent(settings.accent)
    return { id, label: 'Custom', ...derived, surface: NIGHT }
  }
  const preset = THEME_PRESETS[id]
  const derived = deriveAccent(preset.accent)
  return {
    id,
    label: preset.label,
    accent: derived.accent,
    hover: derived.hover,
    active: derived.active,
    secondary: preset.secondary,
    fuchsia: preset.fuchsia,
    surface: preset.surface
  }
}

export const tokens = {
  color: {
    surface: NIGHT,
    accent: THEME_PRESETS.violeta.accent,
    text: {
      strong: '#f4f0ff',
      base: '#b8abd9',
      // 5.4:1 on the surface and 4.8:1 on the raised panel: AA for small text.
      muted: '#8e82ab'
    },
    border: {
      base: 'rgba(167, 139, 250, 0.14)',
      strong: 'rgba(167, 139, 250, 0.28)'
    },
    state: {
      success: '#34d399',
      warning: '#fbbf24',
      danger: '#f87171',
      info: '#7dd3fc'
    }
  },
  radius: {
    sm: '10px',
    md: '14px',
    lg: '18px',
    xl: '22px',
    pill: '999px'
  },
  spacing: {
    /** 4px base scale; components use 1x..6x. */
    unit: 4,
    gutter: '24px',
    section: '28px'
  },
  shadow: {
    raise: '0 12px 32px -22px rgba(3, 1, 8, 0.95)',
    float: '0 24px 60px -30px rgba(3, 1, 8, 0.95)',
    accent: '0 12px 34px -16px rgba(139, 92, 246, 0.55)'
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
 * until it reaches AA. The hue stays the same, which keeps the violet to
 * magenta sweep from the spec while the 12px labels stay readable.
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
export function applyTheme(settings: Pick<AppSettings, 'accent' | 'theme'>): void {
  try {
    const theme = resolveTheme(settings)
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

    for (const [level, value] of Object.entries(theme.surface)) root.setProperty(`--surface-${level}`, value)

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
    root.setProperty(
      '--gradient-brand',
      `linear-gradient(135deg, ${legibleOnWhite(theme.active)} 0%, ${legibleOnWhite(theme.accent)} 52%, ${legibleOnWhite(theme.secondary)} 100%)`
    )
    root.setProperty('--shadow-accent', tokens.shadow.accent)

    document.documentElement.dataset.theme = theme.id
    document.documentElement.dataset.accent = theme.accent.replace('#', '')
  } catch (error) {
    console.error('Could not apply the theme tokens', error)
  }
}
