import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { cn } from '../lib/utils'

/**
 * Animated GIF/WebP support for instance icons and banners.
 *
 * CSS cannot pause a GIF, so "paused" and "reduced" render the first frame on
 * a canvas once per source. The launcher protocol answers with CORS headers so
 * that canvas stays untainted. System icons never pass through here: the app
 * icon remains a static PNG/ICO.
 */

/** Frozen frames are kept as small posters, so a grid of banners cannot pin
 * tens of megabytes of full-size PNG data in memory. */
const posterCache = new Map<string, string>()
const POSTER_LIMIT = 24
const POSTER_MAX_SIDE = 480

function rememberPoster(source: string, data: string): void {
  posterCache.delete(source)
  posterCache.set(source, data)
  while (posterCache.size > POSTER_LIMIT) {
    const oldest = posterCache.keys().next().value
    if (oldest === undefined) break
    posterCache.delete(oldest)
  }
}

function isAnimatedSource(source?: string): boolean {
  if (!source) return false
  return /\.(gif|webp)(\?|#|$)/i.test(source) || /^data:image\/(gif|webp)/i.test(source)
}

function freezeFrame(source: string): Promise<string> {
  const cached = posterCache.get(source)
  if (cached) return Promise.resolve(cached)
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      try {
        const naturalWidth = image.naturalWidth || 1
        const naturalHeight = image.naturalHeight || 1
        const scale = Math.min(1, POSTER_MAX_SIDE / Math.max(naturalWidth, naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(naturalHeight * scale))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.imageSmoothingQuality = 'high'
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const data = canvas.toDataURL('image/png')
        // Drop the scratch bitmap right away instead of waiting for GC.
        canvas.width = 0
        canvas.height = 0
        rememberPoster(source, data)
        resolve(data)
      } catch (error) {
        reject(error)
      }
    }
    image.onerror = () => reject(new Error('Could not read the image'))
    image.src = source
  })
}

export function AnimatedImage({
  src,
  alt,
  className,
  style,
  forceStatic = false,
  draggable = false,
  onLoad
}: {
  src?: string
  alt?: string
  className?: string
  style?: React.CSSProperties
  /** Used for places that must never animate, like the window icon preview. */
  forceStatic?: boolean
  draggable?: boolean
  /** The drawn image, so a caller can read its natural size (pixel art). */
  onLoad?: (image: HTMLImageElement) => void
}): React.JSX.Element | null {
  const mode = useApp((state) => state.settings?.animationMode ?? 'full')
  const focused = useApp((state) => state.focused)
  const [hovered, setHovered] = useState(false)
  const [poster, setPoster] = useState<string | undefined>()
  const [failed, setFailed] = useState(false)
  // A src that 404s draws nothing instead of the browser's broken glyph; the
  // gradient or the Boxes icon behind it is the fallback.
  const [broken, setBroken] = useState(false)
  const [inView, setInView] = useState(true)
  const imageRef = useRef<HTMLImageElement | null>(null)

  const animated = isAnimatedSource(src)
  // A banner scrolled out of view has no visible frames but still decodes them,
  // so long instance grids freeze until they come back instead of burning CPU.
  const staticNow =
    animated &&
    (forceStatic || mode === 'paused' || !focused || !inView || (mode === 'reduced' && !hovered))

  useEffect(() => setBroken(false), [src])

  useEffect(() => {
    const node = imageRef.current
    if (!animated || !node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting)
      },
      { rootMargin: '256px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [animated, src])

  useEffect(() => {
    if (!staticNow || !src) return
    let active = true
    freezeFrame(src)
      .then((data) => active && setPoster(data))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [staticNow, src])

  if (!src || broken) return null
  const showOriginal = !staticNow || failed || !poster
  return (
    <img
      ref={imageRef}
      src={showOriginal ? src : poster}
      alt={alt ?? ''}
      className={cn(className, staticNow && !poster && !failed && 'opacity-0')}
      style={style}
      draggable={draggable}
      loading="lazy"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onLoad={(event) => onLoad?.(event.currentTarget)}
      onError={() => setBroken(true)}
    />
  )
}
