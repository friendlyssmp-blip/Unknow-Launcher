import { useCallback, useEffect, useRef } from 'react'

/**
 * 3D tilt driven by the pointer with requestAnimationFrame. The card turns up
 * to 7 degrees on each axis, lifts to scale 1.02 and moves a soft reflection
 * with the cursor. Leaving the card returns it smoothly in 250 ms.
 *
 * Only transform and opacity change. Touch, "Animations" off, reduced motion
 * and a paused launcher (minimised or game running) keep the card flat.
 */
export function useTilt(maxDegrees = 7): {
  ref: React.RefObject<HTMLDivElement>
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void
  onPointerLeave: () => void
} {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const last = useRef({ x: 0, y: 0, active: false })

  useEffect(() => {
    return () => cancelAnimationFrame(frame.current)
  }, [])

  const enabled = (): boolean => {
    if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return false
    const root = document.documentElement
    if (root.dataset.animations === 'false') return false
    if (root.dataset.motionPaused === 'true') return false
    return true
  }

  const reset = useCallback((): void => {
    last.current.active = false
    cancelAnimationFrame(frame.current)
    const node = ref.current
    if (!node) return
    node.style.transition = 'transform 250ms cubic-bezier(0.22, 1, 0.36, 1)'
    node.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale(1)'
    const shine = node.querySelector<HTMLElement>('.tilt-shine')
    if (shine) {
      shine.style.transition = 'transform 250ms cubic-bezier(0.22, 1, 0.36, 1)'
      shine.style.transform = 'translate3d(0px, 0px, 0)'
    }
  }, [])

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      if (event.pointerType !== 'mouse') return
      if (!enabled()) return
      last.current = { x: event.clientX, y: event.clientY, active: true }
      if (frame.current) return
      frame.current = requestAnimationFrame(() => {
        frame.current = 0
        const node = ref.current
        if (!node || !last.current.active) return
        const rect = node.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        const x = Math.max(0, Math.min(1, (last.current.x - rect.left) / rect.width))
        const y = Math.max(0, Math.min(1, (last.current.y - rect.top) / rect.height))
        const rotateY = (x - 0.5) * maxDegrees * 2
        const rotateX = (0.5 - y) * maxDegrees * 2
        node.style.transition = 'transform 90ms linear'
        node.style.transform = `perspective(900px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale(1.02)`
        const shine = node.querySelector<HTMLElement>('.tilt-shine')
        if (shine) {
          shine.style.transition = 'transform 90ms linear'
          shine.style.transform = `translate3d(${((x - 0.5) * rect.width).toFixed(1)}px, ${((y - 0.5) * rect.height).toFixed(1)}px, 0)`
        }
      })
    },
    [maxDegrees]
  )

  return { ref, onPointerMove, onPointerLeave: reset }
}
