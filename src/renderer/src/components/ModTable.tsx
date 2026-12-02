import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Copy,
  Download,
  FileWarning,
  FolderOpen,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, IconButton, Modal, Skeleton, Toggle } from './ui'
import { cn, formatDate } from '../lib/utils'
import { useVirtualRows } from '../lib/useVirtualRows'
import type {
  ContentDependents,
  Instance,
  ModToolReport,
  ModUpdateReport,
  ModUpdateRow,
  ModUpdateState
} from '@shared/types'
import { ModManagerBadge, type ModManagerTab } from './ModManager'

/**
 * The Mods tab reads the mod tools scan, not the older content index: one
 * source of truth for status, updates and the technical detail.
 *
 * Deleting is reversible by design: rows go to <instance>/.unknow-trash and the
 * toast offers Undo. Rows with an update are grouped at the top, and every
 * action lives on the row itself or in its right-click menu.
 */

const STATE_STYLE: Record<ModUpdateState, { label: string; tone: string; icon: React.ReactNode }> = {
  'up-to-date': {
    label: 'Up to date',
    tone: 'text-emerald-400',
    icon: <CheckCircle2 size={10} className="text-emerald-500" />
  },
  update: { label: 'Update', tone: 'text-amber-300', icon: <RefreshCw size={10} className="text-amber-300" /> },
  local: { label: 'Local', tone: 'text-neutral-400', icon: <Package size={10} /> },
  checking: { label: 'Checking…', tone: 'text-neutral-400', icon: <RefreshCw size={10} className="animate-spin" /> },
  error: { label: 'Error', tone: 'text-red-300', icon: <AlertTriangle size={10} className="text-red-400" /> },
  unknown: { label: 'Unknown', tone: 'text-neutral-400', icon: <CircleHelp size={10} /> }
}

const ROW_HEIGHT = 72

const GRID = 'grid grid-cols-[22px_minmax(0,1fr)_176px_54px_28px] items-center gap-3'

/** A jar without a usable icon still needs a face in the list. */
const ICON_TONES = [
  'from-sky-500/40 to-indigo-600/30',
  'from-emerald-500/40 to-teal-600/30',
  'from-amber-500/40 to-orange-600/30',
  'from-fuchsia-500/40 to-purple-600/30',
  'from-rose-500/40 to-red-600/30'
]

function ModIcon({ row, size = 34 }: { row: ModUpdateRow; size?: number }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [row.iconUrl])
  const label = (row.name || row.fileName).trim().charAt(0).toUpperCase() || '?'
  const tone = ICON_TONES[(row.name.length + (row.modId?.length ?? 0)) % ICON_TONES.length]
  return (
    <div
      className="shrink-0 overflow-hidden rounded-lg border border-white/10 bg-ink-750"
      style={{ width: size, height: size }}
    >
      {row.iconUrl && !failed ? (
        <img
          src={row.iconUrl}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          className={cn('flex h-full w-full items-center justify-center bg-gradient-to-br font-semibold text-white/75', tone)}
          style={{ fontSize: Math.round(size * 0.4) }}
        >
          {label}
        </div>
      )}
    </div>
  )
}

export function ModTable({
  instance,
  onCountChange,
  onOpenManager
}: {
  instance: Instance
  onCountChange?: (count: number) => void
  onOpenManager?: (tab: ModManagerTab) => void
}): React.JSX.Element {
  const { toast } = useApp()
  const [report, setReport] = useState<ModUpdateReport | null>(null)
  const [loading, setLoading] = useState(true)
  // A failed read is not "no mods": the tab says why and offers a retry.
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'updates' | 'local'>('all')
  const [reportResult, setReportResult] = useState<ModToolReport | null>(null)
  // Clicking a mod opens what the scan knows about it (file, version, status).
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
  // The newest load wins: an older answer never overwrites a fresher table.
  const loadSeq = useRef(0)
  const mounted = useRef(true)
  // One counter for the tab: the scan decides it, never a second index.
  const countRef = useRef(onCountChange)
  countRef.current = onCountChange
  // An install or update rewrites the folder in bursts; the table waits for it
  // to finish instead of rescanning the mods on every file it writes.
  const taskRunning = useRef(false)
  // Multi-selection for Delete / Delete key.
  const [checked, setChecked] = useState<Set<string>>(new Set())
  // Delete confirmation with reverse dependencies.
  const [pendingDelete, setPendingDelete] = useState<ModUpdateRow[] | null>(null)
  const [dependents, setDependents] = useState<ContentDependents | null>(null)
  const [dependentsLoading, setDependentsLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // Row menu (kebab) and right-click menu share one anchor.
  const [menu, setMenu] = useState<{ row: ModUpdateRow; x: number; y: number } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const load = useCallback(
    async (force = false): Promise<void> => {
      activeLoads.current += 1
      const requestId = ++loadSeq.current
      if (force) setChecking(true)
      try {
        const result = await window.api.modtools.updates(instance.id, force)
        // A slow answer from an older instance or an older check is dropped.
        if (requestId !== loadSeq.current || !mounted.current) return
        setReport(result)
        setError(null)
        onCountChange?.(result.rows.length)
        if (result.error) toast('error', result.error)
        window.api.instances
          .content(instance.id, 'mod')
          .then((list) => {
            if (!mounted.current) return
            setPendingFiles(new Set(list.filter((entry) => entry.pendingRestart).map((entry) => entry.fileName)))
          })
          .catch(() => setPendingFiles(new Set()))
      } catch (failure) {
        if (requestId !== loadSeq.current || !mounted.current) return
        const message = failure instanceof Error ? failure.message : 'Could not check mod updates'
        setError(message)
        toast('error', message)
      } finally {
        activeLoads.current = Math.max(0, activeLoads.current - 1)
        if (mounted.current) {
          setLoading(false)
          setChecking(false)
          setProgress(null)
        }
      }
    },
    [instance.id, instance.mcVersion, instance.loader, onCountChange, toast]
  )

  useEffect(() => {
    mounted.current = true
    setLoading(true)
    setChecked(new Set())
    void load(false)
    return () => {
      mounted.current = false
    }
    // The loader stays out of the dependencies: `onCountChange` is inline in the
    // page, so following it would rescan on every render.
  }, [instance.id, instance.mcVersion, instance.loader])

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

  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const reload = (): void => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void loadRef.current(true)
      }, 800)
    }
    const unsubscribe = window.api.instances.onContentChange((event) => {
      if (event.instanceId !== instance.id) return
      if (taskRunning.current) return
      reload()
    })
    let hadRunning = false
    const unsubscribeTasks = window.api.tasks.onChange((list) => {
      const running = list.some((task) => task.instanceId === instance.id && task.state === 'running')
      taskRunning.current = running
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
  const incompatibleRows = rows.filter((row) => row.compatibility === 'incompatible')
  const attention = updateRows.length + incompatibleRows.length

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return rows
      .filter((row) => (term ? `${row.name} ${row.fileName} ${row.modId ?? ''}`.toLowerCase().includes(term) : true))
      .filter((row) => {
        if (filter === 'updates') return row.status === 'update'
        if (filter === 'local') return row.status === 'local' || row.status === 'unknown'
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [rows, query, filter])

  // Updates first under their own header, then the rest alphabetically. The
  // order never changes while the user scrolls, so nothing jumps under the
  // pointer when a check finishes.
  const listItems = useMemo(() => {
    const updates = visible.filter((row) => row.status === 'update')
    const rest = visible.filter((row) => row.status !== 'update')
    const items: (
      | { kind: 'header'; key: string; label: string; count: number }
      | { kind: 'row'; key: string; row: ModUpdateRow }
    )[] = []
    if (updates.length) {
      items.push({ kind: 'header', key: 'h-updates', label: 'Updates available', count: updates.length })
      for (const row of updates) items.push({ kind: 'row', key: row.relPath, row })
    }
    items.push({
      kind: 'header',
      key: 'h-rest',
      label: updates.length ? 'Everything else' : 'Installed mods',
      count: rest.length
    })
    for (const row of rest) items.push({ kind: 'row', key: row.relPath, row })
    return items
  }, [visible])

  const virtual = useVirtualRows(listItems.length, { rowHeight: ROW_HEIGHT, containerRef: listRef })

  const toggleChecked = (relPath: string, value: boolean): void => {
    setChecked((current) => {
      const next = new Set(current)
      if (value) next.add(relPath)
      else next.delete(relPath)
      return next
    })
  }

  const toggleAll = (value: boolean): void => {
    setChecked(value ? new Set(visible.map((row) => row.relPath)) : new Set())
  }

  const toggleMod = async (row: ModUpdateRow, enabled: boolean): Promise<void> => {
    const previous = row.enabled
    // Optimistic, with the real answer written back: a locked jar used to leave
    // the switch flipped while the file never changed.
    setReport((current) =>
      current ? { ...current, rows: current.rows.map((entry) => (entry.relPath === row.relPath ? { ...entry, enabled } : entry)) } : current
    )
    try {
      await window.api.modtools.toggle(instance.id, row.relPath, enabled)
    } catch (failure) {
      setReport((current) =>
        current
          ? { ...current, rows: current.rows.map((entry) => (entry.relPath === row.relPath ? { ...entry, enabled: previous } : entry)) }
          : current
      )
      toast('error', failure instanceof Error ? failure.message : 'Could not toggle this mod')
    }
  }

  /** Opens the delete confirmation and resolves which mods need the file. */
  const askDelete = async (targets: ModUpdateRow[]): Promise<void> => {
    if (!targets.length) return
    setPendingDelete(targets)
    setDependents(null)
    if (targets.length === 1) {
      setDependentsLoading(true)
      try {
        setDependents(await window.api.instances.contentDependents(instance.id, targets[0].relPath))
      } catch {
        setDependents(null)
      } finally {
        setDependentsLoading(false)
      }
    }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete) return
    const targets = pendingDelete
    setDeleting(true)
    try {
      const result = await window.api.instances.deleteMods(
        instance.id,
        targets.map((row) => row.relPath)
      )
      // Only the files that really reached the trash leave the table.
      const removed = new Set(result.trashed.map((entry) => entry.relPath.replace(/\\/g, '/')).map((path) => path.toLowerCase()))
      setReport((current) =>
        current
          ? {
              ...current,
              rows: current.rows.filter((row) => !removed.has(row.relPath.replace(/\\/g, '/').toLowerCase()))
            }
          : current
      )
      setChecked((current) => new Set([...current].filter((key) => !removed.has(key.replace(/\\/g, '/').toLowerCase()))))
      setPendingDelete(null)
      const label = targets.length === 1 ? targets[0].name : `${targets.length} mods`
      const ids = result.trashed.map((entry) => entry.id)
      if (ids.length) {
        toast(
          'success',
          `${label} moved to the instance trash.`,
          {
            label: 'Undo',
            run: () => {
              void window.api.instances
                .restoreTrash(instance.id, ids)
                .then((count) => {
                  toast('success', `${count} mod${count === 1 ? '' : 's'} restored`)
                  return load(true)
                })
                .catch((failure) => toast('error', failure instanceof Error ? failure.message : 'Could not restore the mod'))
            }
          },
          'Mod deleted'
        )
      }
      for (const failure of result.failed) {
        const row = targets.find((entry) => entry.relPath === failure.relPath)
        toast('error', `${row?.name ?? failure.relPath}: ${failure.error}`)
      }
      // The watcher also reports the removal; reloading keeps counters exact.
      void load(true)
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Could not delete this mod')
    } finally {
      setDeleting(false)
    }
  }

  const toggleMany = async (enabled: boolean): Promise<void> => {
    const targets = rows.filter((row) => checked.has(row.relPath) && row.enabled !== enabled)
    for (const row of targets) await toggleMod(row, enabled)
  }

  const updateSingle = async (row: ModUpdateRow): Promise<void> => {
    setMenu(null)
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
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Could not update this mod')
    } finally {
      setUpdatingRow(null)
    }
  }

  // Delete key with a selection, unless the user is typing somewhere.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (event.key !== 'Delete' || !checked.size || pendingDelete) return
      event.preventDefault()
      void askDelete(rows.filter((row) => checked.has(row.relPath)))
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [checked, rows, pendingDelete])

  // Clicking anywhere closes the row menu.
  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    window.addEventListener('mousedown', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('resize', close)
    }
  }, [menu])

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
              ['local', `Local (${rows.filter((row) => row.status === 'local' || row.status === 'unknown').length})`]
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
        <div className="flex-1" />
        <Button variant="secondary" size="sm" disabled={!updateRows.length} onClick={() => onOpenManager?.('updates')}>
          <RefreshCw size={12} />
          {updateRows.length ? `Update all (${updateRows.length})` : 'All up to date'}
        </Button>
        <Button variant="primary" size="sm" onClick={() => onOpenManager?.('overview')}>
          <ShieldCheck size={12} /> Mod Manager
          <ModManagerBadge count={attention} />
        </Button>
      </div>

      {report?.warnings?.length ? (
        <div className="mx-4 mt-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.04] px-3 py-1.5 text-[10.5px] text-amber-100/70">
          {report.warnings[0]}
        </div>
      ) : null}

      <div className={cn(GRID, 'mx-3 rounded-lg px-3 py-2 text-[10px] uppercase tracking-wider text-neutral-600')}>
        <input
          type="checkbox"
          checked={visible.length > 0 && checked.size === visible.length}
          onChange={(event) => toggleAll(event.target.checked)}
          className="accent-[rgb(var(--accent))]"
          aria-label="Select every mod shown"
        />
        <span className="font-medium">Name</span>
        <span className="font-medium">Status</span>
        <span className="text-center font-medium">Active</span>
        <span className="text-right" aria-hidden />
      </div>

      <div ref={listRef} onScroll={virtual.onScroll} className="max-h-[54vh] min-h-[220px] overflow-y-auto">
        <div style={{ height: virtual.totalHeight, position: 'relative' }}>
          <div style={{ transform: `translateY(${virtual.paddingTop}px)` }}>
            {listItems.slice(virtual.start, virtual.end).map((item) => {
              if (item.kind === 'header') {
                return (
                  <div
                    key={item.key}
                    className="mx-3 flex items-center gap-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-neutral-500"
                    style={{ height: Math.round(ROW_HEIGHT * 0.55) }}
                  >
                    <span className="text-neutral-400">
                      {item.label} ({item.count})
                    </span>
                    <span className="h-px flex-1 bg-white/5" />
                  </div>
                )
              }
              const row = item.row
              const style = STATE_STYLE[row.status]
              const isChecked = checked.has(row.relPath)
              return (
                <div
                  key={row.relPath}
                  style={{ height: ROW_HEIGHT }}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setMenu({ row, x: event.clientX, y: event.clientY })
                  }}
                  className={cn(
                    GRID,
                    'mx-3 my-1 rounded-xl border px-3 transition-colors',
                    isChecked
                      ? 'border-accent/40 bg-accent/[0.07]'
                      : 'border-white/[0.06] bg-white/[0.015] hover:border-white/10 hover:bg-white/[0.035]'
                  )}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(event) => toggleChecked(row.relPath, event.target.checked)}
                    className="accent-[rgb(var(--accent))]"
                    aria-label={`Select ${row.name}`}
                  />
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ModIcon row={row} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-1.5">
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
                      </div>
                      <p className="truncate text-[10px] text-neutral-600">
                        {row.fileName} · {row.version ?? 'no version'}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {row.compatibility === 'incompatible' && <Badge color="red">Incompatible</Badge>}
                        {row.compatibility === 'unknown' && (
                          <span title={row.detail}>
                            <Badge color="neutral">Unverified</Badge>
                          </span>
                        )}
                        {pendingFiles.has(row.fileName) && (
                          <span title="Restart Minecraft to load this mod.">
                            <Badge color="yellow">Pending restart</Badge>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="min-w-0">
                    {row.status === 'update' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => onOpenManager?.('updates')}
                          className="flex min-w-0 items-center gap-1 truncate text-[10.5px] font-medium text-amber-300 hover:underline"
                          title="Review every update before downloading"
                        >
                          <RefreshCw size={10} className="shrink-0" />
                          <span className="truncate">
                            {row.currentVersion ?? 'installed'} → {row.latestVersion}
                          </span>
                        </button>
                        <button
                          onClick={() => void updateSingle(row)}
                          disabled={updatingRow === row.relPath}
                          className="rounded p-1 text-emerald-300 transition-colors hover:bg-white/5 disabled:opacity-40"
                          title={`Update ${row.name} now`}
                          aria-label={`Update ${row.name}`}
                        >
                          {updatingRow === row.relPath ? <RefreshCw size={11} className="animate-spin" /> : <Download size={11} />}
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
                  </div>
                  <div className="flex justify-center">
                    <Toggle checked={row.enabled} onChange={(value) => void toggleMod(row, value)} />
                  </div>
                  <div className="flex justify-end">
                    <button
                      onClick={() => void askDelete([row])}
                      className="rounded p-1.5 text-red-400/70 transition-colors hover:bg-red-500/10 hover:text-red-300"
                      title={`Delete ${row.name}`}
                      aria-label={`Delete ${row.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {visible.length === 0 && (
        <p className="py-10 text-center text-xs text-neutral-500">No mods match this search or filter.</p>
      )}

      {/* Floating action bar: the selection follows the list instead of sitting
          in a footer the user has to scroll to. */}
      <div className="pointer-events-none sticky bottom-0 z-10 flex justify-center px-3 pb-2 pt-3">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-ink-750/90 px-3 py-2 text-[10px] text-neutral-500 shadow-2xl backdrop-blur">
          {checked.size > 0 ? (
            <>
              <span className="font-medium text-neutral-200">{checked.size} selected</span>
              <Button size="xs" variant="secondary" onClick={() => void toggleMany(true)}>
                Enable
              </Button>
              <Button size="xs" variant="secondary" onClick={() => void toggleMany(false)}>
                Disable
              </Button>
              <Button
                size="xs"
                variant="danger"
                onClick={() => void askDelete(rows.filter((row) => checked.has(row.relPath)))}
              >
                <Trash2 size={10} /> Delete {checked.size}
              </Button>
              <button onClick={() => setChecked(new Set())} className="text-[10px] text-neutral-500 hover:text-white">
                Clear
              </button>
            </>
          ) : (
            <>
              <span className="tabular">
                {rows.length} mods · {updateRows.length} updates · checked {report ? formatDate(report.checkedAt) : '—'}
                {progress && (checking || loading) ? ` · checking ${progress.checked}/${progress.total}` : ''} · right-click a
                mod for actions
              </span>
            </>
          )}
        </div>
      </div>

      {menu && (
        <div
          className="fixed z-[60] w-52 overflow-hidden rounded-lg border border-white/10 bg-ink-750 py-1 shadow-2xl"
          style={{
            left: Math.min(menu.x, window.innerWidth - 220),
            top: Math.min(menu.y, window.innerHeight - 220)
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {menu.row.status === 'update' && (
            <button
              onClick={() => void updateSingle(menu.row)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-neutral-300 hover:bg-white/5 hover:text-white"
            >
              <Download size={12} /> Update to {menu.row.latestVersion}
            </button>
          )}
          <button
            onClick={() => {
              setMenu(null)
              void toggleMod(menu.row, !menu.row.enabled)
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-neutral-300 hover:bg-white/5 hover:text-white"
          >
            <Toggle checked={menu.row.enabled} onChange={() => undefined} /> {menu.row.enabled ? 'Disable' : 'Enable'}
          </button>
          <button
            onClick={() => {
              const row = menu.row
              setMenu(null)
              setInfo(row)
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-neutral-300 hover:bg-white/5 hover:text-white"
          >
            <CircleHelp size={12} /> View details
          </button>
          <button
            onClick={() => {
              const row = menu.row
              setMenu(null)
              void window.api.modtools.reveal(instance.id, row.relPath)
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-neutral-300 hover:bg-white/5 hover:text-white"
          >
            <FolderOpen size={12} /> Show in folder
          </button>
          <button
            onClick={() => {
              const row = menu.row
              setMenu(null)
              void navigator.clipboard
                .writeText(row.fileName)
                .then(() => toast('success', 'File name copied'))
                .catch(() => toast('error', 'Could not copy the file name'))
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-neutral-300 hover:bg-white/5 hover:text-white"
          >
            <Copy size={12} /> Copy file name
          </button>
          <div className="my-1 h-px bg-white/5" />
          <button
            onClick={() => {
              const row = menu.row
              setMenu(null)
              void askDelete([row])
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-red-300 hover:bg-red-500/10"
          >
            <Trash2 size={12} /> Delete mod
          </button>
        </div>
      )}

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => (deleting ? undefined : setPendingDelete(null))}
        title={pendingDelete && pendingDelete.length > 1 ? `Delete ${pendingDelete.length} mods` : 'Delete mod'}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPendingDelete(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void confirmDelete()} disabled={deleting}>
              {deleting ? <RefreshCw size={12} className="animate-spin" /> : <Trash2 size={12} />} Move to trash
            </Button>
          </div>
        }
      >
        {pendingDelete && (
          <div className="space-y-3 text-[11.5px] leading-relaxed text-neutral-400">
            <p>
              Delete{' '}
              <span className="font-medium text-neutral-100">
                {pendingDelete.length === 1 ? pendingDelete[0].name : `${pendingDelete.length} mods`}
              </span>
              ? Nothing is lost: the files move to this instance's trash and Undo brings them back.
            </p>
            {pendingDelete.length === 1 && dependentsLoading && <p className="text-neutral-500">Checking which mods need it…</p>}
            {pendingDelete.length === 1 && dependents && dependents.dependents.length > 0 && (
              <div className="rounded-lg border border-amber-400/25 bg-amber-500/[0.06] px-3 py-2 text-amber-100/80">
                <p className="flex items-center gap-1.5 font-medium text-amber-200">
                  <AlertTriangle size={12} />
                  {dependents.modName || pendingDelete[0].name} is required by {dependents.dependents.length} mod
                  {dependents.dependents.length === 1 ? '' : 's'}
                </p>
                <p className="mt-1 text-amber-100/70">{dependents.dependents.join(', ')}</p>
              </div>
            )}
            <p className="text-neutral-500">
              {instance.status === 'running'
                ? 'Minecraft is running: the file leaves the folder now and the change applies on the next restart.'
                : 'Fully closes Minecraft first if a file is locked.'}
            </p>
          </div>
        )}
      </Modal>

      {reportResult && reportResult.failed.length > 0 && (
        <p className="mx-4 mt-2 text-[10.5px] text-red-300">
          {reportResult.failed.length} mod(s) could not be updated: {reportResult.failed.map((entry) => entry.name ?? entry.fileName).join(', ')}
        </p>
      )}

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
                onClick={() =>
                  void window.api.app.openExternal(
                    info.provider === 'modrinth'
                      ? `https://modrinth.com/project/${info.projectId}`
                      : `https://www.curseforge.com/minecraft/mc-mods/${info.projectId}`
                  )
                }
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
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Active</dt><dd>{info.enabled ? 'Yes' : 'No (.jar.disabled)'}</dd></div>
            {info.modId && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Mod ID</dt><dd className="min-w-0 break-all">{info.modId}</dd></div>
            )}
          </dl>
        )}
      </Modal>
    </div>
  )
}
