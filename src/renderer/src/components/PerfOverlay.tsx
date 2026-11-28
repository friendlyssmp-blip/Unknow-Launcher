import { useEffect, useRef, useState } from 'react'
import type { PerfSnapshot } from '@shared/types'

/**
 * Corner diagnostic panel. FPS is measured with requestAnimationFrame, the rest
 * comes from the main process once every two seconds. It is opt-in from
 * Settings > Advanced and costs one short interval while visible.
 */
export function PerfOverlay(): React.JSX.Element | null {
  const [perf, setPerf] = useState<PerfSnapshot | null>(null)
  const [fps, setFps] = useState(0)
  const frames = useRef(0)
  const startedAt = useRef(performance.now())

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

  if (!perf) return null
  const item = (label: string, value: string, tone = 'text-neutral-300'): React.JSX.Element => (
    <span className="flex items-baseline gap-1">
      <span className="text-[9px] uppercase tracking-wider text-neutral-600">{label}</span>
      <span className={`tabular text-[10.5px] font-medium ${tone}`}>{value}</span>
    </span>
  )
  return (
    <div
      className="pointer-events-none fixed bottom-3 left-[76px] z-50 flex items-center gap-3 rounded-lg border border-white/10 bg-ink-900/85 px-2.5 py-1.5 shadow-lg"
      title="Performance overlay · Settings > Advanced"
    >
      {item('FPS', String(fps), fps >= 55 ? 'text-emerald-300' : fps >= 35 ? 'text-amber-300' : 'text-red-300')}
      {item('CPU', `${perf.cpuPercent}%`)}
      {item('RAM', `${perf.rssMb} MB`)}
      {item('Lag', `${perf.eventLoopLagMs} ms`, perf.eventLoopLagMs > 100 ? 'text-red-300' : 'text-neutral-300')}
      {!perf.rendererResponsive && <span className="text-[10px] font-medium text-red-300">Frozen</span>}
    </div>
  )
}
