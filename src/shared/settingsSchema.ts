/**
 * Versioned settings schema.
 *
 * Every value read from disk or from an imported file passes through here, so
 * a settings.json written by an older build can never reach the UI with a
 * retired key, a violet theme id or a string where a number belongs. Keeping
 * this file free of Electron imports is what lets the test suite run it in
 * plain Node.
 */

import { DEFAULT_SETTINGS } from './defaults'
import type { AppSettings } from './types'

/** Bumped whenever the shape of settings.json changes. */
export const SETTINGS_SCHEMA_VERSION = 2

/** Themes that older builds stored; all of them land on a blue preset. */
const LEGACY_THEMES: Record<string, AppSettings['theme']> = {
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

const THEMES: AppSettings['theme'][] = ['midnight', 'deep-ocean', 'obsidian', 'custom']
const AFTER_LAUNCH: AppSettings['afterLaunch'][] = ['keep', 'minimize', 'close']
const ANIMATION_MODES: AppSettings['animationMode'][] = ['full', 'reduced', 'paused']
const CHANNELS: AppSettings['modtoolsChannel'][] = ['release', 'beta', 'alpha']

const BOUNDS: Record<string, [number, number]> = {
  glowIntensity: [0, 1],
  backgroundIntensity: [0, 1],
  starDensity: [0, 1],
  starBrightness: [0, 1],
  backgroundBlur: [0, 24],
  backgroundDim: [0, 1],
  ramMinMb: [512, 65536],
  ramMaxMb: [512, 131072],
  resolutionWidth: [320, 7680],
  resolutionHeight: [240, 4320],
  parallelDownloads: [1, 8],
  watchBackupSeconds: [0, 300],
  maxBackups: [0, 50],
  updateIntervalMinutes: [0, 1440]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clampNumber(value: unknown, fallback: number, bounds?: [number, number]): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  if (!bounds) return numeric
  return Math.min(bounds[1], Math.max(bounds[0], Math.round(numeric)))
}

/** `#RGB`, `#RRGGBB` and the `#RRGGBBAA` the picker writes are accepted. */
export function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const clean = value.trim()
  return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(clean) ? clean.toUpperCase() : fallback
}

function pickEnum<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === 'string' && (allowed as string[]).includes(value) ? (value as T) : fallback
}

export interface MigrationResult {
  settings: AppSettings
  /** True when the input was written by an older build or was incomplete. */
  migrated: boolean
  /** Human-readable notes about what changed, for the import toast. */
  notes: string[]
}

/**
 * Takes anything that claims to be settings and returns a complete, valid
 * snapshot. Retired keys (autoBackup, autoUpdate, settingsVersion) are simply
 * absent from the result because only known keys are copied.
 */
export function migrateSettings(raw: unknown): MigrationResult {
  const source = isRecord(raw) ? raw : {}
  const settings: AppSettings = { ...DEFAULT_SETTINGS, window: { ...DEFAULT_SETTINGS.window } }
  const notes: string[] = []
  let migrated = false
  let legacyTheme = false

  const themeValue = typeof source.theme === 'string' ? source.theme : undefined
  if (themeValue && !THEMES.includes(themeValue as AppSettings['theme'])) {
    const legacy = LEGACY_THEMES[themeValue] ?? DEFAULT_SETTINGS.theme
    settings.theme = legacy
    // The old accent was a violet that no longer exists in the palette.
    settings.accent = DEFAULT_SETTINGS.accent
    legacyTheme = true
    notes.push(`Theme "${themeValue}" was replaced by ${legacy}`)
    migrated = true
  } else if (themeValue) {
    settings.theme = themeValue as AppSettings['theme']
  } else {
    migrated = true
  }

  // A preset always paints from its own accent; only Custom keeps the saved one.
  settings.accent = legacyTheme
    ? DEFAULT_SETTINGS.accent
    : sanitizeHex(source.accent, DEFAULT_SETTINGS.accent)

  // The background colour is optional: an empty or invalid value keeps the
  // preset surface instead of painting every panel black.
  const background = typeof source.backgroundColor === 'string' ? source.backgroundColor.trim() : ''
  settings.backgroundColor = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(background)
    ? background.toUpperCase()
    : null

  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    if (key === 'theme' || key === 'accent') continue
    const fallback = DEFAULT_SETTINGS[key]
    const value = source[key]

    if (typeof fallback === 'boolean') {
      settings[key] = (typeof value === 'boolean' ? value : fallback) as never
      continue
    }
    if (typeof fallback === 'number') {
      settings[key] = clampNumber(value, fallback, BOUNDS[key as string]) as never
      continue
    }
    if (typeof fallback === 'string') {
      settings[key] = (typeof value === 'string' ? value : fallback) as never
      continue
    }
    if (fallback === null) {
      settings[key] = (typeof value === 'string' && value.trim() ? value : null) as never
      continue
    }
    if (key === 'window') {
      const windowValue = isRecord(value) ? value : {}
      settings.window = {
        width: clampNumber(windowValue.width, DEFAULT_SETTINGS.window.width, BOUNDS.resolutionWidth),
        height: clampNumber(windowValue.height, DEFAULT_SETTINGS.window.height, BOUNDS.resolutionHeight),
        x: typeof windowValue.x === 'number' && Number.isFinite(windowValue.x) ? Math.round(windowValue.x) : undefined,
        y: typeof windowValue.y === 'number' && Number.isFinite(windowValue.y) ? Math.round(windowValue.y) : undefined,
        maximized: typeof windowValue.maximized === 'boolean' ? windowValue.maximized : false
      }
    }
  }

  // Saved themes keep their own list: the generic loop below only copies
  // primitives, so an array has to be validated here or it would be lost.
  settings.themes = Array.isArray(source.themes)
    ? (source.themes as unknown[])
        .filter(isRecord)
        .map((entry, index) => ({
          id: typeof entry.id === 'string' && entry.id ? entry.id : `saved-${index}`,
          name: typeof entry.name === 'string' ? entry.name.slice(0, 48) : `Theme ${index + 1}`,
          accent: sanitizeHex(entry.accent, DEFAULT_SETTINGS.accent),
          theme: pickEnum(entry.theme, THEMES, 'custom'),
          backgroundImage:
            typeof entry.backgroundImage === 'string' && entry.backgroundImage
              ? entry.backgroundImage
              : null,
          backgroundPaletteMode: entry.backgroundPaletteMode === 'manual' ? ('manual' as const) : ('auto' as const),
          createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now()
        }))
        .slice(0, 24)
    : []
  settings.backgroundPaletteMode = source.backgroundPaletteMode === 'manual' ? 'manual' : 'auto'

  settings.afterLaunch = pickEnum(source.afterLaunch, AFTER_LAUNCH, DEFAULT_SETTINGS.afterLaunch)
  settings.animationMode = pickEnum(source.animationMode, ANIMATION_MODES, DEFAULT_SETTINGS.animationMode)
  settings.modtoolsChannel = pickEnum(source.modtoolsChannel, CHANNELS, DEFAULT_SETTINGS.modtoolsChannel)
  if (typeof source.lastSeenChangelogVersion !== 'string') settings.lastSeenChangelogVersion = null

  // A maximum heap below the minimum is a crash waiting to happen.
  if (settings.ramMaxMb < settings.ramMinMb) settings.ramMaxMb = settings.ramMinMb

  if (Object.keys(source).some((key) => !(key in DEFAULT_SETTINGS))) migrated = true

  return { settings, migrated, notes }
}

/** The file written by Export settings. */
export interface SettingsFile {
  format: 'unknow-launcher-settings'
  version: number
  exportedAt: string
  settings: AppSettings
}

export function buildSettingsFile(settings: AppSettings): SettingsFile {
  return {
    format: 'unknow-launcher-settings',
    version: SETTINGS_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings
  }
}

/**
 * Reads an exported file. A bare settings object is accepted too, because
 * people also paste settings.json by hand.
 */
export function readSettingsFile(text: string): MigrationResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('That file is not a settings backup: it is not valid JSON.')
  }
  if (!isRecord(parsed)) throw new Error('That file is not a settings backup.')
  const payload = isRecord(parsed.settings) ? parsed.settings : parsed
  const result = migrateSettings(payload)
  const version = typeof parsed.version === 'number' ? parsed.version : 1
  return {
    ...result,
    notes: version > SETTINGS_SCHEMA_VERSION ? ['This backup comes from a newer build; unknown options were ignored.', ...result.notes] : result.notes
  }
}
