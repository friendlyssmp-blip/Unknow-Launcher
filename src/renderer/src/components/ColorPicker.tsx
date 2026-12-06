import { useEffect, useMemo, useState } from 'react'
import { Pipette, Plus, RotateCcw, X } from 'lucide-react'
import { Button } from './ui'
import { cn } from '../lib/utils'
import { contrast, cssOf, formatHex, hslaOf, parseColor, rgbaOf, type Hsla } from '../lib/color'
import { DEFAULT_ACCENT } from '../lib/theme'

/**
 * Colour picker for the custom theme: HEX (#RGB, #RRGGBB, #RRGGBBAA), HSL and
 * RGB sliders, opacity, the Chromium eyedropper, recent colours and one saved
 * palette. Every control feeds one Hsla state, so moving a slider can never
 * bounce back through the HEX field and fight the user.
 */

const RECENT_KEY = 'unknow.colors.recent'
const PALETTE_KEY = 'unknow.colors.palette'

// The brand stays blue: no violet or magenta chip in the presets.
const PRESETS = ['#4C7DFF', '#3E8EF7', '#6C7BFF', '#34D399', '#FBBF24', '#F87171']
const PANEL = '#0A1020'

function readList(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 16)
  } catch {
    return []
  }
}

function writeList(key: string, values: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(values.slice(0, 16)))
  } catch {
    // Private mode: the list lasts until the window closes.
  }
}

function same(a: Hsla, b: Hsla): boolean {
  return (
    Math.abs(a.h - b.h) < 0.5 &&
    Math.abs(a.s - b.s) < 0.005 &&
    Math.abs(a.l - b.l) < 0.005 &&
    Math.abs(a.a - b.a) < 0.005
  )
}

export function ColorPicker({
  value,
  onChange
}: {
  value: string
  onChange: (hex: string) => void
}): React.JSX.Element {
  const fallback = parseColor(DEFAULT_ACCENT) ?? { h: 219, s: 1, l: 0.65, a: 1 }
  const [color, setColor] = useState<Hsla>(() => parseColor(value) ?? fallback)
  const [text, setText] = useState(() => formatHex(parseColor(value) ?? fallback))
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'hsl' | 'rgb'>('hsl')
  const [recent, setRecent] = useState<string[]>(() => readList(RECENT_KEY))
  const [palette, setPalette] = useState<string[]>(() => readList(PALETTE_KEY))
  const [picking, setPicking] = useState(false)

  // A reset, an imported theme or another window changes the value: every
  // control follows it, unless it is the colour this component just emitted.
  useEffect(() => {
    const parsed = parseColor(value)
    if (!parsed) return
    setColor((current) => (same(current, parsed) ? current : parsed))
  }, [value])

  useEffect(() => {
    setText(formatHex(color))
    setError(null)
  }, [color])

  const rgb = useMemo(() => rgbaOf(color), [color])
  const onPanel = useMemo(() => contrast(formatHex({ ...color, a: 1 }), PANEL), [color.h, color.s, color.l])
  const whiteOn = useMemo(() => contrast('#FFFFFF', formatHex({ ...color, a: 1 })), [color.h, color.s, color.l])

  const commit = (next: Hsla, remember = false): void => {
    setColor(next)
    const hex = formatHex(next)
    setText(hex)
    setError(null)
    if (remember) {
      setRecent((current) => {
        const list = [hex, ...current.filter((entry) => entry.toUpperCase() !== hex.toUpperCase())].slice(0, 12)
        writeList(RECENT_KEY, list)
        return list
      })
    }
    onChange(hex)
  }

  const applyText = (): void => {
    const parsed = parseColor(text)
    if (!parsed) {
      setError('Use #RGB, #RRGGBB or #RRGGBBAA. Letters are hex (0-9, A-F).')
      return
    }
    commit(parsed, true)
  }

  const eyedropper = async (): Promise<void> => {
    const Ctor = (
      window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }
    ).EyeDropper
    if (!Ctor) return
    setPicking(true)
    try {
      const result = await new Ctor().open()
      const parsed = parseColor(result.sRGBHex)
      if (parsed) commit({ ...parsed, a: color.a }, true)
    } catch {
      // The user cancelled: the colour stays as it was.
    } finally {
      setPicking(false)
    }
  }

  const hasEyedropper = typeof window !== 'undefined' && 'EyeDropper' in window
  const swatches = (list: string[], empty: string, onPick: (hex: string) => void): React.JSX.Element => (
    <div className="flex flex-wrap items-center gap-1.5">
      {list.length === 0 && <span className="text-[10px] text-neutral-700">{empty}</span>}
      {list.map((hex) => (
        <button
          key={hex}
          type="button"
          title={hex}
          aria-label={`Use ${hex}`}
          onClick={() => onPick(hex)}
          className="h-5 w-5 rounded-full border border-white/15 transition-transform hover:scale-110"
          style={{ background: hex }}
        />
      ))}
    </div>
  )

  return (
    <div className="w-[286px] space-y-3">
      <div className="flex items-center gap-2">
        <span
          className="h-8 w-8 shrink-0 rounded-lg border border-white/15"
          style={{ background: cssOf(color) }}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <input
            value={text}
            onChange={(event) => setText(event.target.value.toUpperCase())}
            onBlur={applyText}
            onKeyDown={(event) => {
              if (event.key === 'Enter') applyText()
              if (event.key === 'Escape') {
                setText(formatHex(color))
                setError(null)
              }
            }}
            spellCheck={false}
            maxLength={9}
            aria-label="Hex colour"
            className={cn(
              'tabular w-full rounded-md border bg-ink-900/70 px-2 py-1.5 font-mono text-[11px] uppercase tracking-wide text-neutral-100 outline-none',
              error ? 'border-red-400/60' : 'border-white/10 focus:border-accent/60'
            )}
          />
        </div>
        <button
          type="button"
          onClick={() => void eyedropper()}
          disabled={!hasEyedropper || picking}
          title={
            hasEyedropper
              ? 'Pick a colour from the screen'
              : 'The eyedropper needs Chromium 95 or newer'
          }
          aria-label="Pick a colour from the screen"
          className="rounded-md border border-white/10 p-1.5 text-neutral-400 transition-colors hover:text-white disabled:opacity-40"
        >
          <Pipette size={13} />
        </button>
      </div>

      {error && <p className="text-[10px] leading-relaxed text-red-400">{error}</p>}

      <div className="flex gap-1">
        {(['hsl', 'rgb'] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setTab(option)}
            aria-pressed={tab === option}
            className={cn(
              'flex-1 rounded-md border px-2 py-1 text-[10px] font-medium uppercase tracking-wide transition-colors',
              tab === option
                ? 'border-accent/50 bg-accent/10 text-accent'
                : 'border-white/10 text-neutral-500 hover:text-neutral-300'
            )}
          >
            {option.toUpperCase()}
          </button>
        ))}
      </div>

      <div className="space-y-1.5">
        {tab === 'hsl' ? (
          <>
            {(
              [
                ['Hue', Math.round(color.h), 0, 360, 1, (v: number) => ({ ...color, h: v }), 'deg'],
                ['Saturation', Math.round(color.s * 100), 0, 100, 1, (v: number) => ({ ...color, s: v / 100 }), '%'],
                ['Lightness', Math.round(color.l * 100), 0, 100, 1, (v: number) => ({ ...color, l: v / 100 }), '%']
              ] as const
            ).map(([label, current, min, max, step, next, unit]) => (
              <label key={label} className="flex items-center gap-2 text-[10px] text-neutral-500">
                <span className="w-16 shrink-0">{label}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={current}
                  onChange={(event) => commit(next(Number(event.target.value)))}
                  aria-label={label}
                  className="min-w-0 flex-1 accent-[rgb(var(--accent))]"
                />
                <span className="tabular w-11 shrink-0 text-right text-neutral-400">
                  {current}
                  {unit}
                </span>
              </label>
            ))}
          </>
        ) : (
          <>
            {(
              [
                ['Red', rgb.r, (value: number) => ({ ...rgb, r: value })],
                ['Green', rgb.g, (value: number) => ({ ...rgb, g: value })],
                ['Blue', rgb.b, (value: number) => ({ ...rgb, b: value })]
              ] as const
            ).map(([label, current, next]) => (
              <label key={label} className="flex items-center gap-2 text-[10px] text-neutral-500">
                <span className="w-16 shrink-0">{label}</span>
                <input
                  type="range"
                  min={0}
                  max={255}
                  step={1}
                  value={Math.round(current)}
                  onChange={(event) => commit(hslaOf(next(Number(event.target.value))))}
                  aria-label={label}
                  className="min-w-0 flex-1 accent-[rgb(var(--accent))]"
                />
                <span className="tabular w-11 shrink-0 text-right text-neutral-400">
                  {Math.round(current)}
                </span>
              </label>
            ))}
          </>
        )}

        <label className="flex items-center gap-2 text-[10px] text-neutral-500">
          <span className="w-16 shrink-0">Opacity</span>
          <input
            type="range"
            min={10}
            max={100}
            step={1}
            value={Math.round(color.a * 100)}
            onChange={(event) => commit({ ...color, a: Number(event.target.value) / 100 })}
            aria-label="Opacity"
            className="min-w-0 flex-1 accent-[rgb(var(--accent))]"
          />
          <span className="tabular w-11 shrink-0 text-right text-neutral-400">
            {Math.round(color.a * 100)}%
          </span>
        </label>
      </div>

      <p
        className={cn(
          'text-[10px] leading-relaxed',
          onPanel < 4.5 || whiteOn < 4.5 ? 'text-amber-400/90' : 'text-neutral-600'
        )}
      >
        {onPanel < 4.5 || whiteOn < 4.5
          ? `Low contrast (${Math.min(onPanel, whiteOn).toFixed(1)}:1). Buttons darken this colour so labels stay readable.`
          : `AA contrast: ${onPanel.toFixed(1)}:1 on panels, ${whiteOn.toFixed(1)}:1 under white labels.`}
      </p>

      <div className="space-y-1.5 border-t border-white/[0.06] pt-2.5">
        <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-neutral-600">Recent</p>
        {swatches(recent, 'No recent colours yet.', (hex) => {
          const parsed = parseColor(hex)
          if (parsed) commit(parsed, true)
        })}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-neutral-600">
            My palette
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              title="Save this colour in the palette"
              aria-label="Save this colour in the palette"
              onClick={() => {
                const hex = formatHex(color)
                setPalette((current) => {
                  const list = [hex, ...current.filter((entry) => entry.toUpperCase() !== hex.toUpperCase())].slice(0, 12)
                  writeList(PALETTE_KEY, list)
                  return list
                })
              }}
              className="rounded p-0.5 text-neutral-500 transition-colors hover:text-white"
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              title="Empty the saved palette"
              aria-label="Empty the saved palette"
              onClick={() => {
                setPalette([])
                writeList(PALETTE_KEY, [])
              }}
              className="rounded p-0.5 text-neutral-500 transition-colors hover:text-red-400"
            >
              <X size={12} />
            </button>
          </div>
        </div>
        {swatches(palette, 'Save colours you use often.', (hex) => {
          const parsed = parseColor(hex)
          if (parsed) commit(parsed, true)
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {PRESETS.map((hex) => (
          <button
            key={hex}
            type="button"
            title={hex}
            aria-label={`Use ${hex}`}
            onClick={() => {
              const parsed = parseColor(hex)
              if (parsed) commit({ ...parsed, a: color.a }, true)
            }}
            className="h-5 w-5 rounded-full border border-white/15 transition-transform hover:scale-110"
            style={{ background: hex }}
          />
        ))}
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto"
          onClick={() => {
            const parsed = parseColor(DEFAULT_ACCENT)
            if (parsed) commit({ ...parsed, a: 1 }, true)
          }}
        >
          <RotateCcw size={10} /> Reset
        </Button>
      </div>

      {/* The value the picker is emitting, written out at the bottom. */}
      <div className="flex items-center justify-between border-t border-white/[0.06] pt-2">
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-neutral-600">
          Hex
        </span>
        <span className="tabular font-mono text-[11px] uppercase tracking-wide text-neutral-300">
          {formatHex(color)}
        </span>
      </div>
    </div>
  )
}
