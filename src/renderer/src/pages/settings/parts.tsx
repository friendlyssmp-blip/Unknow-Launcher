import { RotateCcw } from 'lucide-react'
import { cn } from '../../lib/utils'
import { HoldButton } from '../../components/HoldButton'
import type { AppSettings } from '@shared/types'
import type { SettingsSectionId } from '../../lib/settingsIndex'

export interface SectionProps {
  settings: AppSettings
  patch: (value: Partial<AppSettings>) => void
  /** Restores one option to its default value. */
  reset: (key: keyof AppSettings) => void
  goTo: (section: SettingsSectionId, focus?: string) => void
}

/** Reset needs a real 3 second hold instead of a confirmation window. */
function ResetAction({
  label,
  onReset,
  variant
}: {
  label: string
  onReset: () => void
  variant: 'icon' | 'text'
}): React.JSX.Element {
  return (
    <HoldButton
      label="Hold to reset"
      icon={false}
      tone="accent"
      onConfirm={onReset}
      className={cn(
        '!h-7 !rounded-md !border-transparent !bg-transparent !px-1.5 !text-[10.5px]',
        variant === 'icon' && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'
      )}
    />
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
      className="group flex flex-wrap items-center justify-between gap-3 border-t border-[#1C1F26] py-3 first:border-t-0"
    >
      <div className="min-w-[200px] flex-1">
        <p className="text-[14px] font-semibold text-[#F4F5F7]">{title}</p>
        {description && <p className="mt-0.5 truncate text-[12px] text-[#8B909C]">{description}</p>}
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
      className="mb-4 rounded-[14px] border border-[#242832] bg-[#12151B] px-5 py-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-[#F4F5F7]">{title}</h3>
          {description && <p className="mt-0.5 truncate text-[12px] text-[#8B909C]">{description}</p>}
        </div>
        {onReset && <ResetAction label={title} onReset={onReset} variant="text" />}
      </div>
      <div className="mt-1">{children}</div>
    </section>
  )
}

export function SectionHeader({ title, subtitle }: { title: string; subtitle: string }): React.JSX.Element {
  return (
    <header className="mb-2 hidden" aria-hidden="true" data-section-title={title} data-section-subtitle={subtitle}>
      {title}
    </header>
  )
}

/** A quiet explanatory line, used under a panel instead of more rows. */
export function Note({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="pt-2 text-[10.5px] leading-relaxed text-[#6B707C]">{children}</p>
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
      <span className="tabular w-12 text-right text-[11px] text-[#8B909C]">
        {format ? format(value) : `${Math.round(value * 100)}%`}
      </span>
    </div>
  )
}
