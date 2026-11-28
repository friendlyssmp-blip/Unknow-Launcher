import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronUp, Info, X } from 'lucide-react'
import { useApp, type Toast } from '../store'
import { cn } from '../lib/utils'

const VISIBLE_LIMIT = 4
const TOAST_LIFE = { info: 4200, success: 4200, error: 7000 } as const

/**
 * One toast owns its own timer so hovering pauses only that card, and the
 * remaining time is kept when the pointer leaves. The thin bar shows how long
 * is left instead of a mystery disappearance.
 */
function ToastCard({
  toast,
  onDismiss
}: {
  toast: Toast
  onDismiss: (id: string) => void
}): React.JSX.Element {
  const life = TOAST_LIFE[toast.kind]
  const [remaining, setRemaining] = useState<number>(life)
  const [paused, setPaused] = useState(false)
  const startedAt = useRef(Date.now())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const schedule = useCallback(
    (delay: number): void => {
      if (timer.current) clearTimeout(timer.current)
      startedAt.current = Date.now()
      timer.current = setTimeout(() => onDismiss(toast.id), delay)
    },
    [onDismiss, toast.id]
  )

  useEffect(() => {
    // The timer is re-armed only when the pause state changes; `remaining`
    // already holds the time left at that moment.
    schedule(remaining)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [paused, schedule])

  const pause = (): void => {
    if (paused) return
    const elapsed = Date.now() - startedAt.current
    setRemaining((current) => Math.max(600, current - elapsed))
    setPaused(true)
  }

  const resume = (): void => {
    if (!paused) return
    setPaused(false)
  }

  return (
    <div
      role="status"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
      className={cn(
        'toast-card pointer-events-auto relative flex items-start gap-2.5 overflow-hidden rounded-xl border bg-ink-800/95 p-3 pr-2 shadow-2xl',
        toast.kind === 'error'
          ? 'border-red-500/30'
          : toast.kind === 'success'
            ? 'border-emerald-500/25'
            : 'border-white/10'
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg',
          toast.kind === 'error'
            ? 'bg-red-500/12 text-red-400'
            : toast.kind === 'success'
              ? 'bg-emerald-500/12 text-emerald-400'
              : 'bg-accent/12 text-accent'
        )}
      >
        {toast.kind === 'error' ? (
          <AlertTriangle size={13} />
        ) : toast.kind === 'success' ? (
          <CheckCircle2 size={13} />
        ) : (
          <Info size={13} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        {toast.title && <p className="mb-0.5 text-[11.5px] font-semibold text-neutral-100">{toast.title}</p>}
        <p className="text-[12px] leading-relaxed text-neutral-300">{toast.message}</p>
        {toast.action && (
          <button
            onClick={() => {
              toast.action?.run()
              onDismiss(toast.id)
            }}
            className="mt-1.5 text-[11px] font-semibold text-accent transition-colors hover:text-white"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="mt-0.5 shrink-0 rounded p-1 text-neutral-600 transition-colors hover:bg-white/5 hover:text-white"
        aria-label="Dismiss notification"
      >
        <X size={12} />
      </button>
      <span
        aria-hidden
        className="toast-progress absolute inset-x-0 bottom-0 h-[2px] origin-left bg-accent/50"
        style={{
          animationDuration: `${remaining}ms`,
          animationPlayState: paused ? 'paused' : 'running',
          background:
            toast.kind === 'error'
              ? 'rgb(248 113 113 / 0.55)'
              : toast.kind === 'success'
                ? 'rgb(52 211 153 / 0.55)'
                : undefined
        }}
      />
    </div>
  )
}

/**
 * Stacked notifications. Only the newest four are expanded; older ones collapse
 * into one "N more" pill so a burst of installs can never cover the window.
 * Identical messages are merged in the store, not repeated here.
 */
export function Toasts(): React.JSX.Element | null {
  const toasts = useApp((state) => state.toasts)
  const dismissToast = useApp((state) => state.dismissToast)
  const dismissAll = useApp((state) => state.dismissAllToasts)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    // A new notification always brings the stack back into view.
    if (toasts.length > 0) setExpanded((current) => (toasts.length <= VISIBLE_LIMIT ? false : current))
  }, [toasts.length])

  if (!toasts.length) return null
  const overflow = Math.max(0, toasts.length - VISIBLE_LIMIT)
  const showAll = expanded || overflow === 0
  const visible = showAll ? toasts.slice(-12) : toasts.slice(-VISIBLE_LIMIT)

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[352px] max-w-[92vw] flex-col gap-2">
      {!showAll && (
        <button
          onClick={() => setExpanded(true)}
          className="pointer-events-auto ml-auto flex items-center gap-1.5 rounded-full border border-white/10 bg-ink-800/95 px-2.5 py-1 text-[10.5px] font-medium text-neutral-400 shadow-lg transition-colors hover:text-white"
        >
          <ChevronUp size={11} /> {overflow} more notification{overflow === 1 ? '' : 's'}
        </button>
      )}
      {visible.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
      {toasts.length > 1 && (
        <button
          onClick={dismissAll}
          className="pointer-events-auto ml-auto text-[10px] text-neutral-600 transition-colors hover:text-neutral-300"
        >
          Clear all
        </button>
      )}
    </div>
  )
}
