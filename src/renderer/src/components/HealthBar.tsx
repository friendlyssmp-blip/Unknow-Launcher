import { useState } from 'react'
import { ChevronDown, HelpCircle } from 'lucide-react'
import { cn } from '../lib/utils'
import type { ModHealthCategory, ModScanSummary } from '@shared/types'

/**
 * One bar for the whole health score. Every segment is a real bucket from the
 * scan summary, so the coloured width always adds up to the mod count and no
 * part of the bar is left blank.
 */

interface Bucket {
  key: ModHealthCategory
  label: string
  className: string
  dot: string
}

/** Colour semantics: green fine, amber review, red problem, grey unknown. */
const BUCKETS: Bucket[] = [
  { key: 'incompatible', label: 'Incompatible', className: 'bg-red-500', dot: 'bg-red-500' },
  { key: 'missing_deps', label: 'Missing deps', className: 'bg-red-400', dot: 'bg-red-400' },
  { key: 'broken', label: 'Broken', className: 'bg-red-600', dot: 'bg-red-600' },
  { key: 'duplicate', label: 'Duplicates', className: 'bg-rose-400', dot: 'bg-rose-400' },
  { key: 'outdated', label: 'Updates', className: 'bg-amber-400', dot: 'bg-amber-400' },
  { key: 'unverified', label: 'Unverified', className: 'bg-neutral-500', dot: 'bg-neutral-500' },
  { key: 'local', label: 'Local', className: 'bg-emerald-500/70', dot: 'bg-emerald-500/70' },
  { key: 'pinned', label: 'Pinned', className: 'bg-emerald-400/70', dot: 'bg-emerald-400/70' },
  { key: 'healthy', label: 'Healthy', className: 'bg-emerald-500', dot: 'bg-emerald-500' }
]

export function HealthBar({
  summary,
  className,
  showLegend = true,
  compact = false
}: {
  summary?: ModScanSummary | null
  className?: string
  showLegend?: boolean
  compact?: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)

  if (!summary || summary.total === 0) {
    return (
      <div className={cn('flex items-center gap-2', className)}>
        <span className="text-[10px] text-neutral-500">Health —</span>
        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/5" />
        <span className="text-[9.5px] text-neutral-600">No mods to check.</span>
      </div>
    )
  }

  const total = summary.total
  const percent = summary.health
  const issues = summary.issues ?? []
  // Only buckets with mods get a segment, so the bar is never padded with a
  // colour that does not describe a real file.
  const segments = BUCKETS.filter((bucket) => (summary.categories?.[bucket.key] ?? 0) > 0)

  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex items-center gap-2">
        <span
          className="text-[10px] font-medium text-neutral-400"
          title={
            percent === undefined
              ? undefined
              : `${percent}% of ${total} mod${total === 1 ? '' : 's'} have no problems. Locked (pinned) and local mods count as fine.`
          }
        >
          Health {percent === undefined ? '—' : `${percent}%`}
        </span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-1 rounded text-[9.5px] text-neutral-500 transition-colors hover:text-neutral-200"
          title="What is lowering the score?"
          aria-expanded={open}
        >
          <HelpCircle size={10} /> Why?
          <ChevronDown size={9} className={cn('transition-transform', open && 'rotate-180')} />
        </button>
        <div
          className={cn(
            'flex h-1.5 overflow-hidden rounded-full bg-white/5',
            compact ? 'w-24' : 'min-w-24 flex-1'
          )}
          role="img"
          aria-label={`Health ${percent ?? 'unknown'}: ${segments
            .map((bucket) => `${summary.categories[bucket.key]} ${bucket.label}`)
            .join(', ')}`}
        >
          {segments.map((bucket) => (
            <span
              key={bucket.key}
              className={cn('health-segment h-full transition-[width] duration-500', bucket.className)}
              style={{ width: `${(summary.categories[bucket.key] / Math.max(1, total)) * 100}%` }}
              title={`${summary.categories[bucket.key]} ${bucket.label}`}
            />
          ))}
        </div>
      </div>

      {showLegend && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {segments.map((bucket) => (
            <span key={bucket.key} className="flex items-center gap-1 text-[9px] text-neutral-500">
              <span className={cn('h-1.5 w-1.5 rounded-full', bucket.dot)} />
              {summary.categories[bucket.key]} {bucket.label}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div className="mt-1.5 rounded-lg border border-white/5 bg-ink-900/80 p-2">
          {issues.length === 0 ? (
            <p className="text-[10px] text-emerald-300/80">
              Nothing is lowering the score: every mod is healthy, local or pinned.
            </p>
          ) : (
            <>
              <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wider text-neutral-500">
                Lowering the score ({issues.length} of {total})
              </p>
              <ul className="max-h-40 space-y-0.5 overflow-y-auto pr-1">
                {issues.slice(0, 40).map((issue) => (
                  <li key={`${issue.fileName}-${issue.category}`} className="flex items-start gap-1.5 text-[10px]">
                    <span
                      className={cn(
                        'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                        BUCKETS.find((bucket) => bucket.key === issue.category)?.dot ?? 'bg-neutral-500'
                      )}
                    />
                    <span className="min-w-0">
                      <span className="font-medium text-neutral-300">{issue.name}</span>
                      <span className="text-neutral-500"> — {issue.reason}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  )
}
