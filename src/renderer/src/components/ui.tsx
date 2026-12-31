import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Loader2, Search, Trash2, X } from 'lucide-react'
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
  loading = false,
  success = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  success?: boolean
}): React.JSX.Element {
  const variants: Record<ButtonVariant, string> = {
    primary:
      'btn-primary-glow border border-transparent bg-accent text-[rgb(var(--accent-ink,13_15_19))] hover:bg-accent-hover active:bg-accent-active',
    secondary:
      'border border-[#242832] bg-transparent text-[#F4F5F7] hover:border-accent/50 hover:bg-accent/[0.06] active:bg-accent/10',
    ghost: 'border border-transparent text-[#8B909C] hover:bg-white/[0.04] hover:text-[#F4F5F7] active:bg-white/[0.07]',
    outline: 'border border-[#242832] bg-transparent text-[#F4F5F7] hover:border-accent/60',
    danger: 'border border-[#F87171]/25 bg-transparent text-[#F87171] hover:bg-[#F87171]/10 active:bg-[#F87171]/15',
    success: 'border border-[#4ADE80]/25 bg-transparent text-[#4ADE80] hover:bg-[#4ADE80]/10'
  }
  const sizes: Record<ButtonSize, string> = {
    xs: 'h-7 px-2.5 text-[11px] gap-1 rounded-[10px]',
    // Small action inside cards and rows (Add, Join): 34 px high, 14 px sides.
    sm: 'h-[34px] px-[14px] text-[13px] gap-1.5 rounded-[12px]',
    // Normal button: 40 px high, 18 px sides.
    md: 'h-10 px-[18px] text-[14px] gap-2 rounded-[12px]',
    // Primary action (Play, New instance, Create): 52 px high, at least 180 px wide.
    lg: 'h-[52px] min-w-[180px] px-6 text-[16px] gap-2.5 rounded-[14px]'
  }
  return (
    <button
      {...props}
      // `onClick` is pulled out of the props above so it must be attached again;
      // without this line every Button in the app loses its handler (0.9.4).
      onClick={onClick}
      data-state={loading ? 'loading' : success ? 'success' : props.disabled ? 'disabled' : undefined}
      className={cn(
        'press-scale inline-flex items-center justify-center rounded-[12px] font-medium transition-[background-color,border-color,color,opacity,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45',
        variants[variant],
        sizes[size],
        success && 'border-[#4ADE80]/40 text-[#4ADE80]',
        className
      )}
    >
      {success ? <Check size={16} className="hold-check" /> : loading ? <Loader2 size={16} className="animate-spin" /> : children}
    </button>
  )
}

/** Quiet trash action that grows into red "Remove" on hover without moving the row. */
export function RemoveButton({
  onRetract,
  label = 'Remove',
  className,
  title
}: {
  onRetract: () => void
  label?: string
  className?: string
  title?: string
}): React.JSX.Element {
  return (
    <span className={cn('inline-flex w-[96px] shrink-0 justify-end', className)}>
      <button
        type="button"
        onClick={onRetract}
        title={title ?? label}
        aria-label={title ?? label}
        className="group/remove inline-flex h-8 items-center justify-center gap-1.5 overflow-hidden rounded-[10px] px-2 text-[12px] text-[#6B707C] transition-colors hover:bg-[#F87171]/10 hover:text-[#F87171] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Trash2 size={13} className="shrink-0 transition-colors group-hover/remove:text-[#F87171]" />
        <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover/remove:max-w-[64px] group-hover/remove:opacity-100 group-focus-visible/remove:max-w-[64px] group-focus-visible/remove:opacity-100">
          {label}
        </span>
      </button>
    </span>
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
        'press-scale inline-flex h-10 w-10 items-center justify-center rounded-[12px] text-[#8B909C] transition-colors hover:bg-white/[0.04] hover:text-[#F4F5F7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45',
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
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full' | 'add'
  fullScreen?: boolean
}): React.JSX.Element | null {
  // The window stays mounted while it fades out (160 ms), so closing has the
  // same soft fade and scale as opening instead of vanishing in one frame.
  const [rendered, setRendered] = useState(open)
  const [phase, setPhase] = useState<'in' | 'out'>(open ? 'in' : 'out')
  useEffect(() => {
    if (open) {
      setRendered(true)
      setPhase('in')
      return
    }
    if (!rendered) return
    setPhase('out')
    const timer = window.setTimeout(() => setRendered(false), 160)
    return () => window.clearTimeout(timer)
  }, [open])
  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open && !rendered) return null
  const widths = {
    sm: 'max-w-lg',
    md: 'max-w-2xl',
    lg: 'max-w-[820px]',
    xl: 'max-w-[1120px]',
    full: 'max-w-[95vw]',
    // Add content: 90% of the window, up to 1280 px.
    add: 'max-w-[min(1280px,90vw)]'
  }
  const large = size === 'add' || fullScreen
  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-[#07080A]/90 p-4',
        open ? 'modal-backdrop-in' : 'modal-backdrop-out'
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          // Capped to the window: the body scrolls and the footer stays on screen.
          'flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-[14px] border border-[#242832] bg-[#0D0F13]',
          open ? 'modal-panel-in' : 'modal-panel-out',
          fullScreen ? 'h-[92vh] max-w-[97vw]' : widths[size],
          size === 'add' && 'h-[90vh]'
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#242832] px-6 py-[18px]">
          <div className="min-w-0">
            <h2 className="truncate text-[22px] font-semibold text-[#F4F5F7]">{title}</h2>
            {subtitle && <p className="mt-1 truncate text-[13px] text-[#8B909C]">{subtitle}</p>}
          </div>
          <IconButton onClick={onClose} aria-label="Close" className="-mr-2 -mt-1">
            <X size={18} />
          </IconButton>
        </div>
        <div
          className={cn(
            'min-h-0 flex-1',
            large && size !== 'add' ? 'overflow-hidden p-0' : undefined,
            size === 'add' ? 'flex flex-col overflow-hidden p-0' : large ? undefined : 'overflow-y-auto p-6'
          )}
        >
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-[#1C1F26] bg-[#0D0F13] px-6 py-4">{footer}</div>}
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

interface SelectOption {
  value: string
  label: React.ReactNode
  text: string
  disabled?: boolean
}

function optionText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(optionText).join('')
  if (React.isValidElement(node)) return optionText((node.props as { children?: React.ReactNode }).children)
  return ''
}

/** Reads <option> children so every existing call site keeps working. */
function collectOptions(children: React.ReactNode): SelectOption[] {
  const options: SelectOption[] = []
  const walk = (nodes: React.ReactNode): void => {
    React.Children.forEach(nodes, (child) => {
      if (!React.isValidElement(child)) return
      if (child.type === React.Fragment) {
        walk((child.props as { children?: React.ReactNode }).children)
        return
      }
      if (child.type !== 'option') return
      const props = child.props as {
        value?: string | number
        disabled?: boolean
        children?: React.ReactNode
      }
      const text = optionText(props.children).trim()
      options.push({
        value: props.value === undefined ? text : String(props.value),
        label: props.children,
        text,
        disabled: props.disabled
      })
    })
  }
  walk(children)
  return options
}

/**
 * One custom dropdown for the whole launcher: dark surface, keyboard support
 * (Enter/Space opens, arrows move, Enter picks, Esc closes) and never the white
 * native popup with unreadable text. Existing <option> children still work.
 */
export function Select({
  className,
  children,
  value,
  onChange,
  disabled,
  id,
  name,
  title,
  style,
  'aria-label': ariaLabel
}: {
  className?: string
  children?: React.ReactNode
  value?: string | number | readonly string[]
  onChange?: (event: { target: { value: string } }) => void
  disabled?: boolean
  id?: string
  name?: string
  title?: string
  style?: React.CSSProperties
  'aria-label'?: string
  autoFocus?: boolean
}): React.JSX.Element {
  const options = useMemo(() => collectOptions(children), [children])
  const current = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === current)
  )
  const selected = options.find((option) => option.value === current) ?? options[selectedIndex]
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(selectedIndex)
  const [rect, setRect] = useState<{ left: number; top: number; width: number; bottom: number; openUp: boolean } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = React.useId()

  const place = (): void => {
    const el = buttonRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const height = Math.min(280, Math.max(44, options.length * 38 + 8))
    const openUp = box.bottom + height + 8 > window.innerHeight && box.top > height + 8
    setRect({ left: box.left, top: box.top, width: box.width, bottom: box.bottom, openUp })
  }

  const show = (next: boolean): void => {
    if (next) {
      setActive(selectedIndex)
      place()
    }
    setOpen(next)
  }

  useEffect(() => {
    if (!open) return
    const onScroll = (): void => place()
    const onPointer = (event: MouseEvent): void => {
      const target = event.target as Node
      if (buttonRef.current?.contains(target) || listRef.current?.contains(target)) return
      setOpen(false)
    }
    window.addEventListener('resize', onScroll)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('mousedown', onPointer, true)
    return () => {
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('mousedown', onPointer, true)
    }
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    listRef.current?.focus()
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const choose = (index: number): void => {
    const option = options[index]
    if (!option || option.disabled) return
    setOpen(false)
    buttonRef.current?.focus()
    if (option.value !== current) onChange?.({ target: { value: option.value } })
  }

  const onListKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const count = options.length
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      buttonRef.current?.focus()
      return
    }
    if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      let next = active
      for (let tries = 0; tries < count; tries++) {
        next = (next + step + count) % count
        if (!options[next]?.disabled) break
      }
      setActive(next)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setActive(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      setActive(Math.max(0, count - 1))
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(active)
      return
    }
    if (event.key.length === 1) {
      const letter = event.key.toLowerCase()
      const start = active + 1
      for (let offset = 0; offset < count; offset++) {
        const index = (start + offset) % count
        if (options[index]?.text.toLowerCase().startsWith(letter)) {
          setActive(index)
          break
        }
      }
    }
  }

  return (
    <div className={cn('relative', className)} style={style}>
      <button
        ref={buttonRef}
        type="button"
        id={id}
        name={name}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => show(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) show(true)
          }
        }}
        className={cn(
          inputClass,
          'flex h-11 w-full cursor-pointer items-center justify-between gap-2 pr-10 text-left',
          disabled && 'cursor-not-allowed',
          !selected && 'text-[#6B707C]'
        )}
      >
        <span className="min-w-0 flex-1 truncate">{selected ? selected.label : 'Select'}</span>
        <ChevronDown
          size={14}
          className={cn(
            'pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#8B909C] transition-transform duration-150',
            open && 'rotate-180'
          )}
        />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-activedescendant={`${listId}-${active}`}
            onKeyDown={onListKey}
            className="dropdown-panel fixed z-[100] overflow-y-auto rounded-[12px] border border-[#242832] bg-[#12151B] p-1 outline-none"
            style={{
              left: rect.left,
              width: Math.max(rect.width, 160),
              maxHeight: 280,
              ...(rect.openUp
                ? { bottom: window.innerHeight - rect.top + 6 }
                : { top: rect.bottom + 6 })
            }}
          >
            {options.map((option, index) => (
              <button
                key={`${option.value}-${index}`}
                id={`${listId}-${index}`}
                data-index={index}
                type="button"
                role="option"
                aria-selected={index === selectedIndex}
                disabled={option.disabled}
                onMouseEnter={() => !option.disabled && setActive(index)}
                onClick={() => choose(index)}
                className={cn(
                  'flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                  index === active
                    ? 'bg-[#1C1F26] text-[#F4F5F7]'
                    : 'text-[#A7ACB8] hover:bg-[#1C1F26] hover:text-[#F4F5F7]',
                  index === selectedIndex && 'font-medium text-accent'
                )}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {index === selectedIndex && <Check size={14} className="shrink-0 text-accent" />}
              </button>
            ))}
          </div>,
          document.body
        )}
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
        'inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-[18px] border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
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
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={cn('h-1.5 w-full overflow-hidden rounded-[3px] bg-[#242832]', className)}
    >
      {/* Only transform moves: no width animation and no layout work. */}
      <div
        className={cn('h-full w-full origin-left rounded-[3px] transition-transform duration-200 ease-out', colors[color])}
        style={{ transform: `scaleX(${percent / 100})` }}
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
  // One highlight slides from the previous option to the next one instead of
  // two buttons switching colour abruptly. Measured, then moved with transform.
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const measure = (): void => {
      const index = options.findIndex((option) => option.value === value)
      const el = buttons.current[index]
      if (!el) {
        setThumb(null)
        return
      }
      setThumb({ left: el.offsetLeft, width: el.offsetWidth })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [value, options])
  const height = size === 'sm' ? 'h-8' : 'h-[34px]'
  return (
    <div className={cn('relative inline-flex items-center gap-1 rounded-[18px] border border-[#242832] p-0.5', height)}>
      {thumb && (
        <span
          aria-hidden="true"
          className="sliding-thumb pointer-events-none absolute left-0 top-0.5 h-[calc(100%-4px)] rounded-[16px] border border-accent bg-accent/10"
          style={{
            width: 100,
            transform: `translateX(${thumb.left}px) scaleX(${thumb.width / 100})`,
            transformOrigin: 'left center',
            opacity: thumb.width > 0 ? 1 : 0
          }}
        />
      )}
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(el) => {
            buttons.current[index] = el
          }}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'relative z-10 inline-flex h-full items-center gap-1.5 rounded-[16px] px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
            size === 'sm' ? 'text-[12px]' : 'text-[13px]',
            value === option.value
              ? 'text-accent'
              : 'text-[#8B909C] hover:text-[#F4F5F7]'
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
