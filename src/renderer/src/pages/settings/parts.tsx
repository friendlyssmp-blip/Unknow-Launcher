import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { AppSettings } from '@shared/types'
import type { SettingsSectionId } from '../../lib/settingsIndex'

export interface SectionProps {
  settings: AppSettings
  patch: (value: Partial<AppSettings>) => void
  /** Restores one option to its default value. */
  reset: (key: keyof AppSettings) => void
  goTo: (section: SettingsSectionId, focus?: string) => void
}

/**
 * Reset asks twice, always. The first click arms a red confirm button that
 * stays disabled for two seconds, so a slider or a toggle never loses its
 * value to a stray click next to it.
 */
function ResetAction({
  label,
  onReset,
  variant
}: {
  label: string
  onReset: () => void
  variant: 'icon' | 'text'
}): React.JSX.Element {
  const [armed, setArmed] = useState(false)
  const [left, setLeft] = useState(2)

  useEffect(() => {
    if (!armed) return
    setLeft(2)
    const started = Date.now()
    const timer = setInterval(() => {
      setLeft(Math.max(0, 2 - Math.floor((Date.now() - started) / 1000)))
    }, 150)
    return () => clearInterval(timer)
  }, [armed])

  if (!armed) {
    return variant === 'icon' ? (
      <button
        type="button"
        onClick={() => setArmed(true)}
        title="Reset to default"
        aria-label={`Reset ${label} to default`}
        className="rounded-md p-1 text-neutral-700 opacity-0 transition-opacity hover:text-accent focus-visible:opacity-100 group-hover:opacity-100"
      >
        <RotateCcw size={12} />
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setArmed(true)}
        className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px] text-neutral-600 transition-colors hover:text-accent"
      >
        <RotateCcw size={10} /> Reset
      </button>
    )
  }

  return (
    <span className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={left > 0}
        onClick={() => {
          setArmed(false)
          onReset()
        }}
        className={cn(
          'rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors',
          left > 0
            ? 'cursor-not-allowed bg-red-500/10 text-red-300/40'
            : 'bg-red-500/20 text-red-200 hover:bg-red-500/30'
        )}
      >
        {left > 0 ? `Reset in ${left}s` : 'Confirm reset'}
      </button>
      <button
        type="button"
        onClick={() => setArmed(false)}
        className="text-[10px] text-neutral-500 hover:text-white"
      >
        Cancel
      </button>
    </span>
  )
}

/**
 * One option. The reset button stays out of the way until the row is hovered
 * or focused with the keyboard, so the page never looks like a form.
 */
export function Row({
  id,
  title,
  description,
  onReset,
  children
}: {
  /** Ties this row to SETTINGS_OPTIONS so a search result can jump to it. */
  id?: string
  title: string
  description?: React.ReactNode
  onReset?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      data-setting-id={id}
      className="group flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.04] py-3.5 last:border-0"
    >
      <div className="min-w-[200px] flex-1">
        <p className="text-[12.5px] font-medium text-neutral-200">{title}</p>
        {description && <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-neutral-500">{description}</p>}
      </div>
      <div className="flex items-center gap-2">
        {children}
        {onReset && <ResetAction label={title} onReset={onReset} variant="icon" />}
      </div>
    </div>
  )
}

export function Panel({
  id,
  title,
  description,
  onReset,
  children
}: {
  id?: string
  title: string
  description?: string
  onReset?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section
      data-setting-id={id}
      className="mb-4 rounded-xl border border-white/[0.06] bg-ink-800/60 px-4 py-3 backdrop-blur-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">{title}</h3>
          {description && <p className="mt-1 text-[11px] leading-relaxed text-neutral-600">{description}</p>}
        </div>
        {onReset && <ResetAction label={title} onReset={onReset} variant="text" />}
      </div>
      <div className="mt-1">{children}</div>
    </section>
  )
}

export function SectionHeader({ title, subtitle }: { title: string; subtitle: string }): React.JSX.Element {
  return (
    <header className="mb-5">
      <h2 className="font-display text-[19px] font-semibold text-neutral-50">{title}</h2>
      <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-neutral-500">{subtitle}</p>
    </header>
  )
}

/** A quiet explanatory line, used under a panel instead of more rows. */
export function Note({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="pt-2 text-[10.5px] leading-relaxed text-neutral-700">{children}</p>
}

/** Highlights the typed term inside a result title or description. */
export function Highlight({ text, query }: { text: string; query: string }): React.JSX.Element {
  const term = query.trim()
  if (!term) return <>{text}</>
  const index = text.toLowerCase().indexOf(term.toLowerCase())
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded bg-accent/20 px-0.5 text-accent">{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
  )
}

/** Track used by every slider in Settings so they all look the same. */
export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  label,
  format
}: {
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  label: string
  /** How the value is printed. Percent by default; px for the blur. */
  format?: (value: number) => string
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className={cn('w-40 accent-[rgb(var(--accent))]')}
        aria-label={label}
      />
      <span className="tabular w-12 text-right text-[11px] text-neutral-500">
        {format ? format(value) : `${Math.round(value * 100)}%`}
      </span>
    </div>
  )
}
