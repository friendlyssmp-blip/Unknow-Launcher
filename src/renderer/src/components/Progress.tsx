import { ProgressBar } from './ui'
import { cn } from '../lib/utils'
import { formatEta, formatSpeed, progressCount, progressPercent } from '@shared/progress'

/**
 * One progress line for every long operation: downloads, installs, pings and
 * the task panel. A known total draws a real percentage; an unknown one draws
 * the moving sheen, never a made-up number.
 */
export function TaskProgress({
  label,
  current,
  total,
  count,
  percent,
  speed,
  etaSeconds,
  detail,
  className,
  compact = false,
  color = 'accent'
}: {
  label?: string
  current?: number
  total?: number
  /** Pre-formatted count when the numbers are bytes, not items. */
  count?: string
  percent?: number
  speed?: number
  etaSeconds?: number
  detail?: string
  className?: string
  compact?: boolean
  color?: 'accent' | 'green' | 'blue'
}): React.JSX.Element {
  const value = typeof percent === 'number' ? percent : progressPercent(current, total)
  const parts = [
    count ?? progressCount(current, total),
    value === undefined ? undefined : `${value}%`,
    formatSpeed(speed),
    formatEta(etaSeconds)
  ].filter((part): part is string => Boolean(part))
  return (
    <div
      className={cn('min-w-0', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-label={label ?? 'Progress'}
    >
      {(label || parts.length > 0) && (
        <div
          className={cn(
            'flex items-baseline justify-between gap-2',
            compact ? 'text-[9.5px]' : 'text-[10.5px]'
          )}
        >
          {label && <span className="truncate text-neutral-300">{label}</span>}
          {parts.length > 0 && (
            <span className="tabular shrink-0 text-neutral-500">{parts.join(' · ')}</span>
          )}
        </div>
      )}
      <ProgressBar
        className={compact ? 'mt-1 h-1' : 'mt-1.5'}
        value={value ?? 0}
        max={100}
        color={color}
        indeterminate={value === undefined}
      />
      {detail && !compact && <p className="mt-1 truncate text-[10px] text-neutral-600">{detail}</p>}
    </div>
  )
}
