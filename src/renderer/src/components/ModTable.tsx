import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Download,
  FileWarning,
  Lock,
  Package,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, IconButton, Modal, Skeleton, Toggle } from './ui'
import { HealthBar } from './HealthBar'
import { cn, formatDate } from '../lib/utils'
import type {
  Instance,
  ModChange,
  ModDiagnosis,
  ModPlan,
  ModToolReport,
  ModUpdateReport,
  ModUpdateRow,
  ModUpdateState
} from '@shared/types'

/**
 * The Mods tab reads the mod tools scan, not the older content index: one
 * source of truth for status, updates, pins and the technical detail.
 */

const STATE_STYLE: Record<ModUpdateState, { label: string; tone: string; icon: React.ReactNode }> = {
  'up-to-date': {
    label: 'Up to date',
    tone: 'text-emerald-400',
    icon: <CheckCircle2 size={10} className="text-emerald-500" />
  },
  update: { label: 'Update', tone: 'text-amber-300', icon: <RefreshCw size={10} className="text-amber-300" /> },
  local: { label: 'Local', tone: 'text-neutral-400', icon: <Package size={10} /> },
  pinned: { label: 'Pinned', tone: 'text-neutral-300', icon: <Pin size={10} /> },
  checking: { label: 'Checking…', tone: 'text-neutral-400', icon: <RefreshCw size={10} className="animate-spin" /> },
  error: { label: 'Error', tone: 'text-red-300', icon: <AlertTriangle size={10} className="text-red-400" /> },
  unknown: { label: 'Unknown', tone: 'text-neutral-400', icon: <CircleHelp size={10} /> }
}

export function ModTable({ instance, onCountChange }: { instance: Instance; onCountChange?: (count: number) => void }): React.JSX.Element {
  const { toast } = useApp()
  const [report, setReport] = useState<ModUpdateReport | null>(null)
  const [loading, setLoading] = useState(true)
  // A failed read is not "no mods": the tab says why and offers a retry.
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'updates' | 'local' | 'pinned'>('all')
  const [plan, setPlan] = useState<ModPlan | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [planning, setPlanning] = useState(false)
  const [applying, setApplying] = useState(false)
  const [reportResult, setReportResult] = useState<ModToolReport | null>(null)
  const [detail, setDetail] = useState<ModDiagnosis | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailQuery, setDetailQuery] = useState('')
  const [detailLoading, setDetailLoading] = useState(false)
  // Clicking a mod opens what the scan knows about it (file, version, status).
  const [info, setInfo] = useState<ModUpdateRow | null>(null)
  // Jars that changed since the current game started (restart pending).
  const [pendingFiles, setPendingFiles] = useState<Set<string>>(new Set())
  // How many builds the running check already resolved.
  const [progress, setProgress] = useState<{ checked: number; total: number } | null>(null)
  // Row whose own "Update" button is downloading.
  const [updatingRow, setUpdatingRow] = useState<string | null>(null)
  // Checks in flight: partial rows are only accepted while one is running.
  const activeLoads = useRef(0)

  const load = useCallback(
    async (force = false): Promise<void> => {
      activeLoads.current += 1
      if (force) setChecking(true)
      try {
        const result = await window.api.modtools.updates(instance.id, force)
        setReport(result)
        setError(null)
        onCountChange?.(result.rows.length)
        if (result.error) toast('error', result.error)
        // Same inventory as the content column: only mods can be pending.
        window.api.instances
          .content(instance.id, 'mod')
          .then((list) =>
            setPendingFiles(new Set(list.filter((entry) => entry.pendingRestart).map((entry) => entry.fileName)))
          )
          .catch(() => setPendingFiles(new Set()))
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not check mod updates'
        setError(message)
        toast('error', message)
      } finally {
        activeLoads.current = Math.max(0, activeLoads.current - 1)
        setLoading(false)
        setChecking(false)
      }
    },
    // The instance version and loader are part of the cache key, so a change
    // re-runs the check automatically.
    [instance.id, instance.mcVersion, instance.loader, onCountChange, toast]
  )

  // Only the identity of the check matters here: onCountChange is an inline
  // callback and must not restart the network call on every render.
  useEffect(() => {
    setLoading(true)
    void load(false)
  }, [instance.id, instance.mcVersion, instance.loader])

  // The scan streams rows: local metadata first, then one per provider answer.
  // Without this the table sat on skeletons for the whole network check.
  const countRef = useRef(onCountChange)
  countRef.current = onCountChange
  // The content index already knows what is on disk. Reporting it before the
  // provider check starts keeps the counter honest on a big folder instead of
  // showing 0 (or "No mods installed") for the whole scan.
  useEffect(() => {
    window.api.instances
      .content(instance.id, 'mod')
      .then((list) => countRef.current?.(list.length))
      .catch(() => undefined)
  }, [instance.id])
  useEffect(() => {
    const unsubscribe = window.api.modtools.onUpdatesProgress((event) => {
      if (event.instanceId !== instance.id || activeLoads.current === 0) return
      setProgress({ checked: event.checked, total: event.total })
      setReport((current) => ({
        instanceId: event.instanceId,
        mcVersion: instance.mcVersion,
        loader: instance.loader,
        checkedAt: event.at,
        cacheTtlMs: current?.cacheTtlMs ?? 10 * 60 * 1000,
        rows: event.rows,
        updates: event.rows.filter((row) => row.status === 'update').length,
        warnings: current?.warnings ?? []
      }))
      setLoading(false)
      countRef.current?.(event.rows.length)
    })
    return unsubscribe
  }, [instance.id, instance.mcVersion, instance.loader])

  // A finished install changes the folder: reload instead of blanking the
  // table (an empty report made the counter and the rows disagree). The
  // callback lives in a ref so an inline onCountChange cannot resubscribe.
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const reload = (): void => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void loadRef.current(true)
      }, 350)
    }
    const unsubscribe = window.api.instances.onContentChange((event) => {
      if (event.instanceId !== instance.id) return
      reload()
    })
    // The task bar is the other source: when the last install for this instance
    // finishes, refresh even if no content event arrived.
    let hadRunning = false
    const unsubscribeTasks = window.api.tasks.onChange((list) => {
      const running = list.some((task) => task.instanceId === instance.id && task.state === 'running')
      if (hadRunning && !running) reload()
      hadRunning = running
    })
    return () => {
      if (timer) clearTimeout(timer)
      unsubscribe()
      unsubscribeTasks()
    }
  }, [instance.id])

  const rows = report?.rows ?? []
  const updateRows = rows.filter((row) => row.status === 'update')

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return rows
      .filter((row) => (term ? `${row.name} ${row.fileName} ${row.modId ?? ''}`.toLowerCase().includes(term) : true))
      .filter((row) => {
        if (filter === 'updates') return row.status === 'update'
        if (filter === 'local') return row.status === 'local' || row.status === 'unknown'
        if (filter === 'pinned') return row.pinned
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [rows, query, filter])

  const toggleMod = async (row: ModUpdateRow, enabled: boolean): Promise<void> => {
    try {
      await window.api.modtools.toggle(instance.id, row.relPath, enabled)
      setReport((current) =>
        current ? { ...current, rows: current.rows.map((entry) => (entry.relPath === row.relPath ? { ...entry, enabled } : entry)) } : current
      )
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not toggle this mod')
    }
  }

  const togglePin = async (row: ModUpdateRow): Promise<void> => {
    try {
      await window.api.modtools.pin(instance.id, row.relPath, !row.pinned)
      await load(false)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not pin this mod')
    }
  }

  const openPreview = async (): Promise<void> => {
    setPlanning(true)
    try {
      const result = await window.api.modtools.plan(instance.id, 'update')
      setPlan(result)
      setSelected(new Set(result.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id)))
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not prepare the update')
    } finally {
      setPlanning(false)
    }
  }

  const applyPlan = async (): Promise<void> => {
    if (!plan) return
    setApplying(true)
    try {
      const result = await window.api.modtools.apply(instance.id, plan.id, [...selected])
      setReportResult(result)
      setPlan(null)
      await load(true)
      toast(
        result.failed.length ? 'error' : 'success',
        `${result.updated.length} mod${result.updated.length === 1 ? '' : 's'} updated`,
        result.canUndo
          ? { label: 'Undo', run: () => void window.api.modtools.undo(instance.id, result.id).then(() => load(true)).catch(() => undefined) }
          : undefined
      )
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The update failed')
    } finally {
      setApplying(false)
    }
  }

  const updateSingle = async (row: ModUpdateRow): Promise<void> => {
    setUpdatingRow(row.relPath)
    try {
      const result = await window.api.modtools.updateOne(instance.id, row.relPath)
      setReportResult(result)
      await load(true)
      toast(
        result.failed.length ? 'error' : 'success',
        result.failed.length ? `${row.name} could not be updated` : `${row.name} updated`,
        result.canUndo
          ? {
              label: 'Undo',
              run: () =>
                void window.api.modtools
                  .undo(instance.id, result.id)
                  .then(() => load(true))
                  .catch(() => undefined)
            }
          : undefined
      )
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not update this mod')
    } finally {
      setUpdatingRow(null)
    }
  }

  const openDetail = async (): Promise<void> => {
    setDetailOpen(true)
    if (detail) return
    setDetailLoading(true)
    try {
      setDetail(await window.api.modtools.diagnose(instance.id))
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not build the technical detail')
    } finally {
      setDetailLoading(false)
    }
  }

  const filteredDetail = useMemo(() => {
    if (!detail) return []
    const term = detailQuery.trim().toLowerCase()
    if (!term) return detail.mods
    return detail.mods.filter((entry) =>
      `${entry.name} ${entry.fileName} ${entry.modId ?? ''} ${entry.compatibilityDetail}`.toLowerCase().includes(term)
    )
  }, [detail, detailQuery])

  if (loading) {
    return (
      <div className="space-y-2 p-4">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-12" />
        ))}
      </div>
    )
  }

  if (!rows.length) {
    if (error) {
      return (
        <EmptyState
          icon={<FileWarning size={26} />}
          title="Could not read the mods"
          description={`${error} The jars are still on disk; retry the scan.`}
          action={
            <Button variant="secondary" size="sm" onClick={() => void load(true)} disabled={checking}>
              <RefreshCw size={12} /> Retry
            </Button>
          }
        />
      )
    }
    return (
      <EmptyState
        icon={<Package size={26} />}
        title="No mods installed"
        description="Use Add Content to browse CurseForge and Modrinth. Mods from your folder appear here too."
      />
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-4 py-2.5">
        <div className="relative min-w-[160px] flex-1">
          <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search installed mods..."
            className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-3 text-[11.5px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
          />
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-white/5 bg-ink-800 p-0.5">
          {(
            [
              ['all', 'All'],
              ['updates', `Updates (${updateRows.length})`],
              ['local', 'Local'],
              ['pinned', 'Pinned']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setFilter(value)}
              className={cn(
                'rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors',
                filter === value ? 'bg-white/10 text-white' : 'text-neutral-500 hover:text-neutral-200'
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <IconButton onClick={() => void load(true)} title="Check for mod updates" aria-label="Check for mod updates">
          <RefreshCw size={14} className={checking ? 'animate-spin' : ''} />
        </IconButton>
        <Button variant="secondary" size="sm" onClick={() => void openDetail()} title="Why each mod was marked this way">
          <Stethoscope size={12} /> Technical detail
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!updateRows.length || planning}
          onClick={() => void openPreview()}
        >
          {planning ? <RefreshCw size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
          {updateRows.length ? `Update all (${updateRows.length})` : 'All up to date'}
        </Button>
      </div>

      {report?.warnings?.length ? (
        <div className="mx-4 mt-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.04] px-3 py-1.5 text-[10.5px] text-amber-100/70">
          {report.warnings[0]}
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left">
          <thead>
            <tr className="border-b border-white/5 text-[10px] uppercase tracking-wider text-neutral-600">
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="w-[190px] px-2 py-2 font-medium">Status</th>
              <th className="w-[70px] px-2 py-2 text-center font-medium">Active</th>
              <th className="w-[60px] px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const style = STATE_STYLE[row.status]
              return (
                <tr key={row.relPath} className="group border-b border-white/[0.03] transition-colors hover:bg-white/[0.02]">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      <div className="checker h-8 w-8 shrink-0 overflow-hidden rounded-md border border-white/10">
                        {row.iconUrl ? <img src={row.iconUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : <div className="h-full w-full" />}
                      </div>
                      <div className="min-w-0">
                        <button
                          onClick={() => setInfo(row)}
                          title="View mod details"
                          className={cn(
                            'max-w-full truncate text-left text-[12px] font-medium hover:text-accent hover:underline',
                            row.enabled ? 'text-neutral-200' : 'text-neutral-500 line-through'
                          )}
                        >
                          {row.name}
                        </button>
                        <p className="truncate text-[10px] text-neutral-600">
                          {row.fileName} · {row.version ?? 'no version'}
                        </p>
                        {row.compatibility === 'incompatible' && (
                          <span className="mt-1 inline-flex">
                            <Badge color="red">Incompatible</Badge>
                          </span>
                        )}
                        {row.compatibility === 'unknown' && (
                          <span className="mt-1 inline-flex" title={row.detail}>
                            <Badge color="neutral">Unverified</Badge>
                          </span>
                        )}
                        {pendingFiles.has(row.fileName) && (
                          <span className="mt-1 inline-flex" title="Restart Minecraft to load this mod.">
                            <Badge color="yellow">Pending restart</Badge>
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    {row.status === 'update' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => void openPreview()}
                          className="flex items-center gap-1 text-[10.5px] font-medium text-amber-300 hover:underline"
                          title="Review every update before downloading"
                        >
                          <RefreshCw size={10} /> {row.currentVersion ?? 'installed'} → {row.latestVersion}
                        </button>
                        <button
                          onClick={() => void updateSingle(row)}
                          disabled={updatingRow === row.relPath}
                          className="rounded p-1 text-emerald-300 transition-colors hover:bg-white/5 disabled:opacity-40"
                          title={`Update ${row.name} now`}
                          aria-label={`Update ${row.name}`}
                        >
                          {updatingRow === row.relPath ? (
                            <RefreshCw size={11} className="animate-spin" />
                          ) : (
                            <Download size={11} />
                          )}
                        </button>
                      </div>
                    ) : (
                      <span className={cn('flex items-center gap-1 text-[10.5px]', style.tone)} title={row.detail}>
                        {style.icon} {style.label}
                      </span>
                    )}
                    <span className="mt-0.5 block truncate text-[9.5px] text-neutral-700" title={row.detail}>
                      {row.status === 'local' ? 'Not on a provider' : row.date ? formatDate(row.date) : row.detail}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-center">
                    <div className="flex justify-center">
                      <Toggle checked={row.enabled} onChange={(value) => void toggleMod(row, value)} />
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <button
                      onClick={() => void togglePin(row)}
                      className={cn(
                        'rounded p-1.5 transition-colors hover:bg-white/5',
                        row.pinned ? 'text-accent' : 'text-neutral-600 opacity-0 group-hover:opacity-100'
                      )}
                      title={row.pinned ? 'Unpin this mod' : 'Pin this mod (never update or remove it)'}
                    >
                      {row.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {visible.length === 0 && (
        <p className="py-10 text-center text-xs text-neutral-500">No mods match this search or filter.</p>
      )}
      <div className="flex items-center justify-between border-t border-white/5 px-4 py-2 text-[10px] text-neutral-600">
        <span>
          {rows.length} mods · {updateRows.length} updates · checked {report ? formatDate(report.checkedAt) : '—'}
          {progress && (checking || loading) ? ` · checking ${progress.checked}/${progress.total}` : ''}
        </span>
        <span className="flex items-center gap-1">
          <Lock size={10} /> Pinned mods are never updated or removed
        </span>
      </div>

      <Modal
        open={Boolean(plan)}
        onClose={() => setPlan(null)}
        title="Update mods"
        subtitle={`${instance.name} · review before anything is downloaded`}
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10.5px] text-neutral-500">
              {selected.size} of {plan?.changes.length ?? 0} selected
            </span>
            <div className="flex-1" />
            <Button variant="ghost" size="sm" onClick={() => setPlan(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!selected.size || applying} onClick={() => void applyPlan()}>
              {applying ? <RefreshCw size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Update
            </Button>
          </div>
        }
      >
        {plan ? (
          <div className="space-y-2">
            {plan.unresolved.length > 0 && (
              <div className="rounded-lg border border-amber-400/20 bg-amber-500/[0.04] px-3 py-2 text-[10.5px] leading-relaxed text-amber-100/70">
                {plan.unresolved.slice(0, 4).map((entry) => (
                  <p key={entry}>· {entry}</p>
                ))}
              </div>
            )}
            {plan.changes.length === 0 ? (
              <p className="py-8 text-center text-[11.5px] text-neutral-500">Every mod is already up to date.</p>
            ) : (
              <div className="max-h-[46vh] divide-y divide-white/[0.04] overflow-y-auto rounded-lg border border-white/5">
                {plan.changes.map((change: ModChange) => (
                  <label key={change.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-white/[0.02]">
                    <input
                      type="checkbox"
                      checked={selected.has(change.id)}
                      onChange={() => {
                        setSelected((current) => {
                          const next = new Set(current)
                          if (next.has(change.id)) next.delete(change.id)
                          else next.add(change.id)
                          return next
                        })
                      }}
                      className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] font-medium text-neutral-200">{change.name}</p>
                      <p className="truncate text-[10px] text-neutral-500">{change.reason}</p>
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-neutral-500">
                      <p>{change.fromVersion ?? '—'}</p>
                      <p className="text-accent">{change.toVersion ?? '—'}</p>
                    </div>
                  </label>
                ))}
              </div>
            )}
            <p className="text-[10px] text-neutral-600">
              A snapshot is taken first, the files go to the trash and every run can be undone.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Technical detail"
        subtitle={`${instance.name} · Minecraft ${instance.mcVersion} · ${instance.loader}`}
        size="lg"
      >
        {detailLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-14" />
            ))}
          </div>
        ) : detail ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge color="neutral">{detail.summary.total} mods</Badge>
              <Badge color="green">{detail.summary.healthy} healthy</Badge>
              <Badge color="red">{detail.summary.incompatible} incompatible</Badge>
              <Badge color="neutral">{detail.summary.unknown} unverified</Badge>
              <Badge color="yellow">{detail.summary.missing} missing deps</Badge>
              <Badge color="red">{detail.summary.broken} broken</Badge>
              <Badge color="red">{detail.summary.duplicates} duplicates</Badge>
            </div>
            <HealthBar summary={detail.summary} />
            <div className="relative">
              <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                value={detailQuery}
                onChange={(event) => setDetailQuery(event.target.value)}
                placeholder="Filter mods..."
                className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-3 text-[11.5px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
              />
            </div>
            <div className="max-h-[52vh] space-y-2 overflow-y-auto pr-1">
              {filteredDetail.map((entry) => (
                <details key={entry.relPath} className="rounded-lg border border-white/5 bg-ink-800/50 px-3 py-2">
                  <summary className="flex cursor-pointer list-none items-center gap-2">
                    <FileWarning
                      size={12}
                      className={
                        entry.compatibility === 'incompatible'
                          ? 'text-red-400'
                          : entry.compatibility === 'unknown'
                            ? 'text-neutral-500'
                            : 'text-emerald-400'
                      }
                    />
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-neutral-200">{entry.name}</span>
                    <span className="shrink-0 text-[9.5px] text-neutral-500">{entry.version ?? '—'}</span>
                    <ChevronDown size={11} className="shrink-0 text-neutral-500" />
                  </summary>
                  <div className="mt-2 space-y-1 text-[10px] leading-relaxed text-neutral-400">
                    <p>
                      <span className="text-neutral-600">File:</span> {entry.fileName}
                      {entry.modId ? ` · id ${entry.modId}` : ''} · {entry.enabled ? 'enabled' : 'disabled'}
                      {entry.pinned ? ' · pinned' : ''}
                    </p>
                    <p>
                      <span className="text-neutral-600">Minecraft:</span> {entry.compatibilityDetail}{' '}
                      <span className="text-neutral-600">(evidence: {entry.mcEvidence})</span>
                    </p>
                    {entry.mcRange && (
                      <p>
                        <span className="text-neutral-600">Declared range:</span> {entry.mcRange}
                      </p>
                    )}
                    {entry.provides.length > 0 && (
                      <p>
                        <span className="text-neutral-600">Provides:</span> {entry.provides.join(', ')}
                      </p>
                    )}
                    {entry.nested.length > 0 && (
                      <p>
                        <span className="text-neutral-600">Bundled jars:</span> {entry.nested.length}
                        {entry.nested.length
                          ? ` (${entry.nested.slice(0, 6).map((nested) => nested.modId ?? '?').join(', ')}${entry.nested.length > 6 ? '…' : ''})`
                          : ''}
                      </p>
                    )}
                    {entry.dependencies.length > 0 && (
                      <div className="space-y-0.5">
                        <p className="text-neutral-600">Dependencies:</p>
                        {entry.dependencies.slice(0, 20).map((dependency) => (
                          <p key={`${entry.relPath}-${dependency.modId}`}>
                            · {dependency.modId}
                            {dependency.range ? ` ${dependency.range}` : ''} —{' '}
                            <span
                              className={
                                dependency.status === 'missing'
                                  ? 'text-red-300'
                                  : dependency.status === 'found'
                                    ? 'text-emerald-300/80'
                                    : 'text-neutral-500'
                              }
                            >
                              {dependency.status}
                            </span>
                            {dependency.foundIn ? ` (${dependency.foundIn})` : ''}
                          </p>
                        ))}
                      </div>
                    )}
                    {entry.source && (
                      <p>
                        <span className="text-neutral-600">Source:</span> {entry.source.provider} · {entry.source.confidence}
                        {entry.source.note ? ` · ${entry.source.note}` : ''}
                      </p>
                    )}
                    {entry.latest && (
                      <p>
                        <span className="text-neutral-600">Latest build:</span> {entry.latest.versionName} ({entry.latest.releaseType},{' '}
                        {formatDate(entry.latest.date)})
                      </p>
                    )}
                    {entry.sha1 && (
                      <p className="break-all">
                        <span className="text-neutral-600">SHA-1:</span> {entry.sha1}
                      </p>
                    )}
                    {entry.flags.length > 0 && (
                      <p>
                        <span className="text-neutral-600">Flags:</span> {entry.flags.join(', ')}
                      </p>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </div>
        ) : (
          <p className="py-8 text-center text-[11.5px] text-neutral-500">Could not read the technical detail.</p>
        )}
      </Modal>

      {reportResult && reportResult.failed.length > 0 && (
        <p className="mx-4 mt-2 text-[10.5px] text-red-300">
          {reportResult.failed.length} mod(s) could not be updated: {reportResult.failed.map((entry) => entry.name ?? entry.fileName).join(', ')}
        </p>
      )}

      {/* Clicking a mod opens its details: the same lines the technical detail uses. */}
      <Modal
        open={Boolean(info)}
        onClose={() => setInfo(null)}
        title={info?.name ?? 'Mod details'}
        subtitle={info ? `${info.fileName} · ${instance.name}` : undefined}
        size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setInfo(null)}>
              Close
            </Button>
            {info?.provider && info.projectId && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void window.api.app.openExternal(
                  info.provider === 'modrinth'
                    ? `https://modrinth.com/project/${info.projectId}`
                    : `https://www.curseforge.com/minecraft/mc-mods/${info.projectId}`
                )}
              >
                Open project page
              </Button>
            )}
          </div>
        }
      >
        {info && (
          <dl className="space-y-1.5 text-[11px] text-neutral-400">
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">File</dt><dd className="min-w-0 break-all">{info.fileName}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Version</dt><dd>{info.currentVersion ?? info.version ?? 'Unknown'}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Status</dt><dd>{STATE_STYLE[info.status].label}{info.latestVersion && info.status === 'update' ? ` → ${info.latestVersion}` : ''}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Minecraft</dt><dd>{info.compatibility === 'incompatible' ? 'Incompatible' : info.compatibility === 'unknown' ? 'Unverified' : 'Compatible'}</dd></div>
            {info.detail && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Detail</dt><dd className="min-w-0 break-words">{info.detail}</dd></div>
            )}
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Active</dt><dd>{info.enabled ? 'Yes' : 'No (.jar.disabled)'}{info.pinned ? ' · pinned' : ''}</dd></div>
            {info.modId && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Mod ID</dt><dd className="min-w-0 break-all">{info.modId}</dd></div>
            )}
          </dl>
        )}
      </Modal>
    </div>
  )
}
