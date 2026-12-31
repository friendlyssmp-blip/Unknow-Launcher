import { useEffect, useRef, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { cn } from '../lib/utils'

/**
 * Destructive action that runs only after a real 3 second hold. A red fill
 * advances with the hold; releasing early, leaving with the pointer or the
 * keyboard cancels and the fill slides back. Space and Enter also hold.
 */
export function HoldButton({
  label = 'Hold to remove',
  onConfirm,
  disabled = false,
  className,
  icon = true,
  tone = 'danger'
}: {
  label?: string
  onConfirm: () => void | Promise<void>
  disabled?: boolean
  className?: string
  icon?: boolean
  tone?: 'danger' | 'accent'
}): React.JSX.Element {
  const [done, setDone] = useState(false)
  const [holding, setHolding] = useState(false)
  const frame = useRef(0)
  const started = useRef(0)
  const fill = useRef<HTMLSpanElement>(null)
  const finishTimer = useRef(0)
  const finished = useRef(false)

  const paint = (value: number): void => {
    if (fill.current) fill.current.style.transform = `scaleX(${Math.max(0, Math.min(1, value))})`
  }

  const cancel = (): void => {
    if (finished.current) return
    cancelAnimationFrame(frame.current)
    frame.current = 0
    setHolding(false)
    if (fill.current) fill.current.style.transition = 'transform 180ms ease-out'
    paint(0)
  }

  const begin = (): void => {
    if (disabled || finished.current || frame.current) return
    setHolding(true)
    if (fill.current) fill.current.style.transition = 'none'
    started.current = performance.now()
    const step = (now: number): void => {
      const value = (now - started.current) / 3000
      paint(value)
      if (value >= 1) {
        frame.current = 0
        finished.current = true
        setHolding(false)
        setDone(true)
        finishTimer.current = window.setTimeout(() => {
          void onConfirm()
        }, 320)
        return
      }
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }

  useEffect(() => {
    return () => {
      cancelAnimationFrame(frame.current)
      window.clearTimeout(finishTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!disabled) return
    cancel()
  }, [disabled])

  const danger = tone === 'danger'
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture?.(event.pointerId)
        begin()
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(event) => {
        if (event.key !== ' ' && event.key !== 'Enter') return
        event.preventDefault()
        if (!event.repeat) begin()
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault()
          cancel()
        }
      }}
      onBlur={cancel}
      aria-label={label}
      className={cn(
        'relative isolate inline-flex h-[34px] select-none items-center justify-center gap-1.5 overflow-hidden rounded-[12px] border px-[14px] text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
        done
          ? 'border-[#4ADE80]/40 text-[#4ADE80]'
          : danger
            ? 'border-[#F87171]/30 text-[#F87171] hover:bg-[#F87171]/10'
            : 'border-accent/40 text-accent hover:bg-accent/10',
        className
      )}
    >
      <span
        ref={fill}
        aria-hidden="true"
        className={cn(
          'absolute inset-0 -z-10 origin-left',
          danger ? 'bg-[#F87171]/30' : 'bg-accent/25'
        )}
        style={{ transform: 'scaleX(0)' }}
      />
      {done ? (
        <>
          <Check size={13} className="hold-check" /> Removed
        </>
      ) : (
        <>
          {icon && <Trash2 size={13} className={holding ? 'opacity-80' : undefined} />}
          {holding ? 'Keep holding…' : label}
        </>
      )}
    </button>
  )
}
