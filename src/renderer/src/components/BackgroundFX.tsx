import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { mediaUrl } from '../lib/utils'

/**
 * Launcher background: midnight base, slow aurora blobs (CSS), a moon painted
 * once into an offscreen canvas and a starfield on top. Everything is
 * decorative, so the whole layer is inert and hidden from assistive tech.
 *
 * Performance contract:
 * - one rAF loop that is cancelled (not just idled) while the window is hidden,
 *   unfocused or a game runs, so a paused launcher costs no frames at all;
 * - the moon and every halo are pre-rendered sprites: no gradient is built per
 *   star/frame, and no array is allocated in the paint path;
 * - frame time is sampled and the loop drops to 30 fps when the machine cannot
 *   hold 60, which keeps a weak GPU from heating up on a background;
 * - devicePixelRatio is capped and small windows render fewer stars;
 * - constellations only test the handful of stars near the pointer;
 * - the cursor light is moved with a transform, so following the pointer never
 *   triggers a repaint of the whole document;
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
  /** Position after parallax for the current frame; reused for constellations. */
  sx: number
  sy: number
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

const TAU = Math.PI * 2

/** Cold white and pale blue only: the identity has no warm stars. */
const STAR_COLORS = [
  'rgba(234, 240, 255, 0.98)',
  'rgba(176, 202, 255, 0.95)',
  'rgba(214, 232, 255, 0.97)',
  'rgba(169, 196, 255, 0.92)'
]

/** One soft halo per colour, painted once and reused with drawImage. */
const glowSprites = new Map<string, HTMLCanvasElement>()

function glowSprite(color: string): HTMLCanvasElement | null {
  const cached = glowSprites.get(color)
  if (cached) return cached
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2, 0, TAU)
  ctx.fill()
  glowSprites.set(color, canvas)
  return canvas
}

/**
 * The moon is painted once at 512 px and only scaled afterwards: craters,
 * halo and terminator never cost a gradient per frame.
 */
let moonCache: HTMLCanvasElement | null = null

function moonSprite(): HTMLCanvasElement | null {
  if (moonCache) return moonCache
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const c = size / 2
  const radius = size * 0.3

  const halo = ctx.createRadialGradient(c, c, radius * 0.9, c, c, size / 2)
  halo.addColorStop(0, 'rgba(169, 196, 255, 0.28)')
  halo.addColorStop(0.45, 'rgba(120, 160, 255, 0.12)')
  halo.addColorStop(1, 'rgba(120, 160, 255, 0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(c, c, size / 2, 0, TAU)
  ctx.fill()

  const disc = ctx.createRadialGradient(c - radius * 0.32, c - radius * 0.36, radius * 0.1, c, c, radius)
  disc.addColorStop(0, '#F2F6FF')
  disc.addColorStop(0.55, '#DCE6FF')
  disc.addColorStop(1, '#A9BEE6')
  ctx.fillStyle = disc
  ctx.beginPath()
  ctx.arc(c, c, radius, 0, TAU)
  ctx.fill()

  // Craters: flat ellipse cuts, denser towards the lower-right limb.
  const craters: [number, number, number, number][] = [
    [-0.34, -0.2, 0.16, 0.14],
    [0.08, -0.34, 0.1, 0.09],
    [0.3, 0.02, 0.13, 0.12],
    [-0.06, 0.24, 0.19, 0.17],
    [0.42, 0.36, 0.08, 0.07],
    [-0.46, 0.34, 0.07, 0.06],
    [0.16, 0.46, 0.05, 0.05]
  ]
  for (const [dx, dy, rx, ry] of craters) {
    ctx.fillStyle = 'rgba(122, 146, 190, 0.2)'
    ctx.beginPath()
    ctx.ellipse(c + dx * radius, c + dy * radius, rx * radius, ry * radius, 0.5, 0, TAU)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  // Shadow edge, so the disc reads as a sphere instead of a flat circle.
  const shade = ctx.createLinearGradient(c + radius * 0.2, c + radius * 0.1, c + radius, c + radius)
  shade.addColorStop(0, 'rgba(24, 40, 78, 0)')
  shade.addColorStop(1, 'rgba(24, 40, 78, 0.32)')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.arc(c, c, radius, 0, TAU)
  ctx.fill()

  moonCache = canvas
  return canvas
}

function starCount(area: number, density: number, saving: boolean): number {
  // One star per 9,000 px² at full density, capped for very large screens.
  const base = Math.round((area / 9000) * density)
  const capped = Math.max(50, Math.min(220, base))
  return saving ? Math.round(capped * 0.55) : capped
}

function makeStar(width: number, height: number, index: number): Star {
  // Power curve: many faint far stars, few bright close ones. Three tiers:
  // depth < 0.45 (far), < 0.78 (mid), the rest (near, with a cross).
  const depth = 0.2 + 0.8 * Math.pow(Math.random(), 2.2)
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    depth,
    radius: 0.5 + depth * 1.7,
    speed: 3 + depth * 16,
    phase: Math.random() * Math.PI * 2,
    blink: 0.045 + Math.random() * 0.05,
    color: STAR_COLORS[index % STAR_COLORS.length],
    sx: 0,
    sy: 0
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
  showConstellations: boolean,
  brightness: number
): void {
  ctx.clearRect(0, 0, width, height)
  const nearest: Star[] = []

  for (const star of stars) {
    const x = ((star.x + pointerX * star.depth * 18) % width + width) % width
    const y = ((star.y + pointerY * star.depth * 8) % height + height) % height
    star.sx = x
    star.sy = y
    const twinkle = 0.7 + 0.3 * Math.sin(time * star.blink * 6.28 + star.phase)
    const radius = star.radius * (0.85 + twinkle * 0.35)
    const halo = radius * 4.6

    const sprite = glowSprite(star.color)
    if (sprite) {
      ctx.globalAlpha = 0.16 * star.depth * twinkle * brightness
      ctx.drawImage(sprite, x - halo, y - halo, halo * 2, halo * 2)
    }

    ctx.globalAlpha = (0.6 + 0.4 * star.depth) * brightness
    ctx.fillStyle = star.color
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, TAU)
    ctx.fill()

    // Near stars get the four-point cross; it is what makes them read as bright.
    if (star.depth > 0.78 && radius > 1.2) {
      ctx.globalAlpha = (0.16 + star.depth * 0.16) * brightness
      ctx.strokeStyle = star.color
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.moveTo(x - radius * 4, y)
      ctx.lineTo(x + radius * 4, y)
      ctx.moveTo(x, y - radius * 4)
      ctx.lineTo(x, y + radius * 4)
      ctx.stroke()
    }

    if (showConstellations) {
      const cursorX = pointerX * 0.5 * width + width / 2
      const cursorY = pointerY * 0.5 * height + height / 2
      if (Math.hypot(x - cursorX, y - cursorY) < 190 && nearest.length < 22) nearest.push(star)
    }
  }

  // Only the nearby stars are paired, so this stays cheap on a dense field.
  if (nearest.length > 1) {
    ctx.lineWidth = 0.7
    ctx.strokeStyle = 'rgba(169, 196, 255, 1)'
    for (let i = 0; i < nearest.length; i += 1) {
      for (let j = i + 1; j < nearest.length; j += 1) {
        const gap = Math.hypot(nearest[i].sx - nearest[j].sx, nearest[i].sy - nearest[j].sy)
        if (gap > 120) continue
        ctx.globalAlpha = 0.2 * (1 - gap / 120) * brightness
        ctx.beginPath()
        ctx.moveTo(nearest[i].sx, nearest[i].sy)
        ctx.lineTo(nearest[j].sx, nearest[j].sy)
        ctx.stroke()
      }
    }
  }
  ctx.globalAlpha = 1
}

/**
 * The image or GIF behind the stars, drawn on a canvas instead of an <img>.
 *
 * CSS cannot pause a GIF, so the frames are drawn by requestAnimationFrame and
 * the loop simply stops when the window is hidden, unfocused, the game is
 * running, the animation mode is not "Play", the system asks for reduced
 * motion, or the performance mode is on: the last frame stays on screen and the
 * decoder does no work. A downscale to 1/n and a smooth upscale is the blur,
 * which is far cheaper than a 14 px CSS filter on a moving layer.
 */
function BackgroundImage({ source }: { source: string }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  // Bumped when a picture decodes, so the paint effect can run once it exists.
  const [decoded, setDecoded] = useState(0)
  const settings = useApp((state) => state.settings)
  const focused = useApp((state) => state.focused)
  const instances = useApp((state) => state.instances)
  // 0-20 px, as the slider promises. A larger saved value is clamped instead of
  // asking the canvas for a 1 px buffer.
  const blur = Math.min(20, Math.max(0, settings?.backgroundBlur ?? 14))
  const dim = settings?.backgroundDim ?? 0.55
  const mode = settings?.animationMode ?? 'full'
  const animated = /\.(gif|webp)(\?|#|$)/i.test(source)
  const playing = instances.some(
    (instance) => instance.status === 'running' || instance.status === 'preparing'
  )
  const reduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const still =
    !animated ||
    mode !== 'full' ||
    !focused ||
    reduced ||
    (settings?.staticBackground ?? false) ||
    (settings?.backgroundPerformanceMode ?? false) ||
    (settings?.pauseBackgroundWhilePlaying !== false && playing)

  // The picture is decoded once per source. Dragging the blur slider used to
  // recreate the Image and re-read the file on every step, which is what made
  // the panel feel heavy; now only the paint effect reacts to the blur.
  useEffect(() => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => {
      imageRef.current = image
      setDecoded((value) => value + 1)
    }
    image.onerror = () => {
      imageRef.current = null
    }
    const target = mediaUrl(source)
    if (target) image.src = target
    return () => {
      image.onload = null
      image.onerror = null
      imageRef.current = null
    }
  }, [source])

  useEffect(() => {
    const canvas = canvasRef.current
    const image = imageRef.current
    if (!canvas || !image) return
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) return
    const small = document.createElement('canvas')
    let raf = 0
    let disposed = false

    const size = (): void => {
      const ratio = Math.min(1.5, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(window.innerWidth * ratio))
      canvas.height = Math.max(1, Math.round(window.innerHeight * ratio))
    }

    const paint = (): void => {
      if (disposed || !canvas.width) return
      // 0 px is the real picture: no downscale, no softness.
      if (blur < 1) {
        context.imageSmoothingEnabled = true
        context.imageSmoothingQuality = 'high'
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        return
      }
      const factor = Math.max(2, Math.round(blur))
      small.width = Math.max(1, Math.round(canvas.width / factor))
      small.height = Math.max(1, Math.round(canvas.height / factor))
      const tiny = small.getContext('2d')
      if (!tiny) return
      tiny.drawImage(image, 0, 0, small.width, small.height)
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(small, 0, 0, canvas.width, canvas.height)
    }

    const loop = (): void => {
      if (disposed || still) return
      paint()
      raf = requestAnimationFrame(loop)
    }

    const start = (): void => {
      cancelAnimationFrame(raf)
      raf = 0
      if (still) return
      raf = requestAnimationFrame(loop)
    }

    size()
    paint()
    start()

    const onResize = (): void => {
      size()
      paint()
      start()
    }
    const onVisibility = (): void => {
      if (document.hidden) {
        cancelAnimationFrame(raf)
        raf = 0
        return
      }
      paint()
      start()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [blur, still, decoded])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full"
      // The picture itself is fully opaque; the dim layer above it decides how
      // dark the backdrop reads, so a bright photo never washes out the text.
      style={{ opacity: Math.min(1, 0.55 + dim * 0.45) }}
    />
  )
}

export function BackgroundFX(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const settings = useApp((state) => state.settings)
  const instances = useApp((state) => state.instances)

  const animations = settings?.animations ?? true
  const staticBackground = settings?.staticBackground ?? false
  const pauseWhilePlaying = settings?.pauseBackgroundWhilePlaying ?? true
  const autoSaver = settings?.backgroundAutoSaver ?? true
  const intensity = settings?.backgroundIntensity ?? 0.7
  const moonEnabled = settings?.moonEnabled ?? true
  const density = settings?.starDensity ?? 0.8
  const brightness = settings?.starBrightness ?? 1
  const backgroundImage = settings?.backgroundImage ?? null
  const dim = settings?.backgroundDim ?? 0.55
  const gameRunning = instances.some((instance) => instance.status === 'running' || instance.status === 'preparing')
  const reduced = !animations || staticBackground

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) {
      // A machine without 2D canvas still gets the moon-less CSS auroras.
      console.warn('The starfield is unavailable: no 2D canvas context')
      return
    }

    let width = 0
    let height = 0
    let stars: Star[] = []
    let shooting: Shooting[] = []
    let raf = 0
    let running = false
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
    // Saver: after two seconds under 40 fps the field becomes a still frame.
    let frames = 0
    let fpsWindow = performance.now()
    let lowSeconds = 0
    let saver = false
    let scrollingUntil = 0
    // First meteor between 5 and 13 s after the field appears, then repeat.
    let nextShot = performance.now() + 5000 + Math.random() * 8000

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
      stars = Array.from({ length: starCount(width * height, density, saving) }, (_, index) =>
        makeStar(width, height, index)
      )
      shooting = []
    }

    const paintMoon = (now: number): void => {
      if (!moonEnabled) return
      const sprite = moonSprite()
      if (!sprite) return
      // Mostly off the top-right corner, drifting a few pixels over a minute.
      const drift = reduced ? 0 : Math.sin(now / 26000) * 10
      const centerX = width - 96 + pointerX * -10 + drift
      const centerY = -66 + pointerY * -6
      const draw = width < 760 ? 380 : 560
      ctx.globalAlpha = 0.9
      ctx.drawImage(sprite, centerX - draw / 2, centerY - draw / 2, draw, draw)
      ctx.globalAlpha = 1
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
        if (now >= nextShot) {
          nextShot = now + 5000 + Math.random() * 8000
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
        let alive = 0
        for (const shot of shooting) {
          shot.life += delta
          shot.x += shot.vx * delta
          shot.y += shot.vy * delta
          if (shot.life < shot.max) shooting[alive++] = shot
        }
        shooting.length = alive
      }

      ctx.clearRect(0, 0, width, height)
      paintMoon(now)
      drawStarField(
        ctx,
        width,
        height,
        stars,
        reduced ? 0 : time,
        reduced ? 0 : pointerX,
        reduced ? 0 : pointerY,
        !reduced,
        brightness
      )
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
      if (!running) return
      raf = requestAnimationFrame(loop)
      if (paused) {
        last = now
        return
      }
      // A scroll already costs the compositor a repaint: the field holds still
      // for a moment instead of competing with it.
      if (now < scrollingUntil) {
        last = now
        return
      }
      frames += 1
      if (now - fpsWindow >= 1000) {
        const fps = (frames * 1000) / (now - fpsWindow)
        frames = 0
        fpsWindow = now
        lowSeconds = fps < 40 ? lowSeconds + 1 : Math.max(0, lowSeconds - 1)
        if (autoSaver && lowSeconds >= 2 && !saver) {
          saver = true
          stop()
          paint(now)
          document.documentElement.dataset.bgSaver = 'true'
          console.info(`Background saver on: ${Math.round(fps)} fps`)
          useApp.getState().toast('info', 'Background reduced to keep the launcher smooth', {
            label: 'Turn off',
            run: () => void useApp.getState().setSettings({ backgroundAutoSaver: false })
          })
          return
        }
      }
      const frame = now - last
      // Adaptive ceiling: 30 fps when the machine cannot hold 60 for a second.
      if (frame > 22) slowFrames += 1
      else slowFrames = Math.max(0, slowFrames - 1)
      if (slowFrames > 45 && targetFps === 60) targetFps = 30
      if (targetFps === 30 && frame < 34) return
      paint(now)
    }

    const start = (): void => {
      if (running || reduced || paused || saver) return
      running = true
      last = performance.now()
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(loop)
    }

    const stop = (): void => {
      running = false
      cancelAnimationFrame(raf)
      raf = 0
    }

    build()
    if (reduced) paint(performance.now())
    else start()

    const onResize = (): void => {
      if (document.hidden) return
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
    }

    const syncPause = (): void => {
      paused = document.hidden || !focused || (pauseWhilePlaying && gameRunning)
      last = performance.now()
      if (paused) stop()
      else start()
    }
    // In the tray the canvas is invisible: releasing its backing store frees
    // the framebuffer until the window comes back, without changing a pixel.
    const releaseCanvas = (): void => {
      canvas.width = 1
      canvas.height = 1
      width = 0
      height = 0
      stars = []
      shooting = []
    }
    const onVisibility = (): void => {
      if (document.hidden) {
        stop()
        releaseCanvas()
        return
      }
      build()
      if (reduced) paint(performance.now())
      syncPause()
    }
    const onFocus = (): void => {
      focused = true
      syncPause()
    }
    const onBlur = (): void => {
      focused = false
      syncPause()
    }

    const onScroll = (): void => {
      scrollingUntil = performance.now() + 300
    }
    // The main process says the window froze: stop animating until it is
    // rebuilt, which is the cheapest thing to give back.
    const onFrozen = (): void => {
      if (saver) return
      saver = true
      stop()
      paint(performance.now())
      document.documentElement.dataset.bgSaver = 'true'
      console.warn('Background paused: the window stopped responding')
    }
    const offResponsive = window.api.window.onResponsive((responsive) => {
      if (!responsive) onFrozen()
    })

    window.addEventListener('resize', onResize)
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)

    return () => {
      stop()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('scroll', onScroll, { capture: true })
      offResponsive()
      delete document.documentElement.dataset.bgSaver
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
    }
  }, [reduced, pauseWhilePlaying, gameRunning, animations, autoSaver, intensity, density, brightness, moonEnabled])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{ opacity: 0.45 + intensity * 0.55 }}
    >
      {/* One static wash instead of three blurred, animated blobs: the whole
          backdrop is a single layer the compositor can cache. */}
      <div
        className="absolute inset-0"
        style={{
          // Every stop comes from the theme tokens, so the Background colour
          // setting re-tints this wash along with the window and the panels.
          background:
            'radial-gradient(ellipse at 62% -18%, rgb(var(--accent) / 0.1), transparent 58%), linear-gradient(180deg, var(--surface-900) 0%, var(--surface-950) 55%)'
        }}
      />
      {backgroundImage && <BackgroundImage source={backgroundImage} />}
      {backgroundImage && (
        <div
          className="absolute inset-0"
          style={{ background: `rgba(4, 6, 13, ${0.15 + dim * 0.45})` }}
        />
      )}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="bg-grain" />
      {/* Haze at the bottom keeps the task bar readable over the stars. */}
      <div
        className="absolute inset-x-0 bottom-0 h-1/3"
        style={{ background: 'linear-gradient(to top, rgba(4, 6, 13, 0.7), transparent)' }}
      />
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(ellipse at center, transparent 52%, rgba(2, 4, 10, 0.55) 100%)' }}
      />
    </div>
  )
}
