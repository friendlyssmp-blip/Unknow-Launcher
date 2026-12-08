import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Loader2, X } from 'lucide-react'
import { cn } from '../lib/utils'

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
  // Flat, quiet buttons: one accent fill for the main action, a translucent
  // fill for everything else. No gradient, no glow, no per-click state.
  const variants: Record<ButtonVariant, string> = {
    primary: 'bg-accent text-ink-950 hover:bg-accent-hover',
    secondary: 'bg-white/[0.06] text-neutral-200 hover:bg-white/[0.1]',
    ghost: 'text-neutral-400 hover:text-white hover:bg-white/[0.06]',
    outline: 'border border-white/10 text-neutral-300 hover:border-white/20 hover:text-white',
    danger: 'bg-red-500/10 text-red-400 hover:bg-red-500/20',
    success: 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
  }
  const sizes: Record<ButtonSize, string> = {
    xs: 'h-6 px-2 text-[10.5px] gap-1 rounded-md',
    sm: 'h-7 px-2.5 text-[11.5px] gap-1.5 rounded-md',
    md: 'h-8 px-3 text-[12px] gap-1.5 rounded-lg',
    lg: 'h-9 px-4 text-[12.5px] gap-2 rounded-lg'
  }
  return (
    <button
      {...props}
      // `onClick` is pulled out of the props above so the ripple could wrap it;
      // the ripple is gone, and without this line every Button in the app lost
      // its handler (0.9.4): Update, Download, Import, Accept all did nothing.
      onClick={onClick}
      className={cn(
        'press-scale inline-flex items-center justify-center font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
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
        'inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-40',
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
    neutral: 'bg-white/[0.06] text-neutral-400',
    accent: 'bg-accent/10 text-accent',
    green: 'bg-emerald-500/10 text-emerald-400',
    blue: 'bg-sky-500/10 text-sky-400',
    purple: 'bg-accent/10 text-accent',
    red: 'bg-red-500/10 text-red-400',
    yellow: 'bg-amber-500/10 text-amber-400',
    orange: 'bg-[#f16436]/10 text-[#ff8a5c]'
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none',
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
  const widths = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-6xl', full: 'max-w-[95vw]' }
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className={cn(
          // Capped to the window: the body scrolls and the footer stays on screen.
          'flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-xl border border-white/10 bg-ink-850 shadow-2xl animate-slide-up',
          fullScreen ? 'h-[92vh] max-w-[97vw]' : widths[size],
          fullScreen && 'max-w-[97vw]'
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-[13.5px] font-semibold text-white">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-[11px] text-neutral-500">{subtitle}</p>}
          </div>
          <IconButton onClick={onClose} aria-label="Close" className="-mr-1 -mt-0.5">
            <X size={15} />
          </IconButton>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto', fullScreen ? 'p-0' : 'p-4')}>{children}</div>
        {footer && <div className="border-t border-white/[0.06] bg-ink-900/40 px-4 py-2.5">{footer}</div>}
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
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-neutral-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-relaxed text-neutral-500">{hint}</span>}
    </label>
  )
}

export const inputClass =
  'w-full rounded-lg border border-ink-600 bg-ink-800 px-3 text-[13px] text-neutral-200 placeholder:text-neutral-600 transition-colors focus:border-accent/60 focus:bg-ink-750'

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return <input {...props} className={cn(inputClass, 'h-9', props.className)} />
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.JSX.Element {
  return <textarea {...props} className={cn(inputClass, 'min-h-20 py-2', props.className)} />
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
        className={cn(inputClass, 'h-9 appearance-none pr-8', className)}
      >
        {children}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
    </div>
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
        'flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 motion-reduce:transition-none disabled:opacity-40',
        checked ? 'bg-accent' : 'bg-white/15'
      )}
      role="switch"
      aria-checked={checked}
    >
      <span
        className={cn(
          'block h-4 w-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.35)] transition-transform duration-200 motion-reduce:transition-none',
          checked ? 'translate-x-4' : 'translate-x-0'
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
        'h-3.5 w-3.5 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-40',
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
  const colors = { accent: 'brand-gradient', green: 'bg-emerald-500', blue: 'bg-sky-500' }
  if (indeterminate) {
    // A moving sheen instead of a fake percentage: transform only, so it never
    // costs layout work and stops with reduced motion.
    return (
      <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-white/5', className)}>
        <div className={cn('progress-sheen h-full w-1/2 rounded-full opacity-80', colors[color])} />
      </div>
    )
  }
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-white/5', className)}>
      <div
        className={cn('h-full rounded-full transition-[width] duration-200', colors[color])}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

export function Skeleton({ className }: { className?: string }): React.JSX.Element {
  return <div className={cn('skeleton rounded-lg', className)} />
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
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      {icon && (
        <div className="mb-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-3.5 text-neutral-400">{icon}</div>
      )}
      <h3 className="text-sm font-semibold text-neutral-200">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-neutral-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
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
    <div className="mb-2 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[12px] font-semibold text-neutral-200">{title}</h2>
        {subtitle && <p className="mt-0.5 truncate text-[10.5px] text-neutral-600">{subtitle}</p>}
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
    <div className={cn('inline-flex items-center gap-1 rounded-lg border border-white/5 bg-ink-800 p-1', size === 'sm' && 'p-0.5')}>
      {options.map((option) => (
        <button
          key={option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'flex items-center gap-1.5 rounded-md font-medium transition-colors',
            size === 'sm' ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
            value === option.value ? 'bg-ink-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-200'
          )}
        >
          {option.label}
          {typeof option.count === 'number' && (
            <span className={cn('rounded px-1 text-[10px]', value === option.value ? 'bg-white/10' : 'bg-white/5')}>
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
    <kbd className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-sans text-[10px] text-neutral-500">
      {children}
    </kbd>
  )
}
