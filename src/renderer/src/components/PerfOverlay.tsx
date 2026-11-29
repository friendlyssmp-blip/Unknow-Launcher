import { useEffect, useRef, useState } from 'react'
import { GripVertical } from 'lucide-react'
import type { PerfSnapshot } from '@shared/types'

/**
 * Corner diagnostic panel. FPS is measured with requestAnimationFrame, the rest
 * comes from the main process once every two seconds. It is opt-in from
 * Settings > Advanced and costs one short interval while visible.
 *
 * The panel can be dragged anywhere and remembers where it was left; the
 * position is clamped to the window so it cannot be lost off screen.
 */
const STORAGE_KEY = 'unknow.perfOverlay.position'
const MARGIN = 8

interface Position {
  left: number
  top: number
}

function defaultPosition(): Position {
  return {
    left: 76,
    top: Math.max(MARGIN, window.innerHeight - 46)
  }
}

function clamp(left: number, top: number, width: number, height: number): Position {
  return {
    left: Math.min(Math.max(MARGIN, left), Math.max(MARGIN, window.innerWidth - width - MARGIN)),
    top: Math.min(Math.max(MARGIN, top), Math.max(MARGIN, window.innerHeight - height - MARGIN))
  }
}

function storedPosition(): Position {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultPosition()
    const parsed = JSON.parse(raw) as Partial<Position>
    if (typeof parsed.left !== 'number' || typeof parsed.top !== 'number') return defaultPosition()
    if (!Number.isFinite(parsed.left) || !Number.isFinite(parsed.top)) return defaultPosition()
    return { left: parsed.left, top: parsed.top }
  } catch {
    return defaultPosition()
  }
}

export function PerfOverlay(): React.JSX.Element | null {
  const [perf, setPerf] = useState<PerfSnapshot | null>(null)
  const [fps, setFps] = useState(0)
  const [position, setPosition] = useState<Position>(storedPosition)
  const [dragging, setDragging] = useState(false)
  const frames = useRef(0)
  const startedAt = useRef(performance.now())
  const panel = useRef<HTMLDivElement>(null)
  const grab = useRef<{ dx: number; dy: number } | null>(null)

  useEffect(() => {
    let active = true
    const load = (): void => {
      window.api.app
        .perf()
        .then((value) => active && setPerf(value))
        .catch(() => undefined)
    }
    load()
    const timer = setInterval(load, 2000)

    let frame = 0
    const count = (): void => {
      const now = performance.now()
      frames.current += 1
      if (now - startedAt.current >= 1000) {
        setFps(Math.round((frames.current * 1000) / (now - startedAt.current)))
        frames.current = 0
        startedAt.current = now
      }
      frame = requestAnimationFrame(count)
    }
    frame = requestAnimationFrame(count)
    return () => {
      active = false
      clearInterval(timer)
      cancelAnimationFrame(frame)
    }
  }, [])

  // Keep a position saved on another screen size inside the current window.
  useEffect(() => {
    if (!panel.current) return
    const keepInside = (): void => {
      const rect = panel.current?.getBoundingClientRect()
      if (!rect) return
      setPosition((current) => clamp(current.left, current.top, rect.width, rect.height))
    }
    const observer = new ResizeObserver(keepInside)
    if (panel.current) observer.observe(panel.current)
    window.addEventListener('resize', keepInside)
    keepInside()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', keepInside)
    }
  }, [])

  const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    grab.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top }
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const offset = grab.current
    const rect = panel.current?.getBoundingClientRect()
    if (!offset || !rect) return
    setPosition(clamp(event.clientX - offset.dx, event.clientY - offset.dy, rect.width, rect.height))
  }

  const endDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!grab.current) return
    grab.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(position))
    } catch {
      // A full storage quota only means the position is not remembered.
    }
  }

  if (!perf) return null
  const item = (label: string, value: string, tone = 'text-neutral-300'): React.JSX.Element => (
    <span className="flex items-baseline gap-1">
      <span className="text-[9px] uppercase tracking-wider text-neutral-600">{label}</span>
      <span className={`tabular text-[10.5px] font-medium ${tone}`}>{value}</span>
    </span>
  )
  return (
    <div
      ref={panel}
      role="status"
      aria-label="Performance overlay"
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={`fixed z-50 flex touch-none select-none items-center gap-2.5 rounded-lg border border-white/10 bg-ink-900/85 py-1.5 pl-1 pr-2.5 shadow-lg ${
        dragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={{ left: position.left, top: position.top }}
      title="Drag to move · Settings > Advanced"
    >
      <GripVertical size={11} className="shrink-0 text-neutral-600" aria-hidden />
      {item('FPS', String(fps), fps >= 55 ? 'text-emerald-300' : fps >= 35 ? 'text-amber-300' : 'text-red-300')}
      {item('CPU', `${perf.cpuPercent}%`)}
      {item('RAM', `${perf.rssMb} MB`)}
      {item('Lag', `${perf.eventLoopLagMs} ms`, perf.eventLoopLagMs > 100 ? 'text-red-300' : 'text-neutral-300')}
      {!perf.rendererResponsive && <span className="text-[10px] font-medium text-red-300">Frozen</span>}
    </div>
  )
}
