import { UI_LOGO_SOURCES } from '../assets/brand/ui.generated'
import { cn } from '../lib/utils'

/**
 * The transparent logo everything inside the launcher shows. It picks the
 * pre-scaled PNG at or above the requested size, so a 16 px title bar does not
 * download a 256 px bitmap and nothing is ever stretched: the box keeps the
 * image's aspect ratio with `object-fit: contain`.
 */
const AVAILABLE = Object.keys(UI_LOGO_SOURCES)
  .map(Number)
  .sort((a, b) => a - b)

export function BrandLogo({
  size = 24,
  className,
  alt = ''
}: {
  size?: number
  className?: string
  alt?: string
}): React.JSX.Element {
  const source = AVAILABLE.find((entry) => entry >= size) ?? AVAILABLE[AVAILABLE.length - 1]
  return (
    <img
      src={UI_LOGO_SOURCES[source]}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      className={cn('shrink-0 object-contain', className)}
      style={{ objectFit: 'contain' }}
    />
  )
}
