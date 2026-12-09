import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Trash2
} from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, Modal, Segmented, Select, Spinner } from '../../components/ui'
import { cn, formatBytes, timeAgo } from '../../lib/utils'
import { categoryColor, STORAGE_CATEGORIES } from '@shared/storageModel'
import { Note, Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { StorageEntry, StorageProgress, StorageScan } from '@shared/types'

type SortMode = 'size' | 'name' | 'modified'
type Scope = 'instances' | 'all'

function progressText(progress: StorageProgress): string {
  const total = progress.total
  if (!total) return progress.label
  return `${progress.label} ${Math.min(progress.current, total)}/${total}`
}

export function StorageSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [scan, setScan] = useState<StorageScan | null>(null)
  const [progress, setProgress] = useState<StorageProgress | null>(null)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<Scope>('instances')
  const [sort, setSort] = useState<SortMode>('size')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [cleanOpen, setCleanOpen] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [selected, setSelected] = useState<string[]>([])

  const runScan = async (): Promise<void> => {
    setScanning(true)
    setError(null)
    try {
      const result = await window.api.storage.scan()
      setScan(result)
      setSelected(result.entries.filter((entry) => entry.cleanable).map((entry) => entry.id))
      if (result.issues.length) {
        toast('info', `${result.issues.length} folder(s) could not be read. The rest of the scan is complete.`)
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The disk scan failed.'
      // A cancelled scan is not an error worth a red banner.
      if (!/cancel/i.test(message)) setError(message)
    } finally {
      setScanning(false)
      setProgress(null)
    }
  }

  useEffect(() => {
    let disposed = false
    window.api.storage
      .cached()
      .then((cached) => {
        if (disposed) return
        if (cached) {
          setScan(cached)
          setSelected(cached.entries.filter((entry) => entry.cleanable).map((entry) => entry.id))
        } else {
          void runScan()
        }
      })
      .catch(() => {
        if (!disposed) void runScan()
      })
    const unsubscribe = window.api.storage.onProgress((next) => {
      if (!disposed) setProgress(next)
    })
    return () => {
      disposed = true
      unsubscribe()
    }
    // The first scan runs once, when the section opens.
  }, [])

  const entries = useMemo(() => {
    if (!scan) return []
    const list = scan.entries.filter((entry) =>
      scope === 'all' ? entry.bytes > 0 : entry.category === 'instances' || entry.category === 'trash'
    )
    return [...list].sort((a, b) => {
      if (sort === 'name') return a.label.localeCompare(b.label)
      if (sort === 'modified') return (b.lastModified ?? 0) - (a.lastModified ?? 0)
      return b.bytes - a.bytes
    })
  }, [scan, scope, sort])

  const cleanable = useMemo(() => (scan ? scan.entries.filter((entry) => entry.cleanable) : []), [scan])
  const selectedBytes = cleanable
    .filter((entry) => selected.includes(entry.id))
    .reduce((total, entry) => total + entry.bytes, 0)

  const toggleSelected = (id: string): void =>
    setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]))

  const clean = async (): Promise<void> => {
    setCleaning(true)
    try {
      const result = await window.api.storage.clean(selected)
      setCleanOpen(false)
      if (result.failed.length) {
        toast('info', `Freed ${formatBytes(result.freedBytes)}. ${result.failed.length} folder(s) were in use.`)
      } else {
        toast('success', `Freed ${formatBytes(result.freedBytes)}`)
      }
      await runScan()
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Nothing could be cleaned.')
    } finally {
      setCleaning(false)
    }
  }

  const barTotal = scan?.totalBytes ?? 0
  const segments = (scan?.categories ?? []).filter((category) => category.bytes > 0)

  return (
    <>
      <SectionHeader
        title="Storage"
        subtitle="Where the disk space goes, measured in the background so the launcher stays responsive."
      />

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/[0.06] p-3 text-[11px] leading-relaxed text-red-200">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">The disk could not be measured.</p>
            <p className="mt-0.5 text-neutral-400">{error}</p>
          </div>
        </div>
      )}

      <Panel
        id="storage-summary"
        title="Disk usage"
        onReset={() => {
          setScope('instances')
          setSort('size')
        }}
      >
        <div className="flex flex-wrap items-end justify-between gap-3 pt-3">
          <div>
            <p className="tabular font-display text-[26px] font-semibold leading-none text-neutral-50">
              {scan ? formatBytes(barTotal) : '—'}
            </p>
            <p className="mt-1 text-[10.5px] text-neutral-600">
              {scan
                ? `Scanned ${timeAgo(scan.scannedAt)} · ${(scan.durationMs / 1000).toFixed(1)}s${
                    scan.freeBytes ? ` · ${formatBytes(scan.freeBytes)} free on this drive` : ''
                  }`
                : 'Not measured yet'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {scanning && <Spinner size={13} />}
            <Button variant="secondary" size="sm" onClick={() => void runScan()} disabled={scanning} id="storage-scan">
              <RefreshCw size={12} /> {scan ? 'Scan again' : 'Scan now'}
            </Button>
            {scanning && (
              <Button variant="ghost" size="sm" onClick={() => void window.api.storage.cancel()}>
                Cancel
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.04]">
            {segments.map((category) => (
              <div
                key={category.id}
                className="h-full transition-[width] duration-300"
                style={{
                  width: `${Math.max(0.5, (category.bytes / Math.max(1, barTotal)) * 100)}%`,
                  background: categoryColor(category.id)
                }}
                title={`${category.label}: ${formatBytes(category.bytes)}`}
              />
            ))}
          </div>
          {scanning && progress && (
            <p className="mt-2 text-[10.5px] text-accent/80">{progressText(progress)}</p>
          )}
          {!scanning && !scan && <p className="mt-2 text-[10.5px] text-neutral-600">Run a scan to see the breakdown.</p>}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
          {STORAGE_CATEGORIES.map((category) => {
            const value = scan?.categories.find((entry) => entry.id === category.id)?.bytes ?? 0
            return (
              <div key={category.id} className="flex items-center gap-2 text-[10.5px]">
                <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: category.color }} />
                <span className="min-w-0 flex-1 truncate text-neutral-500">{category.label}</span>
                <span className="tabular text-neutral-400">{value ? formatBytes(value) : '—'}</span>
              </div>
            )
          })}
        </div>

        {scan?.cloudWarning && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-500/[0.06] p-2.5 text-[10.5px] leading-relaxed text-amber-200">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            {scan.cloudWarning}
          </div>
        )}
      </Panel>

      <Panel
        id="storage-instances"
        title={scope === 'instances' ? 'Instances by size' : 'Every measured folder'}
        description="Expand a row to see its path and open it in Explorer."
      >
        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <Segmented
            size="sm"
            value={scope}
            onChange={(value) => setScope(value)}
            options={[
              { value: 'instances', label: 'Instances' },
              { value: 'all', label: 'All folders' }
            ]}
          />
          <Select
            className="h-8 w-[150px] text-[11px]"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortMode)}
            aria-label="Sort folders"
          >
            <option value="size">Largest first</option>
            <option value="name">Name</option>
            <option value="modified">Recently changed</option>
          </Select>
        </div>

        <div className="overflow-hidden rounded-lg border border-white/[0.05]">
          {entries.length === 0 && (
            <p className="px-3 py-6 text-center text-[11px] text-neutral-600">
              {scan ? 'Nothing measured in this view.' : 'Scan the disk to list your folders.'}
            </p>
          )}
          {entries.map((entry) => (
            <StorageRow
              key={entry.id}
              entry={entry}
              open={expanded === entry.id}
              onToggle={() => setExpanded(expanded === entry.id ? null : entry.id)}
            />
          ))}
        </div>
      </Panel>

      <Panel
        id="storage-clean"
        title="Clean up"
        description="Caches, logs and trash can be emptied. Instance files are never touched here."
      >
        <Row
          title="Free up space"
          description={
            scan
              ? `${formatBytes(scan.cleanableBytes)} can be removed without touching a single instance.`
              : 'Scan the disk to see what can be removed.'
          }
        >
          <Button variant="primary" size="sm" onClick={() => setCleanOpen(true)} disabled={!scan || !cleanable.length}>
            <Trash2 size={12} /> Clean up
          </Button>
        </Row>
        <Row
          id="storage-backups-keep"
          title="Backups to keep"
          description="World backups beyond this count are removed automatically."
          onReset={() => reset('maxBackups')}
        >
          <Select
            className="h-8 w-[84px] text-[11px]"
            value={String(settings.maxBackups)}
            onChange={(event) => patch({ maxBackups: Number(event.target.value) })}
            aria-label="Backups to keep"
          >
            {[1, 3, 5, 10, 20].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </Select>
        </Row>
      </Panel>

      <Panel id="storage-locations" title="Locations">
        <div className="space-y-1.5 py-2">
          {(scan?.locations ?? []).map((location) => (
            <div key={location.label} className="flex items-center gap-2 text-[10.5px]">
              <span className="w-20 shrink-0 text-neutral-600">{location.label}</span>
              <span className={cn('min-w-0 flex-1 truncate', location.exists ? 'text-neutral-400' : 'text-neutral-700')}>
                {location.path}
              </span>
              {!location.exists && <Badge color="neutral">Missing</Badge>}
              <button
                onClick={() => void window.api.app.openPath('folder', location.path)}
                className="rounded p-1 text-neutral-600 transition-colors hover:text-accent"
                aria-label={`Open ${location.label}`}
                disabled={!location.exists}
              >
                <FolderOpen size={12} />
              </button>
            </div>
          ))}
          {!scan && <p className="text-[11px] text-neutral-600">Locations appear after the first scan.</p>}
        </div>
        <Note>
          Moving the instances or cache folder is done in Content &amp; downloads. A folder inside OneDrive is scanned
          more slowly and can report locked files.
        </Note>
      </Panel>

      <Modal
        open={cleanOpen}
        onClose={() => setCleanOpen(false)}
        title="Clean up"
        subtitle={`Free up ${formatBytes(selectedBytes)}`}
        size="md"
      >
        <div className="space-y-3">
          <p className="text-[11.5px] leading-relaxed text-neutral-400">
            These folders are emptied. Modpacks, worlds and screenshots are not part of the list.
          </p>
          <div className="overflow-hidden rounded-lg border border-white/[0.06]">
            {cleanable.map((entry) => (
              <label
                key={entry.id}
                className="flex cursor-pointer items-start gap-2 border-b border-white/[0.04] px-3 py-2.5 last:border-0 hover:bg-white/[0.02]"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(entry.id)}
                  onChange={() => toggleSelected(entry.id)}
                  className="mt-0.5 accent-[rgb(var(--accent))]"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11.5px] text-neutral-200">{entry.label}</span>
                    <span className="tabular shrink-0 text-[10.5px] text-neutral-500">{formatBytes(entry.bytes)}</span>
                  </span>
                  {entry.detail && <span className="mt-0.5 block text-[10px] leading-relaxed text-neutral-600">{entry.detail}</span>}
                </span>
              </label>
            ))}
            {!cleanable.length && <p className="px-3 py-4 text-[11px] text-neutral-600">Nothing to clean right now.</p>}
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-neutral-500">
              {selected.length} of {cleanable.length} selected
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setCleanOpen(false)}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={() => void clean()} disabled={!selected.length || cleaning}>
                {cleaning ? <Spinner size={12} /> : <Trash2 size={12} />} Free up {formatBytes(selectedBytes)}
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </>
  )
}

function StorageRow({
  entry,
  open,
  onToggle
}: {
  entry: StorageEntry
  open: boolean
  onToggle: () => void
}): React.JSX.Element {
  return (
    <div className="border-b border-white/[0.04] last:border-0">
      <button
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
      >
        {open ? (
          <ChevronDown size={12} className="shrink-0 text-neutral-600" />
        ) : (
          <ChevronRight size={12} className="shrink-0 text-neutral-600" />
        )}
        <HardDrive size={12} className="shrink-0 text-neutral-700" />
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-neutral-200">{entry.label}</span>
        <span className="tabular shrink-0 text-[10.5px] text-neutral-500">{entry.files.toLocaleString()} files</span>
        <span className="tabular w-20 shrink-0 text-right text-[11.5px] text-neutral-200">{formatBytes(entry.bytes)}</span>
      </button>
      {open && (
        <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.03] bg-ink-900/40 px-3 py-2 pl-8">
          <span className="min-w-0 flex-1 truncate text-[10.5px] text-neutral-600">{entry.path}</span>
          <span className="text-[10px] text-neutral-700">
            {entry.lastModified ? `Changed ${timeAgo(entry.lastModified)}` : 'Not modified'}
          </span>
          <Button variant="ghost" size="xs" onClick={() => void window.api.app.openPath('folder', entry.path)}>
            <FolderOpen size={11} /> Open folder
          </Button>
        </div>
      )}
    </div>
  )
}
