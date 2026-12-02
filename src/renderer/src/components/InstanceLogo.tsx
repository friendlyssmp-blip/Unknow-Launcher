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

  useEffect(() => setPixelated(false), [icon])

  return (
    <div
      className={cn(
        'instance-logo relative flex shrink-0 items-center justify-center overflow-hidden bg-ink-750',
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
          onLoad={(image) => setPixelated(image.naturalWidth > 0 && image.naturalWidth <= 128)}
        />
      ) : null}
    </div>
  )
}
