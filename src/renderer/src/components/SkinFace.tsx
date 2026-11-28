import { cn } from '../lib/utils'

/**
 * Head avatar from a 64x64 skin sheet: the face lives at 8,8 and the hat
 * overlay at 40,8. Both are scaled with nearest-neighbour so the pixels stay
 * crisp instead of blurring like a rounded profile picture.
 */
export function SkinFace({
  texture,
  size = 28,
  className,
  label
}: {
  texture?: string
  size?: number
  className?: string
  label?: string
}): React.JSX.Element {
  if (!texture) {
    return (
      <span
        className={cn(
          'flex items-center justify-center rounded bg-ink-700 text-[10px] font-bold text-neutral-300',
          className
        )}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        {label?.slice(0, 2).toUpperCase() ?? '?'}
      </span>
    )
  }

  const scale = size / 8
  const layer = (x: number, y: number): React.CSSProperties => ({
    position: 'absolute',
    inset: 0,
    backgroundImage: `url("${texture}")`,
    backgroundSize: `${64 * scale}px auto`,
    backgroundPosition: `-${x * scale}px -${y * scale}px`,
    backgroundRepeat: 'no-repeat',
    imageRendering: 'pixelated'
  })

  return (
    <span
      className={cn('relative block overflow-hidden rounded', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ? `${label} skin head` : 'Skin head'}
    >
      <span style={layer(8, 8)} />
      <span style={layer(40, 8)} />
    </span>
  )
}
