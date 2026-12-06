import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { cn } from '../lib/utils'
import { formatHex, parseColor } from '../lib/color'
import { DEFAULT_ACCENT } from '../lib/theme'

/**
 * Compact colour choice for the accent and the background: one grid of ready
 * swatches, a plus tile that opens the system dialog for any other colour and
 * a short HEX field. The full HSL/RGB editor took more room than the row it
 * belongs to, so both settings now stay on one line with their labels.
 * Every path goes through parseColor, so a typed value is either valid or
 * refused with the field marked red; nothing invalid reaches the settings.
 */

const FALLBACK = parseColor(DEFAULT_ACCENT) ?? { h: 219, s: 1, l: 0.65, a: 1 }

// Fifteen swatches and the custom tile fill two rows of eight.
const SWATCHES = [
  '#4C7DFF',
  '#3E8EF7',
  '#6C7BFF',
  '#22D3EE',
  '#2DD4BF',
  '#34D399',
  '#A3E635',
  '#FBBF24',
  '#FB923C',
  '#F87171',
  '#F06292',
  '#E879F9',
  '#C4A484',
  '#94A3B8',
  '#E2E8F0'
]

export function ColorPicker({
  value,
  onChange
}: {
  value: string
  onChange: (hex: string) => void
}): React.JSX.Element {
  const current = formatHex(parseColor(value) ?? FALLBACK, false)
  const [text, setText] = useState(() => current)
  const [error, setError] = useState(false)

  // A reset, an imported theme or another window changes the value: the field
  // follows it.
  useEffect(() => {
    setText(formatHex(parseColor(value) ?? FALLBACK, false))
    setError(false)
  }, [value])

  const commit = (input: string): void => {
    const parsed = parseColor(input)
    if (!parsed) {
      setError(true)
      return
    }
    const hex = formatHex({ ...parsed, a: 1 }, false)
    setText(hex)
    setError(false)
    onChange(hex)
  }

  return (
    <div className="w-56 space-y-2">
      <div className="grid grid-cols-8 gap-1.5">
        {SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            title={hex}
            aria-label={`Use ${hex}`}
            aria-pressed={current === hex}
            onClick={() => commit(hex)}
            className={cn(
              'aspect-square w-full rounded-md border transition-transform hover:scale-110',
              current === hex ? 'border-white/70 ring-2 ring-white/20' : 'border-white/15'
            )}
            style={{ background: hex }}
          />
        ))}
        <label
          title="Any other colour"
          className="relative flex aspect-square w-full cursor-pointer items-center justify-center rounded-md border border-dashed border-white/20 text-neutral-500 transition-colors hover:border-accent/60 hover:text-accent"
        >
          <Plus size={12} />
          <input
            type="color"
            value={current}
            onChange={(event) => commit(event.target.value)}
            aria-label="Pick another colour"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>

      <div className="flex items-center gap-2">
        <span
          className="h-5 w-5 shrink-0 rounded border border-white/15"
          style={{ background: current }}
          aria-hidden
        />
        <input
          value={text}
          onChange={(event) => {
            setText(event.target.value.toUpperCase())
            setError(false)
          }}
          onBlur={() => commit(text)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit(text)
            if (event.key === 'Escape') {
              setText(current)
              setError(false)
            }
          }}
          spellCheck={false}
          maxLength={7}
          aria-label="Hex colour"
          aria-invalid={error}
          title={error ? 'Use #RGB or #RRGGBB' : undefined}
          className={cn(
            'tabular h-6 w-[86px] rounded-md border bg-ink-900/70 px-2 font-mono text-[10.5px] uppercase tracking-wide text-neutral-200 outline-none',
            error ? 'border-red-400/60 text-red-300' : 'border-white/10 focus:border-accent/60'
          )}
        />
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-neutral-600">
          Hex
        </span>
      </div>
    </div>
  )
}
