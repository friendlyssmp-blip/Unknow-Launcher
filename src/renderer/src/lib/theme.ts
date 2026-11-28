/**
 * Design tokens for Unknow Launcher.
 *
 * The palette comes from the logo: warm gold on near-black. Everything visual
 * (surfaces, borders, radii, type, motion) is defined here once, and
 * applyDesignTokens() publishes the values as CSS variables so components and
 * index.css never disagree with each other.
 *
 * Rules of the system:
 * - Three surface levels: 950 (window), 900 (panels), 800 (raised cards).
 * - Gold (`accent`) is a highlight, never a background flood: buttons, active
 *   icons, focus rings and small labels only.
 * - Radii: 10 small, 14 cards, 22 hero panels. Nothing sharper than 8.
 * - Type: display face for headings and numbers, system sans for body,
 *   monospace only for logs.
 */

export const tokens = {
  color: {
    /** App background, from darkest to lightest. */
    surface: {
      950: '#080807',
      900: '#0d0c0a',
      850: '#131210',
      800: '#181612',
      750: '#1e1b16',
      700: '#25211a',
      600: '#2f2a21',
      500: '#3d362a'
    },
    /** Logo gold — the default accent. */
    gold: {
      50: '#fdf6e3',
      100: '#f9e9bf',
      200: '#f2d68c',
      300: '#e8af4a',
      400: '#d99a33',
      500: '#c08427',
      600: '#9c6a20'
    },
    text: {
      strong: '#f5f2ea',
      base: '#d8d2c6',
      muted: '#9a9384',
      faint: '#6d675c'
    },
    border: {
      base: 'rgba(255, 255, 255, 0.06)',
      strong: 'rgba(255, 255, 255, 0.12)'
    },
    state: {
      success: '#4ade80',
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
    raise: '0 12px 32px -22px rgba(0, 0, 0, 0.95)',
    float: '0 24px 60px -30px rgba(0, 0, 0, 0.95)',
    gold: '0 12px 34px -16px rgba(232, 175, 74, 0.55)'
  },
  font: {
    display: "'Bahnschrift', 'Segoe UI Variable Display', 'Inter', 'Segoe UI', system-ui, sans-serif",
    body: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
    mono: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace"
  },
  motion: {
    fast: '140ms cubic-bezier(0.22, 1, 0.36, 1)',
    base: '220ms cubic-bezier(0.22, 1, 0.36, 1)'
  }
} as const

/** Default accent used by new installs and by the Appearance reset. */
export const DEFAULT_ACCENT = tokens.color.gold[300]

/**
 * Publishes the tokens as CSS custom properties. Called once on boot so CSS and
 * components share the same numbers; --accent stays owned by the store because
 * the user can personalize it.
 */
export function applyDesignTokens(): void {
  const root = document.documentElement.style
  for (const [level, value] of Object.entries(tokens.color.surface)) root.setProperty(`--surface-${level}`, value)
  root.setProperty('--gold', tokens.color.gold[300])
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
}
