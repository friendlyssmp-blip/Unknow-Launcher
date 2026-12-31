import { useEffect, useRef, useState } from 'react'
import { cn } from '../lib/utils'

/**
 * Every project logo and screenshot goes through here.
 *
 * While the image loads the slot shows a skeleton. If it fails the main image
 * service already retried twice with a wait and kept the icon in its disk
 * cache; the slot then becomes a flat #242832 box with a large initial
 * (28 px in a 64 px card, never a tiny percent-sized letter).
 */

/** Flat placeholder surface: no gradients, one neutral box for every project. */
const TONES = ['bg-[#242832]']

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
  letterSize = 28,
  rounded
}: {
  src?: string
  /** Name used for the fallback colour and letter. */
  seed: string
  alt?: string
  className?: string
  imageClassName?: string
  /** Show the project initial inside the flat fallback. */
  letter?: boolean
  /** Pixel size of the fallback initial; 28 px is made for a 64 px box. */
  letterSize?: number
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
        className={cn('flex items-center justify-center overflow-hidden bg-[#242832]', rounded, className)}
      >
        {letter ? (
          <span
            className="flex h-full w-full items-center justify-center font-display font-semibold leading-none text-[#F4F5F7]"
            style={{ fontSize: `${letterSize}px` }}
          >
            {projectInitial(seed)}
          </span>
        ) : null}
      </div>
    )
  }

  return (
    <div className={cn('relative overflow-hidden', rounded, className)}>
      {state === 'loading' && <div className="absolute inset-0 animate-pulse bg-[#1C1F26]" />}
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
          'h-full w-full object-contain transition-opacity duration-150 ease-out',
          state === 'ready' ? 'opacity-100' : 'opacity-0',
          imageClassName
        )}
      />
    </div>
  )
}
