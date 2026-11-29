/**
 * Pure layout maths for the letter logo. Keeping it here lets the intro, the
 * static header and the tests agree on widths, spacing and when the title has
 * to stack into two lines.
 */
export interface LetterMetric {
  width: number
  height: number
}

export type LetterMetrics = Record<string, LetterMetric>

export interface LetterRow {
  word: string
  width: number
}

export interface LetterLayout {
  rows: LetterRow[]
  scale: number
  stacked: boolean
}

export interface LayoutOptions {
  available: number
  size: number
  wordGapFactor?: number
  kerning?: Record<string, number>
  /** Below this scale the words stack instead of shrinking further. */
  stackBelow?: number
}

/**
 * Width of one word at the given cap height. Missing letters fall back to the
 * average width of the manifest so a missing asset never collapses the line.
 */
export function measureWord(
  letters: string[],
  metrics: LetterMetrics,
  size: number,
  kerning: Record<string, number> = {}
): number {
  const known = Object.values(metrics)
  const average = known.length ? known.reduce((sum, entry) => sum + entry.width, 0) / known.length : size
  const fallbackHeight = known.length ? known[0].height || 1024 : 1024
  let width = 0
  letters.forEach((letter, index) => {
    const metric = metrics[letter]
    const ratio = metric ? metric.width / (metric.height || fallbackHeight) : average / fallbackHeight
    width += ratio * size
    const next = letters[index + 1]
    if (next) {
      const pair = kerning[`${letter}${next}`]
      if (typeof pair === 'number') width += pair * size
    }
  })
  return Math.max(0, width)
}

/**
 * Lays the title out in one line when it fits, shrinks it proportionally down
 * to `stackBelow`, and stacks one word per line below that. Widths are never
 * stretched, so letter shapes cannot deform.
 */
export function layoutLetterLogo(text: string, metrics: LetterMetrics, options: LayoutOptions): LetterLayout {
  const size = Math.max(1, options.size)
  const gap = (options.wordGapFactor ?? 0.28) * size
  const words = text
    .split(/\s+/)
    .map((word) => word.trim())
    .filter(Boolean)
  const measured = words.map((word) => ({
    word,
    width: measureWord(word.split(''), metrics, size, options.kerning)
  }))
  const single = measured.reduce((sum, row, index) => sum + row.width + (index ? gap : 0), 0)

  if (!measured.length) return { rows: [], scale: 1, stacked: false }

  if (single <= options.available || options.available <= 0) {
    return { rows: measured, scale: 1, stacked: false }
  }

  const scale = options.available / single
  if (scale >= (options.stackBelow ?? 0.62)) {
    return { rows: measured, scale, stacked: false }
  }

  const widest = measured.reduce((max, row) => Math.max(max, row.width), 0)
  return {
    rows: measured.map((row) => ({ word: row.word, width: row.width })),
    scale: widest > 0 ? options.available / widest : 1,
    stacked: true
  }
}
