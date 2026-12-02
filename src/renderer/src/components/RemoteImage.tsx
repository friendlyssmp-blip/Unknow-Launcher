import { useEffect, useRef, useState } from 'react'
import { cn } from '../lib/utils'

/**
 * Every project logo and screenshot goes through here.
 *
 * The rule the interface follows: an image is never a broken glyph and never a
 * checkerboard. While it loads there is a skeleton, and if it cannot load the
 * slot becomes a solid gradient in the project's own colour with its initial.
 * Provider images already arrive through `unknow://img`, which retries them,
 * so a failure here means the cache gave up, not that the CDN blinked.
 */

/** Midnight blues and teals only: the identity has no purple or orange. */
const TONES = [
  'from-sky-500/35 to-blue-950/60',
  'from-blue-500/30 to-slate-900/60',
  'from-cyan-500/25 to-blue-950/60',
  'from-indigo-500/30 to-slate-900/60',
  'from-teal-500/25 to-blue-950/60',
  'from-blue-700/35 to-ink-950/70'
]

export function projectTone(seed: string): string {
  let hash = 0
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) | 0
  }
  return TONES[Math.abs(hash) % TONES.length]
}

export function projectInitial(seed: string): string {
  const letter = seed.trim().charAt(0).toUpperCase()
  return letter || '?'
}

export function RemoteImage({
  src,
  seed,
  alt = '',
  className,
  imageClassName,
  letter,
  rounded
}: {
  src?: string
  /** Name used for the fallback colour and letter. */
  seed: string
  alt?: string
  className?: string
  imageClassName?: string
  /** Show the project initial inside the gradient fallback. */
  letter?: boolean
  /** Corner radius applied to both the image and the fallback. */
  rounded?: string
}): React.JSX.Element {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(src ? 'loading' : 'error')
  const imageRef = useRef<HTMLImageElement | null>(null)

  useEffect(() => {
    setState(src ? 'loading' : 'error')
  }, [src])

  // A cached image can finish before React attached `onLoad` (the custom
  // protocol answers from disk): without this check it would stay at opacity
  // 0 forever and look like a logo that never loads.
  useEffect(() => {
    const image = imageRef.current
    if (!image || state !== 'loading' || !image.complete) return
    setState(image.naturalWidth > 0 ? 'ready' : 'error')
  }, [src, state])

  if (!src || state === 'error') {
    return (
      <div
        aria-hidden
        className={cn(
          'flex items-center justify-center overflow-hidden bg-gradient-to-br',
          projectTone(seed),
          rounded,
          className
        )}
      >
        {letter ? (
          <span className="font-display text-[45%] font-semibold leading-none text-white/80">
            {projectInitial(seed)}
          </span>
        ) : null}
      </div>
    )
  }

  return (
    <div className={cn('relative overflow-hidden', rounded, className)}>
      {state === 'loading' && <div className="absolute inset-0 animate-pulse bg-white/[0.07]" />}
      <img
        ref={imageRef}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={() => setState('ready')}
        onError={() => setState('error')}
        className={cn(
          'h-full w-full object-cover transition-opacity duration-200 ease-out',
          state === 'ready' ? 'opacity-100' : 'opacity-0',
          imageClassName
        )}
      />
    </div>
  )
}
