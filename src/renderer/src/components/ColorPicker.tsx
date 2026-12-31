import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { cn } from '../lib/utils'
import { formatHex, parseColor } from '../lib/color'
import { DEFAULT_ACCENT } from '../lib/theme'

/**
 * Compact colour choice for the accent and the background: one plus tile that
 * opens the system dialog for any colour and a short HEX field next to it. The
 * preset grids were removed on purpose — the rows belong to the Custom theme,
 * and a wall of ready swatches made them look like a different control.
 * Every path goes through parseColor, so a typed value is either valid or
 * refused with the field marked red; nothing invalid reaches the settings.
 */

const FALLBACK = parseColor(DEFAULT_ACCENT) ?? { h: 219, s: 1, l: 0.65, a: 1 }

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
    <div className="flex items-center gap-2">
      <label
        title="Pick any colour"
        className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-dashed border-[#242832] text-[#8B909C] transition-colors hover:border-accent/60 hover:text-accent focus-within:border-accent/60"
      >
        <Plus size={12} />
        <input
          type="color"
          value={current}
          onChange={(event) => commit(event.target.value)}
          aria-label="Pick a colour"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      <span
        className="h-5 w-5 shrink-0 rounded border border-[#242832]"
        style={{ background: current }}
        aria-hidden
      />
      <div className="flex items-center gap-2">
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
            'tabular h-6 w-[86px] rounded-md border bg-[#0D0F13]/70 px-2 font-mono text-[10.5px] uppercase tracking-wide text-[#F4F5F7] outline-none',
            error ? 'border-[#F87171]/60 text-[#F87171]' : 'border-[#242832] focus:border-accent/60'
          )}
        />
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#6B707C]">
          Hex
        </span>
      </div>
    </div>
  )
}
