import { useEffect, useMemo, useRef, useState } from 'react'

/**
 * Fixed-height row windowing. Long folders (100+ mods) and long provider lists
 * only mount the rows that fit on screen plus a small overscan, which keeps
 * scrolling at 60 FPS and the DOM small. The container owns the scroll; the
 * caller renders the returned slice and offsets it with `paddingTop`.
 */
export interface VirtualRows {
  start: number
  end: number
  paddingTop: number
  totalHeight: number
  onScroll: (event: React.UIEvent<HTMLDivElement>) => void
  scrollToTop: () => void
}

export function useVirtualRows(
  count: number,
  options: { rowHeight: number; overscan?: number; containerRef?: React.RefObject<HTMLElement> }
): VirtualRows {
  const { rowHeight, overscan = 6 } = options
  const [scrollTop, setScrollTop] = useState(0)
  const [viewport, setViewport] = useState(640)
  const frame = useRef(0)
  const pending = useRef(0)
  const localRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const element = options.containerRef?.current ?? localRef.current
    if (!element) return
    const measure = (): void => setViewport(element.clientHeight || 640)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [options.containerRef])

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const onScroll = (event: React.UIEvent<HTMLDivElement>): void => {
    const top = event.currentTarget.scrollTop
    pending.current = top
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      setScrollTop(pending.current)
    })
  }

  const { start, end } = useMemo(() => {
    const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
    const visible = Math.ceil(viewport / rowHeight) + overscan * 2
    return { start: first, end: Math.min(count, first + visible) }
  }, [scrollTop, viewport, rowHeight, overscan, count])

  const scrollToTop = (): void => {
    const element = options.containerRef?.current ?? localRef.current
    if (element) element.scrollTop = 0
    setScrollTop(0)
  }

  return {
    start,
    end,
    paddingTop: start * rowHeight,
    totalHeight: count * rowHeight,
    onScroll,
    scrollToTop
  }
}
