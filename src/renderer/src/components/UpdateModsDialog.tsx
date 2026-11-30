import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Undo2
} from 'lucide-react'
import type { Instance, ModChange, ModChangeProgress, ModChangeState, ModPlan, ModToolReport } from '@shared/types'
import { useApp } from '../store'
import { Badge, Button, Modal, ProgressBar, Spinner, TextInput } from './ui'
import { RemoteImage } from './RemoteImage'
import { cn, formatBytes, loaderLabel } from '../lib/utils'
import { useVirtualRows } from '../lib/useVirtualRows'

/**
 * "Update mods": one dialog for the whole review.
 *
 * It opens from the cached scan (the plan comes back instantly when the tab has
 * just checked), shows the real mod name and icon instead of the jar file, and
 * applies the selection while reporting each step inside the same dialog. A
 * duplicate copy is a button, not a wall of text.
 */

const ROW_HEIGHT = 74
const STEPS: Record<ModChangeState, string> = {
  queued: 'Queued',
  downloading: 'Downloading',
  verifying: 'Verifying',
  replacing: 'Replacing',
  done: 'Done',
  error: 'Failed'
}

type Phase = 'review' | 'applying' | 'report'

export function UpdateModsDialog({
  open,
  onClose,
  instance,
  onApplied
}: {
  open: boolean
  onClose: () => void
  instance: Instance
  onApplied: () => void
}): React.JSX.Element {
  const { toast } = useApp()
  const [plan, setPlan] = useState<ModPlan | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'selected'>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [phase, setPhase] = useState<Phase>('review')
  const [states, setStates] = useState<Record<string, ModChangeState>>({})
  const [details, setDetails] = useState<Record<string, string>>({})
  const [openLog, setOpenLog] = useState<string | null>(null)
  const [report, setReport] = useState<ModToolReport | null>(null)
  const [progress, setProgress] = useState<{ current: number; total: number; detail?: string } | null>(null)
  const [fixingDuplicates, setFixingDuplicates] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const next = await window.api.modtools.plan(instance.id, 'update')
      setPlan(next)
      setSelected(new Set(next.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id)))
      if (!next.changes.length) setError(next.warnings[0] ?? 'Nothing to update — every mod is current.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The update check failed')
    } finally {
      setLoading(false)
    }
  }, [instance.id])

  useEffect(() => {
    if (!open) return
    setPlan(null)
    setReport(null)
    setPhase('review')
    setStates({})
    setDetails({})
    setQuery('')
    setFilter('all')
    setProgress(null)
    setOpenLog(null)
    void load()
  }, [open, load])

  useEffect(() => {
    if (!open) return
    return window.api.modtools.onChangeProgress((event: ModChangeProgress) => {
      if (event.instanceId !== instance.id) return
      setStates((current) => ({ ...current, [event.changeId]: event.state }))
      if (event.detail) setDetails((current) => ({ ...current, [event.changeId]: event.detail ?? '' }))
    })
  }, [instance.id, open])

  useEffect(() => {
    if (!open) return
    return window.api.modtools.onProgress((info) => {
      if (info.instanceId !== instance.id || info.stage !== 'apply' || info.done) return
      setProgress({ current: info.current, total: info.total, detail: info.detail })
    })
  }, [instance.id, open])

  const changes = plan?.changes ?? []
  const duplicates = useMemo(
    () => changes.filter((change) => change.category === 'duplicate' && Boolean(change.relPath)),
    [changes]
  )

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return changes.filter((change) => {
      if (filter === 'selected' && !selected.has(change.id)) return false
      if (!term) return true
      return `${change.name} ${change.fromVersion ?? ''} ${change.toVersion ?? ''} ${change.fileName ?? ''}`
        .toLowerCase()
        .includes(term)
    })
  }, [changes, filter, query, selected])

  const virtual = useVirtualRows(visible.length, { rowHeight: ROW_HEIGHT, containerRef: scroller })

  const selectedBytes = useMemo(
    () =>
      changes
        .filter((change) => selected.has(change.id) && !change.blocked)
        .reduce((total, change) => total + (change.size ?? 0), 0),
    [changes, selected]
  )
  const updatable = changes.filter((change) => !change.blocked).length

  const toggle = (change: ModChange): void => {
    if (change.blocked) return
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(change.id)) next.delete(change.id)
      else next.add(change.id)
      return next
    })
  }

  const apply = async (): Promise<void> => {
    if (!plan) return
    setPhase('applying')
    setProgress(null)
    try {
      const result = await window.api.modtools.apply(instance.id, plan.id, [...selected])
      setReport(result)
      setPhase('report')
      onApplied()
      const total = result.updated.length + result.removed.length + result.added.length
      toast(result.failed.length ? 'error' : 'success', total ? `${total} mod(s) updated` : 'Nothing changed')
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The update failed'
      setError(message)
      setPhase('review')
      toast('error', message)
    }
  }

  const undo = async (): Promise<void> => {
    if (!report) return
    try {
      await window.api.modtools.undo(instance.id, report.id)
      toast('success', 'The previous mods are back')
      onApplied()
      onClose()
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Undo failed')
    }
  }

  /** Moves the older copies of duplicated mods to the trash, then rechecks. */
  const fixDuplicates = async (): Promise<void> => {
    const targets = duplicates.map((change) => change.relPath).filter((entry): entry is string => Boolean(entry))
    if (!targets.length) return
    setFixingDuplicates(true)
    try {
      const result = await window.api.instances.deleteMods(instance.id, targets)
      toast('info', `${result.trashed.length} older copy(ies) moved to the trash`)
      await load()
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'The old copies could not be removed')
    } finally {
      setFixingDuplicates(false)
    }
  }

  const footer =
    phase === 'report' && report ? (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10.5px] text-neutral-500">
          {report.updated.length} updated · {report.failed.length} failed · the previous files are in the trash
        </span>
        <div className="flex-1" />
        {report.canUndo && (
          <Button variant="secondary" size="sm" onClick={() => void undo()}>
            <Undo2 size={12} /> Undo
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={onClose}>
          Done
        </Button>
      </div>
    ) : phase === 'applying' ? (
      <div className="flex items-center gap-2">
        <span className="text-[10.5px] text-neutral-500">
          Updating mods… {progress ? `${progress.current}/${progress.total}` : ''}
        </span>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" disabled>
          Cancel
        </Button>
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10.5px] text-neutral-500">
          {selected.size} of {updatable} selected
          {selectedBytes ? ` · ${formatBytes(selectedBytes)}` : ''}
        </span>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" disabled={!selected.size || loading} onClick={() => void apply()}>
          <Download size={12} /> Update {selected.size} mod{selected.size === 1 ? '' : 's'}
        </Button>
      </div>
    )

  return (
    <Modal
      open={open}
      onClose={phase === 'applying' ? () => undefined : onClose}
      size="lg"
      title="Update mods"
      subtitle={`${instance.name} · Minecraft ${instance.mcVersion} · ${loaderLabel(instance.loader)}`}
      footer={footer}
    >
      {error && (
        <div className="mb-3 rounded-lg border border-red-500/25 bg-red-500/[0.05] px-3 py-2 text-[11px] leading-relaxed text-red-200">
          {error}
        </div>
      )}

      {duplicates.length > 0 && phase === 'review' && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-100">
          <AlertTriangle size={13} className="shrink-0" />
          <span className="min-w-0 flex-1">
            {duplicates.length} mod{duplicates.length === 1 ? ' has' : 's have'} duplicate files. Keep the newest copy
            and update it.
          </span>
          <Button variant="secondary" size="xs" disabled={fixingDuplicates} onClick={() => void fixDuplicates()}>
            {fixingDuplicates ? <RefreshCw size={11} className="animate-spin" /> : <Trash2 size={11} />}
            Remove old copy and update
          </Button>
        </div>
      )}

      {loading && !plan && (
        <div className="flex flex-col items-center justify-center gap-2 py-12">
          <Spinner size={18} className="text-accent" />
          <p className="text-[11px] text-neutral-500">Checking the installed builds…</p>
        </div>
      )}

      {plan && phase === 'review' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] text-neutral-400">
              {changes.length} update{changes.length === 1 ? '' : 's'} available
            </span>
            {duplicates.length > 0 && <Badge color="yellow">{duplicates.length} duplicate</Badge>}
            <div className="flex-1" />
            <div className="flex items-center gap-1 rounded-lg border border-white/5 bg-ink-800 p-0.5">
              {(['all', 'selected'] as const).map((value) => (
                <button
                  key={value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    'rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors',
                    filter === value ? 'bg-white/10 text-white' : 'text-neutral-500 hover:text-neutral-200'
                  )}
                >
                  {value === 'all' ? 'All' : `Selected (${selected.size})`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
              <TextInput
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  if (scroller.current) scroller.current.scrollTop = 0
                }}
                placeholder="Search updates..."
                className="h-8 pl-8 text-[11.5px]"
                aria-label="Search updates"
              />
            </div>
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                setSelected(new Set(changes.filter((change) => !change.blocked).map((change) => change.id)))
              }
            >
              Select all
            </Button>
            <Button variant="ghost" size="xs" onClick={() => setSelected(new Set())}>
              None
            </Button>
          </div>

          <div
            ref={scroller}
            onScroll={virtual.onScroll}
            className="max-h-[52vh] overflow-y-auto rounded-xl border border-white/5 bg-ink-900/40"
            style={{ height: Math.min(8, Math.max(2, visible.length)) * ROW_HEIGHT }}
          >
            {visible.length === 0 ? (
              <p className="py-12 text-center text-[11px] text-neutral-500">
                {changes.length ? 'No updates match this search.' : 'Everything is up to date.'}
              </p>
            ) : (
              <div className="relative" style={{ height: visible.length * ROW_HEIGHT }}>
                <div style={{ transform: `translateY(${virtual.paddingTop}px)` }}>
                  {visible.slice(virtual.start, virtual.end).map((change) => {
                    const state = states[change.id]
                    const checked = selected.has(change.id)
                    return (
                      <div
                        key={change.id}
                        style={{ height: ROW_HEIGHT }}
                        className={cn(
                          'flex items-center gap-2.5 border-b border-white/[0.04] px-2.5',
                          change.blocked ? 'opacity-60' : 'hover:bg-white/[0.02]'
                        )}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Include ${change.name}`}
                          checked={checked}
                          disabled={Boolean(change.blocked) || phase !== 'review'}
                          onChange={() => toggle(change)}
                          className="h-3.5 w-3.5 shrink-0 accent-[rgb(var(--accent))]"
                        />
                        <RemoteImage
                          src={change.iconUrl}
                          seed={change.name}
                          letter
                          rounded="rounded-lg"
                          className="h-9 w-9 shrink-0 border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[12px] font-medium text-neutral-100">{change.name}</span>
                            {change.releaseType && <Badge color="neutral">{change.releaseType}</Badge>}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-500">
                            <span className="rounded bg-white/[0.04] px-1 py-0.5 font-medium text-neutral-400">
                              {change.fromVersion ?? 'installed'}
                            </span>
                            <ChevronRight size={10} />
                            <span className="rounded bg-accent/15 px-1 py-0.5 font-medium text-accent">
                              {change.toVersion ?? 'newer build'}
                            </span>
                            {change.size ? <span>· {formatBytes(change.size)}</span> : null}
                            {change.changelog ? (
                              <button
                                onClick={() => setOpenLog(openLog === change.id ? null : change.id)}
                                className="ml-1 flex items-center gap-0.5 text-neutral-500 hover:text-neutral-300"
                              >
                                {openLog === change.id ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                                Changelog
                              </button>
                            ) : null}
                          </div>
                          {openLog === change.id && change.changelog ? (
                            <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-[10px] leading-relaxed text-neutral-500">
                              {change.changelog.slice(0, 1200)}
                            </p>
                          ) : null}
                          {change.blocked ? (
                            <p className="mt-0.5 truncate text-[10px] text-amber-200/80">{change.blocked}</p>
                          ) : null}
                        </div>
                        <div className="w-24 shrink-0 text-right">
                          {state ? (
                            <span
                              className={cn(
                                'text-[10.5px] font-medium',
                                state === 'done' ? 'text-emerald-300' : state === 'error' ? 'text-red-300' : 'text-accent'
                              )}
                              title={details[change.id]}
                            >
                              {STEPS[state]}
                            </span>
                          ) : (
                            <span className="text-[10px] text-neutral-700">{change.fileName ? 'Jar' : ''}</span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <p className="flex items-center gap-1.5 text-[10px] text-neutral-600">
            <ShieldCheck size={10} /> Old files go to the trash and every run can be undone.
          </p>
        </div>
      )}

      {phase === 'applying' && (
        <div className="py-6">
          <div className="mb-3 flex items-center gap-2">
            <Package size={14} className="text-accent" />
            <p className="text-[11.5px] text-neutral-300">{progress?.detail ?? 'Preparing the downloads…'}</p>
          </div>
          <ProgressBar value={progress?.current ?? 0} max={Math.max(1, progress?.total ?? selected.size)} />
          <div className="mt-3 space-y-1">
            {changes
              .filter((change) => selected.has(change.id))
              .map((change) => (
                <div key={change.id} className="flex items-center gap-2 text-[10.5px]">
                  <span className="min-w-0 flex-1 truncate text-neutral-400">{change.name}</span>
                  <span
                    className={cn(
                      states[change.id] === 'done'
                        ? 'text-emerald-300'
                        : states[change.id] === 'error'
                          ? 'text-red-300'
                          : 'text-neutral-500'
                    )}
                  >
                    {STEPS[states[change.id] ?? 'queued']}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}
    </Modal>
  )
}
