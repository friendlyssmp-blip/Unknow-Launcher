import { useCallback, useRef } from 'react'

/**
 * 3D tilt for cards, driven by the pointer with a small radius so the content
 * never becomes hard to read. Returns handlers to spread on the card plus the
 * CSS variables the glow layer reads. Touch and reduced motion keep the card
 * flat: the handlers simply do nothing.
 */
export function useTilt(maxDegrees = 4): {
  ref: React.RefObject<HTMLDivElement>
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void
  onPointerLeave: () => void
} {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useRef(0)

  const reset = useCallback((): void => {
    const node = ref.current
    if (!node) return
    node.style.transform = ''
    node.style.setProperty('--tilt-x', '50%')
    node.style.setProperty('--tilt-y', '50%')
  }, [])

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      if (event.pointerType !== 'mouse') return
      const node = ref.current
      if (!node) return
      if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
      if (document.documentElement.dataset.animations === 'false') return
      const rect = node.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width
      const y = (event.clientY - rect.top) / rect.height
      const rotateY = (x - 0.5) * maxDegrees * 2
      const rotateX = (0.5 - y) * maxDegrees * 2
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        node.style.transform = `perspective(900px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-2px)`
        node.style.setProperty('--tilt-x', `${(x * 100).toFixed(1)}%`)
        node.style.setProperty('--tilt-y', `${(y * 100).toFixed(1)}%`)
      })
    },
    [maxDegrees]
  )

  return { ref, onPointerMove, onPointerLeave: reset }
}
