import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Loader2, Search, X } from 'lucide-react'
import { cn } from '../lib/utils'

/**
 * Minimalist design system: flat surfaces, hairline borders, gold accent,
 * Inter everywhere. Every screen reuses these components; no gradients,
 * glows or large shadows. Colours come from the tokens published by lib/theme.ts.
 */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger' | 'success'
type ButtonSize = 'xs' | 'sm' | 'md' | 'lg'

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  className,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }): React.JSX.Element {
  const variants: Record<ButtonVariant, string> = {
    primary: 'border border-transparent bg-[#F4F5F7] text-[#0D0F13] hover:bg-white',
    secondary: 'border border-[#242832] bg-transparent text-[#F4F5F7] hover:border-[#323845] hover:bg-white/[0.03]',
    ghost: 'border border-transparent text-[#8B909C] hover:bg-white/[0.04] hover:text-[#F4F5F7]',
    outline: 'border border-[#242832] bg-transparent text-[#F4F5F7] hover:border-[#323845]',
    danger: 'border border-[#F87171]/25 bg-transparent text-[#F87171] hover:bg-[#F87171]/10',
    success: 'border border-[#4ADE80]/25 bg-transparent text-[#4ADE80] hover:bg-[#4ADE80]/10'
  }
  const sizes: Record<ButtonSize, string> = {
    xs: 'h-7 px-2.5 text-[11px] gap-1 rounded-lg',
    sm: 'h-9 px-3 text-[12px] gap-1.5 rounded-xl',
    md: 'h-10 px-4 text-[13px] gap-2 rounded-xl',
    lg: 'h-11 px-[18px] text-[14px] gap-2 rounded-xl'
  }
  return (
    <button
      {...props}
      // `onClick` is pulled out of the props above so it must be attached again;
      // without this line every Button in the app loses its handler (0.9.4).
      onClick={onClick}
      className={cn(
        'press-scale inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
        variants[variant],
        sizes[size],
        className
      )}
    >
      {children}
    </button>
  )
}

export function IconButton({
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#8B909C] transition-colors hover:bg-white/[0.04] hover:text-[#F4F5F7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
        className
      )}
    >
      {children}
    </button>
  )
}

export function Badge({
  children,
  color = 'neutral',
  className
}: {
  children: React.ReactNode
  color?: 'neutral' | 'accent' | 'green' | 'blue' | 'purple' | 'red' | 'yellow' | 'orange'
  className?: string
}): React.JSX.Element {
  const colors = {
    neutral: 'bg-white/[0.06] text-[#8B909C]',
    accent: 'bg-accent/10 text-accent',
    green: 'bg-[#4ADE80]/10 text-[#4ADE80]',
    blue: 'bg-white/[0.06] text-[#F4F5F7]',
    purple: 'bg-accent/10 text-accent',
    red: 'bg-[#F87171]/10 text-[#F87171]',
    yellow: 'bg-accent/10 text-accent',
    orange: 'bg-[#F16436]/10 text-[#F16436]'
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[18px] px-2 py-0.5 text-[11px] font-medium leading-none',
        colors[color],
        className
      )}
    >
      {children}
    </span>
  )
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
  fullScreen = false
}: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full'
  fullScreen?: boolean
}): React.JSX.Element | null {
  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open) return null
  const widths = {
    sm: 'max-w-lg',
    md: 'max-w-2xl',
    lg: 'max-w-[820px]',
    xl: 'max-w-[1120px]',
    full: 'max-w-[95vw]'
  }
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#07080A]/90 p-4 animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className={cn(
          // Capped to the window: the body scrolls and the footer stays on screen.
          'flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-[14px] border border-[#242832] bg-[#0D0F13] animate-slide-up',
          fullScreen ? 'h-[92vh] max-w-[97vw]' : widths[size],
          fullScreen && 'max-w-[97vw]'
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#1C1F26] px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-[18px] font-semibold text-[#F4F5F7]">{title}</h2>
            {subtitle && <p className="mt-1 truncate text-[13px] text-[#8B909C]">{subtitle}</p>}
          </div>
          <IconButton onClick={onClose} aria-label="Close" className="-mr-2 -mt-1">
            <X size={18} />
          </IconButton>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto', fullScreen ? 'p-0' : 'p-6')}>{children}</div>
        {footer && <div className="border-t border-[#1C1F26] bg-[#0D0F13] px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

export function Field({
  label,
  hint,
  children,
  className
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <label className={cn('block', className)}>
      <span className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-[#F4F5F7]">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[12px] leading-relaxed text-[#8B909C]">{hint}</span>}
    </label>
  )
}

export const inputClass =
  'w-full rounded-xl border border-[#242832] bg-[#12151B] px-4 text-[14px] text-[#F4F5F7] placeholder:text-[#6B707C] transition-colors focus:border-accent/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45'

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return <input {...props} className={cn(inputClass, 'h-11', props.className)} />
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.JSX.Element {
  return <textarea {...props} className={cn(inputClass, 'min-h-20 py-3', props.className)} />
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>): React.JSX.Element {
  return (
    <div className="relative">
      <select
        {...props}
        className={cn(inputClass, 'h-11 cursor-pointer appearance-none pr-10', className)}
      >
        {children}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#8B909C]" />
    </div>
  )
}

export function SearchInput({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return (
    <div className={cn('relative min-w-[200px] flex-1', className)}>
      <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8B909C]" />
      <input type="search" {...props} className={cn(inputClass, 'h-11 pl-11')} />
    </div>
  )
}

/** Flat card: #12151B surface, hairline border, 14 px radius, 18 px padding. */
export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      {...props}
      className={cn('rounded-[14px] border border-[#242832] bg-[#12151B] p-[18px]', className)}
    >
      {children}
    </div>
  )
}

/** Pill chip used for filters and section tabs. */
export function Chip({
  active = false,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }): React.JSX.Element {
  return (
    <button
      type="button"
      {...props}
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[18px] border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
        active
          ? 'border-accent text-accent'
          : 'border-[#242832] text-[#8B909C] hover:border-[#323845] hover:text-[#F4F5F7]',
        className
      )}
    >
      {children}
    </button>
  )
}

export function Toggle({
  checked,
  onChange,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'flex h-[26px] w-11 shrink-0 items-center rounded-[13px] p-[3px] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-accent' : 'bg-[#2B303B]'
      )}
      role="switch"
      aria-checked={checked}
    >
      <span
        className={cn(
          'block h-5 w-5 rounded-full bg-white transition-transform duration-150 motion-reduce:transition-none',
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        )}
      />
    </button>
  )
}

export function Checkbox({
  checked,
  indeterminate = false,
  disabled = false,
  label,
  className,
  onChange
}: {
  checked: boolean
  /** Some, not all, of the rows under it: the box draws a dash. */
  indeterminate?: boolean
  disabled?: boolean
  label: string
  className?: string
  onChange: (checked: boolean, shift: boolean) => void
}): React.JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  const shift = useRef(false)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked
  }, [indeterminate, checked])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      className={cn(
        'h-4 w-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-45',
        className
      )}
      // The click arrives before the change, which is where Shift is read.
      onClick={(event) => {
        shift.current = event.shiftKey
      }}
      onChange={(event) => onChange(event.target.checked, shift.current)}
    />
  )
}

export function ProgressBar({
  value,
  max = 100,
  className,
  color = 'accent',
  indeterminate = false
}: {
  value: number
  max?: number
  className?: string
  color?: 'accent' | 'green' | 'blue'
  /** No known total: a soft moving fill instead of a fake percentage. */
  indeterminate?: boolean
}): React.JSX.Element {
  const percent = Math.max(0, Math.min(100, (value / (max || 1)) * 100))
  const colors = { accent: 'bg-accent', green: 'bg-[#4ADE80]', blue: 'bg-[#4ADE80]' }
  if (indeterminate) {
    return (
      <div className={cn('h-1.5 w-full overflow-hidden rounded-[3px] bg-[#242832]', className)}>
        <div className={cn('progress-sheen h-full w-1/2 rounded-[3px] opacity-80', colors[color])} />
      </div>
    )
  }
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-[3px] bg-[#242832]', className)}>
      <div
        className={cn('h-full rounded-[3px] transition-[width] duration-200', colors[color])}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

export function Skeleton({ className }: { className?: string }): React.JSX.Element {
  return <div className={cn('skeleton rounded-[14px]', className)} />
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }): React.JSX.Element {
  return <Loader2 size={size} className={cn('animate-spin text-accent', className)} />
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className
}: {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-1 flex-col items-center justify-center rounded-[14px] border border-[#242832] bg-[#12151B] px-10 py-10 text-center',
        className
      )}
    >
      {icon && (
        <div className="mb-4 rounded-xl border border-[#242832] bg-[#1C1F26] p-3 text-[#8B909C]">{icon}</div>
      )}
      <h3 className="text-[20px] font-semibold text-[#F4F5F7]">{title}</h3>
      {description && (
        <p className="mt-2 max-w-md text-[14px] leading-relaxed text-[#8B909C]">{description}</p>
      )}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-3">{action}</div>}
    </div>
  )
}

export function SectionHeading({
  title,
  subtitle,
  action
}: {
  title: string
  subtitle?: string
  action?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-[#F4F5F7]">{title}</h2>
        {subtitle && <p className="mt-1 truncate text-[13px] text-[#8B909C]">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md'
}: {
  value: T
  options: { value: T; label: React.ReactNode; count?: number }[]
  onChange: (value: T) => void
  size?: 'sm' | 'md'
}): React.JSX.Element {
  return (
    <div className={cn('inline-flex items-center gap-2', size === 'sm' && 'gap-1.5')}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[18px] border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
            size === 'sm' ? 'h-8 px-3 text-[12px]' : 'h-9 px-3.5 text-[13px]',
            value === option.value
              ? 'border-accent text-accent'
              : 'border-[#242832] text-[#8B909C] hover:border-[#323845] hover:text-[#F4F5F7]'
          )}
        >
          {option.label}
          {typeof option.count === 'number' && (
            <span className={cn('rounded px-1 text-[10px]', value === option.value ? 'bg-accent/15' : 'bg-white/5')}>
              {option.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

export function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <kbd className="rounded-md border border-[#242832] bg-[#12151B] px-1.5 py-0.5 font-sans text-[11px] text-[#8B909C]">
      {children}
    </kbd>
  )
}
