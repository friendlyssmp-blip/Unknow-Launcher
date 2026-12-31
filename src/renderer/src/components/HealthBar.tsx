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
  { key: 'incompatible', label: 'Incompatible', className: 'bg-[#F87171]', dot: 'bg-[#F87171]' },
  { key: 'missing_deps', label: 'Missing deps', className: 'bg-[#F87171]/75', dot: 'bg-[#F87171]/75' },
  { key: 'broken', label: 'Broken', className: 'bg-[#F87171]/50', dot: 'bg-[#F87171]/50' },
  { key: 'duplicate', label: 'Duplicates', className: 'bg-[#E45F5F]', dot: 'bg-[#E45F5F]' },
  { key: 'disabled', label: 'Disabled copies', className: 'bg-[#323845]', dot: 'bg-[#323845]' },
  { key: 'outdated', label: 'Updates', className: 'bg-accent', dot: 'bg-accent' },
  { key: 'unverified', label: 'Unverified', className: 'bg-[#6B707C]', dot: 'bg-[#6B707C]' },
  { key: 'local', label: 'Local', className: 'bg-[#4ADE80]/70', dot: 'bg-[#4ADE80]/70' },
  { key: 'healthy', label: 'Healthy', className: 'bg-[#4ADE80]', dot: 'bg-[#4ADE80]' }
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
        <span className="text-[10px] text-[#8B909C]">Health —</span>
        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#1C1F26]" />
        <span className="text-[9.5px] text-[#6B707C]">No mods to check.</span>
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
          className="text-[10px] font-medium text-[#A7ACB8]"
          title={
            percent === undefined
              ? undefined
                            : `${percent}% of ${total} mod${total === 1 ? '' : 's'} have no problems. Local mods count as fine.`}
        >
          Health {percent === undefined ? '—' : `${percent}%`}
        </span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-1 rounded text-[9.5px] text-[#8B909C] transition-colors hover:text-[#F4F5F7]"
          title="What is lowering the score?"
          aria-expanded={open}
        >
          <HelpCircle size={10} /> Why?
          <ChevronDown size={9} className={cn('transition-transform', open && 'rotate-180')} />
        </button>
        <div
          className={cn(
            'flex h-1.5 overflow-hidden rounded-full bg-[#1C1F26]',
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
              className={cn('health-segment h-full', bucket.className)}
              style={{ width: `${(summary.categories[bucket.key] / Math.max(1, total)) * 100}%` }}
              title={`${summary.categories[bucket.key]} ${bucket.label}`}
            />
          ))}
        </div>
      </div>

      {showLegend && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {segments.map((bucket) => (
            <span key={bucket.key} className="flex items-center gap-1 text-[9px] text-[#8B909C]">
              <span className={cn('h-1.5 w-1.5 rounded-full', bucket.dot)} />
              {summary.categories[bucket.key]} {bucket.label}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div className="mt-1.5 rounded-lg border border-[#242832] bg-[#0D0F13]/80 p-2">
          {issues.length === 0 ? (
            <p className="text-[10px] text-[#4ADE80]/80">
              Nothing is lowering the score: every mod is healthy, local or a disabled copy.
            </p>
          ) : (
            <>
              <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wider text-[#8B909C]">
                Lowering the score ({issues.length} of {total})
              </p>
              <ul className="max-h-40 space-y-0.5 overflow-y-auto pr-1">
                {issues.slice(0, 40).map((issue) => (
                  <li key={`${issue.fileName}-${issue.category}`} className="flex items-start gap-1.5 text-[10px]">
                    <span
                      className={cn(
                        'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                        BUCKETS.find((bucket) => bucket.key === issue.category)?.dot ?? 'bg-[#6B707C]'
                      )}
                    />
                    <span className="min-w-0">
                      <span className="font-medium text-[#F4F5F7]">{issue.name}</span>
                      <span className="text-[#8B909C]"> — {issue.reason}</span>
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
