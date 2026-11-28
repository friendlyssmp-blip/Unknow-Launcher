import { useEffect, useRef } from 'react'
import { useApp } from '../store'
import { mediaUrl } from '../lib/utils'

/**
 * Launcher background: deep violet base, slow aurora blobs (CSS) and a canvas
 * starfield on top. Everything is decorative, so the whole layer is inert and
 * hidden from assistive tech.
 *
 * Performance contract:
 * - one rAF loop, delta clamped so a hitch never jumps the stars;
 * - the loop stops while the window is hidden, unfocused or a game runs;
 * - frame time is sampled and the loop drops to 30 fps when the machine cannot
 *   hold 60, which keeps a weak GPU from heating up on a background;
 * - devicePixelRatio is capped and small windows render fewer stars;
 * - "reduce animations" or a static background paints one frame and stops.
 */

interface Star {
  x: number
  y: number
  depth: number
  radius: number
  speed: number
  phase: number
  blink: number
  color: string
}

interface Shooting {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  color: string
}

const STAR_COLORS = [
  'rgba(196, 181, 253, 0.95)',
  'rgba(232, 121, 249, 0.9)',
  'rgba(214, 232, 255, 0.95)',
  'rgba(224, 213, 255, 0.9)'
]

const AURORAS = [
  { color: '139, 92, 246', top: '-12%', left: '-8%', size: '48vw', duration: '26s', delay: '0s' },
  { color: '217, 70, 239', top: '8%', left: '58%', size: '44vw', duration: '30s', delay: '-6s' },
  { color: '99, 102, 241', top: '55%', left: '-10%', size: '52vw', duration: '24s', delay: '-12s' },
  { color: '236, 72, 153', top: '62%', left: '62%', size: '40vw', duration: '28s', delay: '-3s' },
  { color: '124, 58, 237', top: '28%', left: '28%', size: '36vw', duration: '22s', delay: '-9s' }
]

function starCount(area: number, saving: boolean): number {
  const base = Math.round(area / 14000)
  const capped = Math.max(40, Math.min(110, base))
  return saving ? Math.round(capped * 0.55) : capped
}

function makeStar(width: number, height: number, index: number): Star {
  const random = (min: number, max: number): number => min + Math.random() * (max - min)
  // Power curve: many faint far stars, few bright close ones.
  const depth = 0.2 + 0.8 * Math.pow(Math.random(), 2.2)
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    depth,
    radius: 0.4 + depth * 1.6,
    speed: 3 + depth * 16,
    phase: Math.random() * Math.PI * 2,
    blink: 0.045 + Math.random() * 0.05,
    color: STAR_COLORS[index % STAR_COLORS.length]
  }
}

function drawStarField(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stars: Star[],
  time: number,
  pointerX: number,
  pointerY: number,
  showConstellations: boolean
): void {
  ctx.clearRect(0, 0, width, height)

  const screenX: number[] = []
  const screenY: number[] = []
  for (const star of stars) {
    const driftX = pointerX * star.depth * 22
    const driftY = pointerY * star.depth * 10
    const x = ((star.x + driftX) % width + width) % width
    const y = ((star.y + driftY) % height + height) % height
    screenX.push(x)
    screenY.push(y)
    const twinkle = 0.7 + 0.3 * Math.sin(time * star.blink * 6.28 + star.phase)
    const radius = star.radius * (0.85 + twinkle * 0.35)
    const halo = radius * 4.5

    ctx.globalAlpha = 0.1 * star.depth * twinkle
    const glow = ctx.createRadialGradient(x, y, 0, x, y, halo)
    glow.addColorStop(0, star.color)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(x, y, halo, 0, Math.PI * 2)
    ctx.fill()

    ctx.globalAlpha = 0.55 + 0.45 * star.depth
    ctx.fillStyle = star.color
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()

    if (star.depth > 0.82) {
      ctx.globalAlpha = 0.12 + star.depth * 0.08
      ctx.strokeStyle = star.color
      ctx.lineWidth = 0.6
      ctx.beginPath()
      ctx.moveTo(x - radius * 3.2, y)
      ctx.lineTo(x + radius * 3.2, y)
      ctx.moveTo(x, y - radius * 3.2)
      ctx.lineTo(x, y + radius * 3.2)
      ctx.stroke()
    }
  }

  if (showConstellations) {
    const cursorX = pointerX * 0.5 * width + width / 2
    const cursorY = pointerY * 0.5 * height + height / 2
    ctx.lineWidth = 0.7
    for (let i = 0; i < stars.length; i += 1) {
      const dx = screenX[i] - cursorX
      const dy = screenY[i] - cursorY
      const distance = Math.hypot(dx, dy)
      if (distance > 150) continue
      for (let j = i + 1; j < stars.length; j += 1) {
        const other = Math.hypot(screenX[i] - screenX[j], screenY[i] - screenY[j])
        if (other > 110) continue
        ctx.globalAlpha = 0.16 * (1 - other / 110)
        ctx.strokeStyle = 'rgba(196, 181, 253, 1)'
        ctx.beginPath()
        ctx.moveTo(screenX[i], screenY[i])
        ctx.lineTo(screenX[j], screenY[j])
        ctx.stroke()
      }
    }
  }
  ctx.globalAlpha = 1
}

export function BackgroundFX(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const settings = useApp((state) => state.settings)
  const instances = useApp((state) => state.instances)

  const animations = settings?.animations ?? true
  const staticBackground = settings?.staticBackground ?? false
  const pauseWhilePlaying = settings?.pauseBackgroundWhilePlaying ?? true
  const intensity = settings?.backgroundIntensity ?? 0.7
  const backgroundImage = settings?.backgroundImage ?? null
  const gameRunning = instances.some((instance) => instance.status === 'running' || instance.status === 'preparing')
  const reduced = !animations || staticBackground

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) {
      // A machine without 2D canvas still gets the CSS auroras.
      console.warn('The starfield is unavailable: no 2D canvas context')
      return
    }

    let width = 0
    let height = 0
    let stars: Star[] = []
    let shooting: Shooting[] = []
    let raf = 0
    let last = performance.now()
    let time = 0
    let pointerTargetX = 0
    let pointerTargetY = 0
    let pointerX = 0
    let pointerY = 0
    let focused = document.hasFocus()
    let paused = document.hidden || !focused || (pauseWhilePlaying && gameRunning)
    let targetFps = 60
    let slowFrames = 0

    const dpr = (): number => {
      const cap = width < 900 ? 1.5 : 2
      return Math.max(1, Math.min(cap, window.devicePixelRatio || 1))
    }

    const build = (): void => {
      width = window.innerWidth
      height = window.innerHeight
      const ratio = dpr()
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      const saving = !animations || width < 760
      stars = Array.from({ length: starCount(width * height, saving) }, (_, index) => makeStar(width, height, index))
      shooting = []
    }

    const paint = (now: number): void => {
      const delta = Math.min(0.05, (now - last) / 1000)
      last = now
      time += delta
      pointerX += (pointerTargetX - pointerX) * Math.min(1, delta * 4)
      pointerY += (pointerTargetY - pointerY) * Math.min(1, delta * 4)

      if (!reduced) {
        for (const star of stars) {
          star.y += star.speed * delta * (0.5 + intensity * 0.7)
          if (star.y - star.radius * 5 > height) {
            star.y = -star.radius * 5
            star.x = Math.random() * width
          }
        }
        if (shooting.length === 0 && Math.random() < 0.0016) {
          shooting.push({
            x: width * (0.15 + Math.random() * 0.7),
            y: -20,
            vx: -width * 0.18,
            vy: height * (0.5 + Math.random() * 0.35),
            life: 0,
            max: 0.9 + Math.random() * 0.5,
            color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)]
          })
        }
        shooting = shooting.filter((shot) => {
          shot.life += delta
          shot.x += shot.vx * delta
          shot.y += shot.vy * delta
          return shot.life < shot.max
        })
      }

      drawStarField(ctx, width, height, stars, reduced ? 0 : time, reduced ? 0 : pointerX, reduced ? 0 : pointerY, !reduced)
      for (const shot of shooting) {
        const progress = shot.life / shot.max
        const trail = 90
        const gradient = ctx.createLinearGradient(shot.x, shot.y, shot.x - shot.vx * 0.14, shot.y - shot.vy * 0.14)
        gradient.addColorStop(0, shot.color)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.globalAlpha = Math.sin(Math.PI * progress) * 0.9
        ctx.strokeStyle = gradient
        ctx.lineWidth = 1.6
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(shot.x, shot.y)
        ctx.lineTo(shot.x - shot.vx * (trail / 1000), shot.y - shot.vy * (trail / 1000))
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      if (paused) {
        last = now
        return
      }
      const frame = now - last
      // Adaptive ceiling: 30 fps when the machine cannot hold 60 for a second.
      if (frame > 22) slowFrames += 1
      else slowFrames = Math.max(0, slowFrames - 1)
      if (slowFrames > 45 && targetFps === 60) targetFps = 30
      if (targetFps === 30 && frame < 34) return
      paint(now)
    }

    const restart = (): void => {
      cancelAnimationFrame(raf)
      last = performance.now()
      raf = requestAnimationFrame(loop)
    }

    build()
    if (reduced) paint(performance.now())
    else restart()

    const onResize = (): void => {
      const nextWidth = window.innerWidth
      const nextHeight = window.innerHeight
      const area = (nextWidth * nextHeight) / Math.max(1, width * height)
      // Only rebuild when the change is actually visible.
      if (Math.abs(area - 1) < 0.15 && Math.abs(nextWidth - width) < 120) return
      build()
      if (reduced) paint(performance.now())
    }

    const onPointer = (event: PointerEvent): void => {
      pointerTargetX = (event.clientX / window.innerWidth) * 2 - 1
      pointerTargetY = (event.clientY / window.innerHeight) * 2 - 1
      const root = document.documentElement.style
      root.setProperty('--cursor-x', `${event.clientX}px`)
      root.setProperty('--cursor-y', `${event.clientY}px`)
    }

    const onVisibility = (): void => {
      paused = document.hidden || !focused || (pauseWhilePlaying && gameRunning)
      last = performance.now()
    }
    const onFocus = (): void => {
      focused = true
      onVisibility()
    }
    const onBlur = (): void => {
      focused = false
      onVisibility()
    }

    window.addEventListener('resize', onResize)
    window.addEventListener('pointermove', onPointer, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('pointermove', onPointer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
    }
  }, [reduced, pauseWhilePlaying, gameRunning, animations, intensity])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{ opacity: 0.45 + intensity * 0.55 }}
    >
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 0%, rgb(var(--accent) / 0.16), transparent 55%), radial-gradient(ellipse at 50% 120%, rgb(var(--accent-2) / 0.1), transparent 60%), var(--surface-950)'
        }}
      />
      {backgroundImage && (
        <img
          src={mediaUrl(backgroundImage)}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-40"
          style={{ filter: 'blur(14px) saturate(1.1)', transform: 'scale(1.06)' }}
          draggable={false}
        />
      )}
      {!settings?.staticBackground &&
        AURORAS.map((aurora) => (
          <div
            key={`${aurora.color}-${aurora.top}-${aurora.left}`}
            className="aurora-blob"
            style={{
              top: aurora.top,
              left: aurora.left,
              width: aurora.size,
              height: aurora.size,
              background: `radial-gradient(circle, rgba(${aurora.color}, 0.5), transparent 62%)`,
              ['--aurora-duration' as string]: aurora.duration,
              ['--aurora-delay' as string]: aurora.delay
            }}
          />
        ))}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div
        className="absolute inset-0 hidden md:block"
        style={{
          background:
            'radial-gradient(360px circle at var(--cursor-x, 50%) var(--cursor-y, 40%), rgb(var(--accent) / 0.07), transparent 70%)'
        }}
      />
      <div className="bg-grain" />
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(ellipse at center, transparent 45%, rgba(5, 2, 12, 0.75) 100%)' }}
      />
    </div>
  )
}
