import { useTilt } from '../lib/useTilt'
import { cn } from '../lib/utils'

/**
 * Card wrapper with the soft 3D tilt, the cursor reflection and the raised
 * icon. Clickable cards keep keyboard access: the wrapper becomes a button
 * role and responds to Enter and Space.
 */
export function TiltCard({
  className,
  children,
  onClick,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  const tilt = useTilt(7)
  const clickable = Boolean(onClick)

  return (
    <div
      {...rest}
      ref={tilt.ref}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={
        clickable
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.currentTarget.click()
              }
            }
          : undefined
      }
      className={cn('tilt-card content-card', className)}
    >
      <span className="tilt-shine" aria-hidden="true" />
      {children}
    </div>
  )
}
