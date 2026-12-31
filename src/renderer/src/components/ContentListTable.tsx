import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Boxes,
  CheckCircle2,
  CircleHelp,
  Download,
  FileText,
  FolderOpen,
  Loader2,
  Lock,
  Monitor,
  Package,
  RefreshCw,
  Search,
  Server,
  Trash2,
  UploadCloud
} from 'lucide-react'
import { useApp } from '../store'
import { Button, EmptyState, IconButton, Modal, Skeleton, Toggle } from './ui'
import { cn, formatBytes, formatDate } from '../lib/utils'
import { ENV_HINTS, ENV_LABELS } from '@shared/contentEnv'
import { isFabricApiIdentity, isFabricFamily } from '@shared/fabricApi'
import type {
  ContentApplyResult,
  ContentDependents,
  ContentMissingDependency,
  ContentType,
  ContentUpdateRow,
  Instance
} from '@shared/types'

/**
 * The installed-content table used by Mods, Resource Packs, Shaders and Data
 * Packs. One row per file, one source of truth (the folder), and every action
 * on the row itself:
 *
 *   checkbox · icon + name/file · action · author · env · active · delete
 *
 * "Update" downloads the newest build and really replaces the old file. A
 * failure is reported per row, never swallowed, and a file that is open in
 * Minecraft says so instead of leaving the folder half changed.
 */

const ROW_HEIGHT = 64
// The Environment column carries the icon and the label, so it gets a real
// width instead of the 50 px a bare glyph needed.
const GRID =
  'grid grid-cols-[24px_minmax(0,1fr)_124px_96px_118px_50px_34px] items-center gap-3'

const ICON_TONES = [
  'bg-accent/10',
  'bg-[#4ADE80]/10',
  'bg-[#F87171]/10',
  'bg-[#A7ACB8]/10',
  'bg-accent/10'
]

const TYPE_LABEL: Partial<Record<ContentType, string>> = {
  mod: 'mod',
  resourcepack: 'resource pack',
  shader: 'shader pack',
  datapack: 'data pack'
}

function normalize(value: string): string {
  return value.replace(/\\/g, '/').toLowerCase()
}

function RowIcon({ row, size = 44 }: { row: ContentUpdateRow; size?: number }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [row.iconUrl])
  const label = (row.name || row.fileName).trim().charAt(0).toUpperCase() || '?'
  const tone = ICON_TONES[(row.name.length + (row.projectId?.length ?? 0)) % ICON_TONES.length]
  return (
    <div
      className="shrink-0 overflow-hidden rounded-lg border border-[#242832] bg-[#1C1F26]"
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
          className={cn(
            'flex h-full w-full items-center justify-center font-semibold text-[#F4F5F7]/75',
            tone
          )}
          style={{ fontSize: Math.round(size * 0.4) }}
        >
          {label}
        </div>
      )}
    </div>
  )
}

/**
 * Icon plus label, never a bare question mark: every value has a word the
 * user can read and a tooltip that says what the word means and where it
 * came from.
 */
function EnvLabel({ row }: { row: ContentUpdateRow }): React.JSX.Element {
  const env = row.environment ?? 'unknown'
  const tone =
    env === 'client'
      ? 'text-[#A7ACB8]'
      : env === 'server'
        ? 'text-[#4ADE80]/85'
        : env === 'both'
          ? 'text-[#A7ACB8]'
          : 'text-[#8B909C]'
  const origin =
    row.environmentSource === 'jar'
      ? 'from the mod file'
      : row.environmentSource === 'provider'
        ? 'from the provider'
        : 'no environment info in the file'
  return (
    <span
      title={`${ENV_LABELS[env]} — ${ENV_HINTS[env]} (${origin})`}
      aria-label={`Environment: ${ENV_LABELS[env]}`}
      className={cn('flex animate-none items-center justify-center gap-1', tone)}
    >
      {env === 'client' && <Monitor size={12} className="shrink-0" />}
      {env === 'server' && <Server size={12} className="shrink-0" />}
      {env === 'both' && (
        <span className="flex shrink-0 items-center gap-0.5">
          <Monitor size={11} />
          <Server size={11} />
        </span>
      )}
      {env === 'unknown' && <CircleHelp size={11} className="shrink-0" />}
      <span className="truncate text-[9.5px] leading-tight">{ENV_LABELS[env]}</span>
    </span>
  )
}

function ActionCell({
  row,
  busy,
  disabled,
  onUpdate
}: {
  row: ContentUpdateRow
  busy: boolean
  disabled: boolean
  onUpdate: () => void
}): React.JSX.Element {
  if (row.status === 'update') {
    return (
      <button
        type="button"
        onClick={onUpdate}
        disabled={busy || disabled}
        title={row.detail}
        className={cn(
          'flex h-7 w-full items-center justify-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors',
          'border-[#323845] bg-[#1C1F26] text-[#F4F5F7] hover:border-accent/60 hover:bg-accent/10',
          'disabled:cursor-default disabled:opacity-60'
        )}
      >
        {busy ? (
          <Loader2 size={11} className="animate-spin" />
        ) : (
          <Download size={11} className="text-accent" />
        )}
        <span className="truncate">{busy ? 'Updating...' : 'Update'}</span>
      </button>
    )
  }
  if (row.status === 'checking') {
    return (
      <span className="flex items-center gap-1.5 text-[10.5px] text-[#8B909C]" title={row.detail}>
        <Loader2 size={11} className="animate-spin" /> Checking…
      </span>
    )
  }
  if (row.status === 'error') {
    return (
      <button
        type="button"
        onClick={onUpdate}
        disabled={disabled}
        title={row.detail}
        className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-[#F87171]/30 bg-[#F87171]/[0.06] px-2 text-[11px] font-medium text-[#F87171] hover:bg-[#F87171]/10 disabled:opacity-50"
      >
        <RefreshCw size={11} /> Retry
      </button>
    )
  }
  if (row.status === 'up-to-date') {
    return (
      <span
        title={row.detail}
        className="flex h-7 w-full cursor-default items-center justify-center gap-1.5 rounded-md border border-[#1C1F26] px-2 text-[10.5px] text-[#8B909C]"
      >
        <CheckCircle2 size={11} className="text-[#4ADE80]" /> Up to date
      </span>
    )
  }
  if (row.status === 'local') {
    return (
      <span title={row.detail} className="flex h-7 items-center justify-center text-[10px] text-[#8B909C]">
        Local
      </span>
    )
  }
  return (
    <span title={row.detail} className="flex h-7 items-center justify-center text-[10px] text-[#6B707C]">
      Unknown
    </span>
  )
}

export function ContentListTable({
  instance,
  type,
  onCountChange
}: {
  instance: Instance
  type: ContentType
  onCountChange?: (count: number) => void
}): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [rows, setRows] = useState<ContentUpdateRow[]>([])
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sortDir, setSortDir] = useState<1 | -1>(1)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState<Set<string>>(new Set())
  const [updatingAll, setUpdatingAll] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<ContentUpdateRow[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [dependents, setDependents] = useState<ContentDependents | null>(null)
  const [dependentsLoading, setDependentsLoading] = useState(false)
  const [info, setInfo] = useState<ContentUpdateRow | null>(null)
  // Required dependencies of the new builds, confirmed before installing.
  const [pendingDeps, setPendingDeps] = useState<ContentMissingDependency[] | null>(null)
  const [installingDeps, setInstallingDeps] = useState(false)
  // Duplicate review. Every hook lives here, above the early returns: a hook
  // below one of them changes the hook count between renders.
  const [duplicateReview, setDuplicateReview] = useState<
    Awaited<ReturnType<typeof window.api.content.reviewDuplicates>> | null
  >(null)
  const [duplicateBusy, setDuplicateBusy] = useState(false)
  const [duplicateError, setDuplicateError] = useState<string | null>(null)

  const mounted = useRef(true)
  // The newest answer wins: an older report never overwrites a fresher table.
  const loadSeq = useRef(0)
  // One download batch at a time: the backend already runs three at once.
  const busy = useRef(false)
  const countRef = useRef(onCountChange)
  countRef.current = onCountChange
  const label = TYPE_LABEL[type] ?? 'file'

  const load = useCallback(
    async (force: boolean, silent = false): Promise<void> => {
      const request = ++loadSeq.current
      setChecking(true)
      try {
        const report = await window.api.content.updates(instance.id, type, force)
        if (!mounted.current || request !== loadSeq.current) return
        setRows(report.rows)
        setCheckedAt(report.checkedAt)
        countRef.current?.(report.rows.length)
        setError(report.error ?? null)
        if (report.error) toast('error', report.error)
      } catch (failure) {
        if (!mounted.current || request !== loadSeq.current) return
        const message = failure instanceof Error ? failure.message : 'Could not check this folder'
        setError(message)
        toast('error', message)
      } finally {
        if (mounted.current && request === loadSeq.current) {
          setLoading(false)
          if (!silent) setChecking(false)
        }
      }
    },
    [instance.id, type, toast]
  )

  useEffect(() => {
    mounted.current = true
    setLoading(true)
    setRows([])
    setChecked(new Set())
    setCheckedAt(null)
    void load(false)
    return () => {
      mounted.current = false
    }
  }, [instance.id, type])

  // Rows streamed while the hashes and the providers are answered.
  useEffect(() => {
    return window.api.content.onUpdatesProgress((event) => {
      if (event.instanceId !== instance.id || event.type !== type) return
      setRows((current) => {
        // Only the ids already painted are replaced; a manual edit (toggle,
        // delete, update) is never undone by a slower stream.
        const byPath = new Map(event.rows.map((row) => [row.relPath, row]))
        return current.length
          ? current.map((row) => byPath.get(row.relPath) ?? row)
          : event.rows
      })
      setLoading(false)
    })
  }, [instance.id, type])

  useEffect(() => {
    return window.api.content.onApplyProgress((event) => {
      if (event.instanceId !== instance.id || event.type !== type) return
      setProgress({ done: event.index, total: event.total })
    })
  }, [instance.id, type])

  // A jar copied from Explorer, the game or another tool is re-checked once
  // the folder settles; the check is debounced so a download is not scanned
  // ten times while it is being written.
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = window.api.instances.onContentChange((event) => {
      if (event.instanceId !== instance.id || busy.current) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void loadRef.current(true)
      }, 900)
    })
    return () => {
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [instance.id, type])

  const updateRows = rows.filter((row) => row.status === 'update')
  const checkedRows = rows.filter((row) => checked.has(row.relPath))
  const checkedUpdates = checkedRows.filter((row) => row.status === 'update')

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    // A row keeps its place at the top while its update is running, so the list
    // never jumps under the cursor: it only moves once the operation is over.
    const pending = (row: ContentUpdateRow): boolean => row.status === 'update' || working.has(row.relPath)
    return rows
      .filter((row) =>
        term
          ? `${row.name} ${row.fileName} ${row.author ?? ''} ${row.projectId ?? ''}`
              .toLowerCase()
              .includes(term)
          : true
      )
      .sort((a, b) => {
        // Rows with an update come first; inside each group the column order
        // the user chose still rules.
        const group = Number(pending(b)) - Number(pending(a))
        return group !== 0 ? group : a.name.localeCompare(b.name) * sortDir
      })
  }, [rows, query, sortDir, working])

  /** Fabric API in a Fabric instance: never removable, never disableable. */
  const isRequiredRow = (row: ContentUpdateRow): boolean =>
    type === 'mod' &&
    isFabricFamily(instance.loader) &&
    isFabricApiIdentity({
      name: row.name,
      fileName: row.fileName,
      relPath: row.relPath,
      projectId: row.projectId,
      key: row.key
    })

  const toggleChecked = (relPath: string, value: boolean): void => {
    const row = rows.find((entry) => entry.relPath === relPath)
    if (row && isRequiredRow(row)) return
    setChecked((current) => {
      const next = new Set(current)
      if (value) next.add(relPath)
      else next.delete(relPath)
      return next
    })
  }

  const toggleAll = (value: boolean): void => {
    setChecked(
      value
        ? new Set(visible.filter((row) => !isRequiredRow(row)).map((row) => row.relPath))
        : new Set()
    )
  }

  /** Applies one result without reloading the table or losing the scroll. */
  const mergeResult = (result: ContentApplyResult): void => {
    const done = new Map(result.updated.map((entry) => [normalize(entry.previousRelPath), entry]))
    const failed = new Map(result.failed.map((entry) => [normalize(entry.relPath), entry]))
    setRows((current) =>
      current.map((row) => {
        const updated = done.get(normalize(row.relPath))
        if (updated) {
          return {
            ...row,
            relPath: updated.relPath,
            fileName: updated.fileName,
            name: updated.name,
            version: updated.version ?? row.latestVersion ?? row.version,
            status: 'up-to-date' as const,
            detail: 'Updated just now.',
            downloadUrl: undefined,
            sha1: undefined,
            latestFileName: undefined
          }
        }
        const failure = failed.get(normalize(row.relPath))
        if (failure) return { ...row, status: 'error' as const, detail: failure.error }
        return row
      })
    )
    setChecked((current) => {
      const next = new Set<string>()
      for (const key of current) {
        const updated = done.get(normalize(key))
        if (updated) next.add(updated.relPath)
        else if (!failed.has(normalize(key))) next.add(key)
      }
      return next
    })
  }

  const runUpdates = async (targets: ContentUpdateRow[]): Promise<void> => {
    const paths = targets.filter((row) => row.status === 'update').map((row) => row.relPath)
    if (!paths.length || busy.current) return
    busy.current = true
    setUpdatingAll(true)
    setProgress({ done: 0, total: paths.length })
    const workingPaths = new Set(paths)
    setWorking((current) => new Set([...current, ...workingPaths]))
    try {
      const result = await window.api.content.applyUpdates(instance.id, type, paths)
      mergeResult(result)
      if (result.updated.length) {
        toast(
          result.failed.length ? 'error' : 'success',
          `${result.updated.length} ${label}${result.updated.length === 1 ? '' : 's'} updated` +
            (result.failed.length ? ` · ${result.failed.length} failed` : ''),
          undefined,
          'Updates'
        )
      }
      for (const failure of result.failed.slice(0, 6)) {
        toast('error', `${failure.name}: ${failure.error}`)
      }
      // Never install anything silently: the user confirms first.
      if (result.missing.length) setPendingDeps(result.missing)
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The update could not be applied'
      setError(message)
      toast('error', message)
    } finally {
      busy.current = false
      setUpdatingAll(false)
      setProgress(null)
      setWorking((current) => {
        const next = new Set(current)
        for (const path of workingPaths) next.delete(path)
        return next
      })
    }
  }

  const installDeps = async (): Promise<void> => {
    if (!pendingDeps) return
    setInstallingDeps(true)
    try {
      const result = await window.api.content.installDependencies(
        instance.id,
        pendingDeps.map((entry) => entry.modId)
      )
      if (result.installed.length) {
        toast(
          'success',
          `${result.installed.length} dependenc${result.installed.length === 1 ? 'y' : 'ies'} installed`,
          undefined,
          'Dependencies'
        )
      }
      for (const failure of result.failed.slice(0, 6)) {
        toast('error', `${failure.modId}: ${failure.error}`)
      }
      setPendingDeps(null)
      await load(true)
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'The dependencies could not be installed')
    } finally {
      setInstallingDeps(false)
    }
  }

  const toggleRow = async (row: ContentUpdateRow, enabled: boolean): Promise<void> => {
    // Optimistic, with the real answer written back: a locked file used to
    // leave the switch flipped while nothing changed on disk.
    setRows((current) =>
      current.map((entry) =>
        entry.relPath === row.relPath
          ? {
              ...entry,
              enabled,
              relPath: entry.relPath.replace(/\.disabled$/i, '') + (enabled ? '' : '.disabled'),
              fileName: entry.fileName.replace(/\.disabled$/i, '') + (enabled ? '' : '.disabled')
            }
          : entry
      )
    )
    try {
      await window.api.content.setEnabled(instance.id, type, row.relPath, enabled)
    } catch (failure) {
      setRows((current) =>
        current.map((entry) =>
          normalize(entry.relPath) === normalize(row.relPath)
            ? { ...entry, enabled: row.enabled, relPath: row.relPath, fileName: row.fileName }
            : entry
        )
      )
      toast('error', failure instanceof Error ? failure.message : 'Could not toggle this file')
    }
  }

  const toggleMany = async (enabled: boolean): Promise<void> => {
    const targets = checkedRows.filter((row) => row.enabled !== enabled && !isRequiredRow(row))
    for (const row of targets) await toggleRow(row, enabled)
  }

  const askDelete = (allTargets: ContentUpdateRow[]): void => {
    const targets = allTargets.filter((row) => !isRequiredRow(row))
    if (!targets.length) {
      if (allTargets.length) toast('info', 'Fabric API is required for Fabric and cannot be removed.')
      return
    }
    setPendingDelete(targets)
    setDependents(null)
    if (type === 'mod' && targets.length === 1) {
      setDependentsLoading(true)
      window.api.content
        .dependents(instance.id, type, targets[0].relPath)
        .then((result) => setDependents(result.dependents.length ? result : null))
        .catch(() => setDependents(null))
        .finally(() => setDependentsLoading(false))
    }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete) return
    const targets = pendingDelete
    setDeleting(true)
    try {
      const trashed = await window.api.instances.deleteContents(
        instance.id,
        targets.map((row) => row.relPath)
      )
      const gone = new Set(targets.map((row) => normalize(row.relPath)))
      setRows((current) => current.filter((row) => !gone.has(normalize(row.relPath))))
      setChecked((current) => new Set([...current].filter((key) => !gone.has(normalize(key)))))
      countRef.current?.(Math.max(0, rows.length - targets.length))
      setPendingDelete(null)
      const ids = trashed.map((entry) => entry.id)
      const name = targets.length === 1 ? targets[0].name : `${targets.length} files`
      toast(
        'success',
        `${name} moved to the instance trash.`,
        ids.length
          ? {
              label: 'Undo',
              run: () => {
                void window.api.instances
                  .restoreTrash(instance.id, ids)
                  .then((count) => {
                    toast('success', `${count} file${count === 1 ? '' : 's'} restored`)
                    return load(true)
                  })
                  .catch((failure) =>
                    toast('error', failure instanceof Error ? failure.message : 'Could not restore the file')
                  )
              }
            }
          : undefined,
        'Deleted'
      )
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Could not delete this file')
    } finally {
      setDeleting(false)
    }
  }

  if (loading && !rows.length) {
    return (
      <div className="space-y-2 p-4">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-14" />
        ))}
      </div>
    )
  }

  const reviewDuplicates = async (): Promise<void> => {
    setDuplicateBusy(true)
    setDuplicateError(null)
    try {
      setDuplicateReview(await window.api.content.reviewDuplicates(instance.id))
    } catch (error) {
      setDuplicateError(error instanceof Error ? error.message : 'Could not scan the folder')
    } finally {
      setDuplicateBusy(false)
    }
  }

  const removeDuplicates = async (): Promise<void> => {
    if (!duplicateReview) return
    setDuplicateBusy(true)
    try {
      await window.api.content.removeDuplicates(
        instance.id,
        duplicateReview.plan.remove.map((entry) => entry.relPath)
      )
      setDuplicateReview(null)
      await load(true)
    } catch (error) {
      setDuplicateError(error instanceof Error ? error.message : 'Could not move the duplicates')
    } finally {
      setDuplicateBusy(false)
    }
  }

  if (!rows.length) {
    return (
      <div>
        <div className="flex flex-wrap items-center gap-2 border-b border-[#242832] px-4 py-2.5">
          <div className="flex-1" />
          <IconButton
            onClick={() => void load(true)}
            title="Check the folder and the providers again"
            aria-label="Check for updates"
          >
            <RefreshCw size={14} className={checking ? 'animate-spin' : ''} />
          </IconButton>
        </div>
        {error ? (
          <EmptyState
            icon={<AlertTriangle size={26} />}
            title="Could not read the folder"
            description={`${error} The files are still on disk; retry the check.`}
            action={
              <Button variant="secondary" size="sm" onClick={() => void load(true)} disabled={checking}>
                <RefreshCw size={12} /> Retry
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Package size={26} />}
            title={`No ${TYPE_LABEL[type] ?? 'files'} installed`}
            description="Use Add Content to browse CurseForge and Modrinth. Files copied into the folder appear here too."
          />
        )}
      </div>
    )
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8B909C]"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search installed ${TYPE_LABEL[type] ?? 'files'}`}
            className="h-11 w-full rounded-[14px] border border-[#242832] bg-[#12151B] pl-11 pr-4 text-[14px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-[#F2C14E]"
          />
        </div>
        <IconButton
          onClick={() => void load(true)}
          disabled={checking}
          title="Check the folder and the providers again"
          aria-label="Check for updates"
          className="h-11 w-11 rounded-[12px] border border-[#242832]"
        >
          <RefreshCw size={15} className={checking ? 'animate-spin' : ''} />
        </IconButton>
        {type === 'mod' && (
          <Button
            variant="secondary"
           
            disabled={duplicateBusy}
            onClick={() => void reviewDuplicates()}
            title="Find the same mod installed twice. Only an exact mod id counts."
          >
            Review duplicates
          </Button>
        )}
        <Button
          variant="secondary"
         
          disabled={!updateRows.length || updatingAll}
          onClick={() => void runUpdates(updateRows)}
          title={
            updateRows.length
              ? `Replace the ${updateRows.length} file${updateRows.length === 1 ? '' : 's'} that have a newer build`
              : 'Every file is up to date'
          }
        >
          <UploadCloud size={12} className={updatingAll ? 'animate-pulse' : ''} />
          Update all
          {updateRows.length > 0 && (
            <span className="rounded bg-accent/20 px-1.5 text-[10px] font-semibold text-accent">
              {updateRows.length}
            </span>
          )}
        </Button>
      </div>

      {duplicateReview && (
        <Modal
          open
          onClose={() => (duplicateBusy ? undefined : setDuplicateReview(null))}
          title="Review duplicates"
          subtitle="Only files that declare the same exact mod id or project id are listed."
          footer={
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10.5px] text-[#8B909C]">
                {duplicateReview.plan.remove.length} file(s) will move to a backup folder.
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setDuplicateReview(null)} disabled={duplicateBusy}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void removeDuplicates()}
                  disabled={duplicateBusy || duplicateReview.plan.remove.length === 0}
                >
                  {duplicateBusy ? 'Moving...' : `Move ${duplicateReview.plan.remove.length} file(s)`}
                </Button>
              </div>
            </div>
          }
        >
          <div className="space-y-2 text-[11.5px] text-[#A7ACB8]">
            <p className="text-[#8B909C]">
              {duplicateReview.scanned} mods scanned.
              {duplicateError ? ` ${duplicateError}` : ''}
            </p>
            {duplicateReview.plan.groups.length === 0 ? (
              <p>No duplicates found.</p>
            ) : (
              duplicateReview.plan.groups.map((group) => (
                <div key={`${group.reason}:${group.modId ?? group.projectId}`} className="rounded-lg border border-[#242832] bg-[#12151B] p-2.5">
                  <p className="text-[11px] font-semibold text-[#F4F5F7]">
                    {group.keep.name ?? group.modId ?? group.projectId}
                    {group.keep.version ? ` ${group.keep.version}` : ''}
                  </p>
                  <p className="text-[10px] text-[#4ADE80]/90">Keep {group.keep.relPath}</p>
                  {group.remove.map((entry) => (
                    <p key={entry.relPath} className="text-[10px] text-accent/90">
                      Move {entry.relPath}
                      {entry.version ? ` (${entry.version})` : ''}
                    </p>
                  ))}
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      <div className="flex flex-wrap items-center gap-2 px-4 pb-1.5 text-[10px] text-[#6B707C]">
        <span>
          {rows.length} installed · {updateRows.length} update{updateRows.length === 1 ? '' : 's'} · last check{' '}
          {checkedAt ? formatDate(checkedAt) : '—'}
        </span>
        {progress && (
          <span className="flex items-center gap-1 text-accent">
            <Loader2 size={10} className="animate-spin" /> Updating {progress.done}/{progress.total}...
          </span>
        )}
        <div className="flex-1" />
        {error && (
          <span className="flex items-center gap-1 text-accent" title={error}>
            <AlertTriangle size={10} /> {error}
          </span>
        )}
      </div>

      {checked.size > 0 && (
        <div className="mx-4 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-accent/[0.06] px-3 py-1.5">
          <span className="text-[11px] font-medium text-[#F4F5F7]">{checked.size} selected</span>
          {checkedUpdates.length > 0 && (
            <Button
              size="xs"
              variant="secondary"
              disabled={updatingAll}
              onClick={() => void runUpdates(checkedUpdates)}
            >
              <Download size={10} /> Update selected ({checkedUpdates.length})
            </Button>
          )}
          <Button size="xs" variant="secondary" onClick={() => void toggleMany(false)}>
            Disable
          </Button>
          <Button size="xs" variant="secondary" onClick={() => void toggleMany(true)}>
            Enable
          </Button>
          <Button size="xs" variant="danger" onClick={() => askDelete(checkedRows)}>
            <Trash2 size={10} /> Delete {checked.size}
          </Button>
          <button
            onClick={() => setChecked(new Set())}
            className="text-[10px] text-[#8B909C] hover:text-[#F4F5F7]"
          >
            Clear
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div
            className={cn(
              GRID,
              'border-b border-[#242832] px-4 py-2 text-[10px] uppercase tracking-wider text-[#6B707C]'
            )}
          >
            <input
              type="checkbox"
              checked={
                visible.filter((row) => !isRequiredRow(row)).length > 0 &&
                visible.filter((row) => !isRequiredRow(row)).every((row) => checked.has(row.relPath))
              }
              onChange={(event) => toggleAll(event.target.checked)}
              className="accent-[rgb(var(--accent))]"
              aria-label="Select every file shown"
            />
            <button
              onClick={() => setSortDir((current) => (current === 1 ? -1 : 1))}
              className="flex items-center gap-1 text-left font-medium hover:text-[#F4F5F7]"
              title={`Sorted by name ${sortDir === 1 ? 'A→Z' : 'Z→A'}`}
            >
              Name
              {sortDir === 1 ? <ArrowUp size={10} /> : <ArrowDown size={10} />}
            </button>
            <span className="font-medium">Action</span>
            <span className="font-medium">Author</span>
            <span
              className="text-center font-medium"
              title="Where the mod has to be installed: client, server or both"
            >
              Environment
            </span>
            <span className="text-center font-medium">Active</span>
            <span aria-hidden />
          </div>

          {visible.map((row) => {
            const isChecked = checked.has(row.relPath)
            const isWorking = working.has(row.relPath)
            const required = isRequiredRow(row)
            return (
              <div
                key={row.relPath}
                style={{ height: ROW_HEIGHT }}
                className={cn(
                  GRID,
                  'mb-2 rounded-[14px] border px-[18px] transition-colors',
                  isChecked
                    ? 'border-[#F2C14E]/60 bg-[#F2C14E]/[0.06]'
                    : 'border-[#242832] bg-[#12151B] hover:border-[#323845]'
                )}
              >
                {required ? (
                  <span
                    title="Fabric API is required for Fabric and cannot be removed or disabled"
                    aria-label="Required by Fabric"
                    className="flex h-6 w-6 items-center justify-center text-accent"
                  >
                    <Lock size={13} />
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(event) => toggleChecked(row.relPath, event.target.checked)}
                    className="accent-[rgb(var(--accent))]"
                    aria-label={`Select ${row.name}`}
                  />
                )}
                <div className="flex min-w-0 items-center gap-2.5">
                  <RowIcon row={row} />
                  <div className="min-w-0">
                    <button
                      onClick={() => setInfo(row)}
                      title="View file details"
                      className={cn(
                        'block max-w-full truncate text-left text-[12px] font-semibold hover:text-accent hover:underline',
                        row.enabled ? 'text-[#F4F5F7]' : 'text-[#8B909C] line-through'
                      )}
                    >
                      {row.name}
                    </button>
                    <p className="flex items-center gap-1.5 truncate text-[10px] text-[#6B707C]" title={row.fileName}>
                      {row.fileName}
                      {required && (
                        <span className="flex shrink-0 items-center gap-1 rounded border border-accent/25 bg-accent/10 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-accent">
                          <Lock size={9} /> Required
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <ActionCell
                  row={row}
                  busy={isWorking}
                  disabled={updatingAll || isWorking}
                  onUpdate={() => (row.status === 'error' ? void load(true) : void runUpdates([row]))}
                />
                <span className="truncate text-[11px] text-[#A7ACB8]" title={row.author}>
                  {row.author ?? '—'}
                </span>
                <EnvLabel row={row} />
                <div className="flex justify-center">
                  {required ? (
                    <span
                      className="flex items-center gap-1 text-[10px] font-medium text-accent"
                      title="Fabric API is required for Fabric and cannot be disabled"
                    >
                      <Lock size={11} /> On
                    </span>
                  ) : (
                    <Toggle checked={row.enabled} onChange={(value) => void toggleRow(row, value)} />
                  )}
                </div>
                <div className="flex justify-center">
                  {required ? (
                    <span className="p-1 text-[#6B707C]" title="Fabric API cannot be removed" aria-hidden="true">
                      <Lock size={13} />
                    </span>
                  ) : (
                    <button
                      onClick={() => askDelete([row])}
                      className="rounded p-1 text-[#6B707C] transition-colors hover:bg-[#F87171]/10 hover:text-[#F87171]"
                      title={`Delete ${row.name}`}
                      aria-label={`Delete ${row.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}

          {visible.length === 0 && (
            <p className="py-10 text-center text-xs text-[#8B909C]">
              No files match this search.
            </p>
          )}
        </div>
      </div>

      <Modal
        open={Boolean(pendingDeps)}
        onClose={() => (installingDeps ? undefined : setPendingDeps(null))}
        title="Missing dependencies"
        subtitle="The updated mods need these to run"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={installingDeps} onClick={() => setPendingDeps(null)}>
              Not now
            </Button>
            <Button variant="primary" size="sm" disabled={installingDeps} onClick={() => void installDeps()}>
              {installingDeps ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
              Install {pendingDeps?.length ?? 0}
            </Button>
          </div>
        }
      >
        {pendingDeps && (
          <div className="space-y-3 text-[11.5px] leading-relaxed text-[#A7ACB8]">
            <p>
              These required mods are not installed. Install the newest compatible build now? Nothing is
              installed unless you confirm.
            </p>
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {pendingDeps.map((entry) => (
                <li
                  key={entry.modId}
                  className="flex items-center gap-2 rounded-lg border border-[#242832] bg-[#12151B] px-3 py-2"
                >
                  <Boxes size={12} className="shrink-0 text-[#8B909C]" />
                  <span className="min-w-0 flex-1 truncate font-medium text-[#F4F5F7]">{entry.modId}</span>
                  <span className="shrink-0 text-[10px] text-[#6B707C]">
                    required by {entry.requiredBy.join(', ')}
                  </span>
                </li>
              ))}
            </ul>
            <p className="flex items-start gap-1.5 text-[10.5px] text-accent/70">
              <AlertTriangle size={11} className="mt-0.5 shrink-0" />
              A dependency is installed for this Minecraft version and loader; anything else is reported.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => (deleting ? undefined : setPendingDelete(null))}
        title={pendingDelete && pendingDelete.length > 1 ? `Delete ${pendingDelete.length} files` : 'Delete file'}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={deleting} onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Move to trash
            </Button>
          </div>
        }
      >
        {pendingDelete && (
          <div className="space-y-3 text-[11.5px] leading-relaxed text-[#A7ACB8]">
            <p>
              Delete{' '}
              <span className="font-medium text-[#F4F5F7]">
                {pendingDelete.length === 1 ? pendingDelete[0].name : `${pendingDelete.length} files`}
              </span>
              ? Nothing is lost: the file moves to this instance's trash and Undo brings it back.
            </p>
            {dependentsLoading && <p className="text-[#8B909C]">Checking which mods need it…</p>}
            {dependents && (
              <div className="rounded-lg border border-accent/25 bg-accent/[0.06] px-3 py-2 text-[#F4F5F7]/80">
                <p className="flex items-center gap-1.5 font-medium text-accent">
                  <AlertTriangle size={12} />
                  {dependents.modName} is required by {dependents.dependents.length} mod
                  {dependents.dependents.length === 1 ? '' : 's'}
                </p>
                <p className="mt-1">{dependents.dependents.join(', ')}</p>
              </div>
            )}
            <p className="text-[#8B909C]">
              {instance.status === 'running'
                ? 'Minecraft is running: the change applies on the next restart.'
                : 'The file leaves the folder now and can be restored from the trash.'}
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(info)}
        onClose={() => setInfo(null)}
        title={info?.name ?? 'File details'}
        subtitle={info ? `${info.fileName} · ${instance.name}` : undefined}
        size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {info && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void window.api.content.reveal(instance.id, type, info.relPath)}
              >
                <FolderOpen size={12} /> Show in folder
              </Button>
            )}
            {info?.provider && info.projectId && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void window.api.app.openExternal(
                    info.provider === 'modrinth'
                      ? `https://modrinth.com/project/${info.projectId}`
                      : `https://www.curseforge.com/minecraft/${type === 'mod' ? 'mc-mods' : type === 'shader' ? 'shaders' : type === 'datapack' ? 'data-packs' : 'texture-packs'}/${info.projectId}`
                  )
                }
              >
                Open project page
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setInfo(null)}>
              Close
            </Button>
          </div>
        }
      >
        {info && (
          <dl className="space-y-1.5 text-[11px] text-[#A7ACB8]">
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-[#6B707C]">File</dt>
              <dd className="min-w-0 break-all">{info.fileName}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-[#6B707C]">Version</dt>
              <dd>{info.version ?? info.latestVersion ?? 'Unknown'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-[#6B707C]">Status</dt>
              <dd className="flex items-center gap-1.5">
                {info.status === 'update' ? <RefreshCw size={10} className="text-accent" /> : <CheckCircle2 size={10} className="text-[#4ADE80]" />}
                {info.status === 'update' ? `Update to ${info.latestVersion}` : 'Up to date'}
              </dd>
            </div>
            {info.author && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[#6B707C]">Author</dt>
                <dd>{info.author}</dd>
              </div>
            )}
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-[#6B707C]">Active</dt>
              <dd>{info.enabled ? 'Yes' : `No (${info.fileName})`}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-[#6B707C]">Environment</dt>
              <dd>
                {ENV_LABELS[info.environment ?? 'unknown']}
                <span className="text-[#6B707C]">
                  {info.environmentSource === 'jar'
                    ? ' — from the mod file'
                    : info.environmentSource === 'provider'
                      ? ' — from the provider'
                      : ' — no info in the file'}
                </span>
              </dd>
            </div>
            {info.size !== undefined && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[#6B707C]">Download size</dt>
                <dd>{formatBytes(info.size)}</dd>
              </div>
            )}
            {info.provider && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[#6B707C]">Provider</dt>
                <dd className="capitalize">{info.provider}</dd>
              </div>
            )}
            {info.detail && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-[#6B707C]">Detail</dt>
                <dd className="min-w-0 break-words">{info.detail}</dd>
              </div>
            )}
            {!info.provider && (
              <p className="flex items-center gap-1.5 pt-1 text-[10px] text-[#6B707C]">
                <FileText size={10} /> Local file: installed outside CurseForge or Modrinth, so there is no update source.
              </p>
            )}
          </dl>
        )}
      </Modal>
    </div>
  )
}
