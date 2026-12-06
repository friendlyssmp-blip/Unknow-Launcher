import { useEffect, useState } from 'react'
import { Boxes } from 'lucide-react'
import { AnimatedImage } from './AnimatedImage'
import { cn, instanceIcon } from '../lib/utils'
import type { Instance } from '@shared/types'

type InstanceLogoSize = 'xs' | 'sm' | 'md' | 'lg'

/** The size tokens live in index.css; this only picks one of them. */
const SIZE_CLASS: Record<InstanceLogoSize, string> = {
  xs: 'instance-logo-xs',
  sm: 'instance-logo-sm',
  md: '',
  lg: 'instance-logo-lg'
}

/**
 * The logo of an instance, at a size that reads at a glance.
 *
 * The image is drawn with `object-fit: contain`, so a square icon is never
 * stretched and a wide one is never cropped. An icon that is no bigger than a
 * Minecraft icon is drawn with `pixelated`: upscaling 64 px pixel art with the
 * smooth filter is exactly what made it look like a blurry smear.
 *
 * The default Boxes icon sits in the same box, so a card without a logo keeps
 * the name, the loader and the Play button aligned with the others.
 */
export function InstanceLogo({
  instance,
  size = 'md',
  className
}: {
  instance: Instance
  size?: InstanceLogoSize
  className?: string
}): React.JSX.Element {
  const icon = instanceIcon(instance)
  const [pixelated, setPixelated] = useState(false)
  /** The logo has see-through pixels, so the box colour would show through. */
  const [transparent, setTransparent] = useState(false)

  useEffect(() => {
    setPixelated(false)
    setTransparent(false)
  }, [icon])

  return (
    <div
      className={cn(
        'instance-logo relative flex shrink-0 items-center justify-center overflow-hidden',
        transparent ? 'bg-transparent' : 'bg-ink-750',
        SIZE_CLASS[size],
        className
      )}
    >
      <Boxes className="h-[42%] w-[42%] text-neutral-500" aria-hidden />
      {icon ? (
        <AnimatedImage
          src={icon}
          className="absolute inset-0 h-full w-full object-contain"
          style={pixelated ? { imageRendering: 'pixelated' } : undefined}
          onLoad={(image) => {
            setPixelated(image.naturalWidth > 0 && image.naturalWidth <= 128)
            // A transparent logo is a cut-out: painting the box behind it would
            // show a square around the art, so the box turns transparent too.
            try {
              const canvas = document.createElement('canvas')
              canvas.width = Math.min(64, image.naturalWidth || 64)
              canvas.height = Math.min(64, image.naturalHeight || 64)
              const context = canvas.getContext('2d')
              if (!context) return
              context.drawImage(image, 0, 0, canvas.width, canvas.height)
              const data = context.getImageData(0, 0, canvas.width, canvas.height).data
              for (let index = 3; index < data.length; index += 4) {
                if (data[index] < 250) {
                  setTransparent(true)
                  return
                }
              }
            } catch {
              // A tainted canvas (a remote URL) keeps the solid box colour.
            }
          }}
        />
      ) : null}
    </div>
  )
}
