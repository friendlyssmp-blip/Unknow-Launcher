/**
 * One place converts every colour the picker shows: HEX (#RGB, #RRGGBB,
 * #RRGGBBAA), HSL, RGB and the WCAG contrast. The wheel, the sliders and the
 * HEX field all read and write this state, so they can never drift apart.
 */

export interface Hsla {
  /** Hue in degrees, 0-360. */
  h: number
  /** Saturation, 0-1. */
  s: number
  /** Lightness, 0-1. */
  l: number
  /** Opacity, 0-1. */
  a: number
}

export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export function rgbaOf({ h, s, l, a }: Hsla): Rgba {
  const hue = (((h / 360) % 1) + 1) % 1
  const sat = clamp(s, 0, 1)
  const light = clamp(l, 0, 1)
  if (sat === 0) {
    const gray = Math.round(light * 255)
    return { r: gray, g: gray, b: gray, a: clamp(a, 0, 1) }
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
  return {
    r: Math.round(channel(hue + 1 / 3) * 255),
    g: Math.round(channel(hue) * 255),
    b: Math.round(channel(hue - 1 / 3) * 255),
    a: clamp(a, 0, 1)
  }
}

export function hslaOf({ r, g, b, a }: Rgba): Hsla {
  const rn = clamp(r, 0, 255) / 255
  const gn = clamp(g, 0, 255) / 255
  const bn = clamp(b, 0, 255) / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l, a: clamp(a, 0, 1) }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return { h: h * 360, s, l, a: clamp(a, 0, 1) }
}

/** `#RGB`, `#RRGGBB` or `#RRGGBBAA`; anything else is refused. */
export function parseColor(input: string | null | undefined): Hsla | null {
  if (!input) return null
  const match = HEX.exec(input.trim())
  if (!match) return null
  const raw = match[1]
  const full = raw.length === 3 ? raw.split('').map((char) => char + char).join('') : raw
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  if (![r, g, b].every(Number.isFinite)) return null
  const alpha = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1
  return hslaOf({ r, g, b, a: Number.isFinite(alpha) ? alpha : 1 })
}

export function formatHex(color: Hsla, withAlpha = color.a < 0.999): string {
  const { r, g, b } = rgbaOf(color)
  const part = (value: number): string => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
  const base = `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
  return withAlpha ? `${base}${part(color.a * 255)}` : base
}

export function cssOf(color: Hsla): string {
  const { r, g, b } = rgbaOf(color)
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${clamp(color.a, 0, 1).toFixed(2)})`
}

export function luminanceOf(hex: string): number {
  const parsed = parseColor(hex)
  if (!parsed) return 0
  const { r, g, b } = rgbaOf({ ...parsed, a: 1 })
  const channel = (value: number): number => {
    const c = clamp(value, 0, 255) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG contrast ratio between two colours, 1-21. */
export function contrast(a: string, b: string): number {
  const light = Math.max(luminanceOf(a), luminanceOf(b))
  const dark = Math.min(luminanceOf(a), luminanceOf(b))
  return (light + 0.05) / (dark + 0.05)
}
