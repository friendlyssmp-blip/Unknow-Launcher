import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Lock } from 'lucide-react'
import {
  ArrowUpDown,
  Check,
  CheckCircle2,
  Columns3,
  Film,
  Globe2,
  Monitor,
  RefreshCw,
  Search,
  Server,
  Trash2,
  UploadCloud
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, IconButton, Modal, Select, Skeleton, Toggle } from './ui'
import { ProjectDetailModal } from './ProjectDetailModal'
import { RemoteImage } from './RemoteImage'
import { cn, formatBytes, formatDate } from '../lib/utils'
import { mergeContentRows, needsAnalysis } from '@shared/contentDiff'
import { contentLabel } from '@shared/contentTypes'
import { useVirtualRows } from '../lib/useVirtualRows'
import type { ContentDependents, ContentDiffEvent, ContentType, InstalledContent, Provider } from '@shared/types'

export function ContentTable({
  instanceId,
  type,
  onCountChange
}: {
  instanceId: string
  type: ContentType
  onCountChange?: (count: number) => void
}): React.JSX.Element {
  const { toast, settings } = useApp()
  const [items, setItems] = useState<InstalledContent[]>([])
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'updates' | 'disabled'>('all')
  const [sort, setSort] = useState<'name' | 'recent'>('name')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [columns, setColumns] = useState({ author: true, status: true, env: true })
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<{ keys: string[]; label: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [dependents, setDependents] = useState<ContentDependents | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // Rows that just appeared (highlighted) and rows fading out.
  const [flash, setFlash] = useState<Set<string>>(new Set())
  const [removing, setRemoving] = useState<Set<string>>(new Set())
  const [analyzing, setAnalyzing] = useState<Set<string>>(new Set())
  // Clicking a row opens its project page (or the file details for local jars).
  const [detail, setDetail] = useState<{ provider: Provider; id: string } | null>(null)
  const [info, setInfo] = useState<InstalledContent | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const countRef = useRef(onCountChange)
  countRef.current = onCountChange

  // Fabric API is required by the loader itself, so it can never be removed.
  const isProtected = (item: InstalledContent): boolean =>
    /^fabric[-_]?api/i.test(item.fileName) || /^fabric api$/i.test(item.name.trim())

  // `silent` refreshes in place: the table never falls back to skeletons (and
  // never loses its scroll position) for a change the watcher reported.
  const load = async (check = false, silent = false): Promise<void> => {
    setLoading(!check && !silent)
    try {
      const list = check
        ? await window.api.instances.checkContentUpdates(instanceId)
        : await window.api.instances.content(instanceId, type)
      const filtered = list.filter((entry) => entry.type === type)
      setItems(filtered)
      onCountChange?.(filtered.length)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load content')
    } finally {
      setLoading(false)
      setChecking(false)
    }
  }

  useEffect(() => {
    setSelected(new Set())
    setQuery('')
    void load(false)
  }, [instanceId, type])

  // The counter always equals the rows on screen: one source of truth.
  useEffect(() => {
    countRef.current?.(items.length)
  }, [items.length])

  /** Merges one watcher batch in place: no full reload, scroll and filters stay. */
  const applyDiff = (event: ContentDiffEvent): void => {
    setItems((current) => mergeContentRows(current, event))
    const fresh = event.items
    if (!fresh.length) return
    const missingMetadata = fresh.filter(needsAnalysis).map((entry) => entry.key)
    if (missingMetadata.length) {
      setAnalyzing((current) => new Set([...current, ...missingMetadata]))
      // Background analysis: the row is already visible, metadata fills in.
      const timer = setTimeout(() => {
        window.api.instances
          .content(instanceId, type)
          .then((list) => {
            const wanted = new Set(missingMetadata)
            setItems((current) =>
              mergeContentRows(current, {
                ...event,
                items: list.filter((entry) => wanted.has(entry.key)),
                removedKeys: [],
                modifiedKeys: []
              })
            )
            setAnalyzing((current) => new Set([...current].filter((key) => !wanted.has(key))))
          })
          .catch((error) => {
            toast('error', error instanceof Error ? error.message : 'Could not read the new file')
            setAnalyzing((current) => new Set([...current].filter((key) => !new Set(missingMetadata).has(key))))
          })
      }, 900)
      timers.current.push(timer)
    }
    if (settings?.animations !== false) {
      const keys = fresh.map((entry) => entry.key)
      setFlash(new Set(keys))
      if (flashTimer.current) clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => setFlash(new Set()), 1700)
    }
  }

  // Folder changes (Explorer, the game, another tool) arrive as one diff per
  // type; removals fade out first, then the row is dropped from the list.
  useEffect(() => {
    const unsubscribe = window.api.instances.onContentDiff((event) => {
      if (event.instanceId !== instanceId || event.type !== type) return
      if (event.removedKeys.length) {
        setRemoving(new Set(event.removedKeys))
        const timer = setTimeout(() => {
          setRemoving(new Set())
          applyDiff(event)
        }, 180)
        timers.current.push(timer)
        return
      }
      applyDiff(event)
    })
    return () => {
      unsubscribe()
      for (const timer of timers.current) clearTimeout(timer)
      timers.current = []
      if (flashTimer.current) clearTimeout(flashTimer.current)
    }
  }, [instanceId, type, settings?.animations])

  // Installs, toggles and deletes done by the launcher itself.
  useEffect(() => {
    const unsubscribe = window.api.instances.onContentChange((event) => {
      if (event.instanceId !== instanceId) return
      void load(false, true)
    })
    return unsubscribe
  }, [instanceId, type])

  const updateCount = items.filter((item) => item.updateFileId).length

  const visible = useMemo(() => {
    let list = items.filter((item) =>
      `${item.name} ${item.fileName} ${item.author}`.toLowerCase().includes(query.toLowerCase())
    )
    if (filter === 'updates') list = list.filter((item) => item.updateFileId)
    if (filter === 'disabled') list = list.filter((item) => !item.enabled)
    return [...list].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : (b.installedAt ?? 0) - (a.installedAt ?? 0)
    )
  }, [items, query, filter, sort])

  // Large folders only mount the rows on screen plus a small overscan.
  const virtual = useVirtualRows(visible.length, { rowHeight: 54, containerRef: listRef })

  /** Provider content opens its page; a local file opens its own details. */
  const openInfo = (item: InstalledContent): void => {
    if (!item.projectId.startsWith('local:')) {
      setDetail({ provider: item.provider, id: item.projectId })
      return
    }
    setInfo(item)
  }

  const toggle = async (item: InstalledContent, enabled: boolean): Promise<void> => {
    await window.api.instances.toggleContent(instanceId, item.key, enabled)
    setItems((current) => current.map((entry) => (entry.key === item.key ? { ...entry, enabled } : entry)))
  }

  const askDelete = (target: InstalledContent | InstalledContent[]): void => {
    const list = Array.isArray(target) ? target : [target]
    const removable = list.filter((entry) => !isProtected(entry))
    if (!removable.length) {
      toast('info', 'Fabric API is required and cannot be removed.')
      return
    }
    setPendingDelete({
      keys: removable.map((entry) => entry.key),
      label: removable.length === 1 ? removable[0].name : `${removable.length} files`
    })
    setDependents(null)
    if (removable.length === 1) {
      // Mods answer from the scan; other content types simply have none.
      window.api.instances
        .contentDependents(instanceId, removable[0].key)
        .then((result) => setDependents(result.dependents.length ? result : null))
        .catch(() => setDependents(null))
    }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete) return
    setDeleting(true)
    try {
      const entries = await window.api.instances.deleteContents(instanceId, pendingDelete.keys)
      const keys = new Set(pendingDelete.keys)
      setItems((current) => current.filter((entry) => !keys.has(entry.key)))
      setSelected((current) => new Set([...current].filter((key) => !keys.has(key))))
      const ids = entries.map((entry) => entry.id)
      toast(
        'success',
        `${pendingDelete.label} moved to the instance trash.`,
        ids.length
          ? {
              label: 'Undo',
              run: () => {
                void window.api.instances
                  .restoreTrash(instanceId, ids)
                  .then((count) => {
                    toast('success', `${count} file${count === 1 ? '' : 's'} restored`)
                    return load(false)
                  })
                  .catch((failure) => toast('error', failure instanceof Error ? failure.message : 'Could not restore the file'))
              }
            }
          : undefined,
        'Removed'
      )
      setPendingDelete(null)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Delete failed')
    } finally {
      setDeleting(false)
    }
  }

  const update = async (keys: string[]): Promise<void> => {
    if (!keys.length) return
    setUpdating(true)
    try {
      const count = await window.api.instances.updateContent(instanceId, keys)
      toast('success', `${count} file${count === 1 ? '' : 's'} updated`)
      await load(false)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Update failed')
    } finally {
      setUpdating(false)
    }
  }

  const selectAll = (value: boolean): void => {
    setSelected(value ? new Set(visible.filter((item) => item.updateFileId).map((item) => item.key)) : new Set())
  }

  if (loading) {
    return (
      <div className="space-y-2 p-4">
        {Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-12" />)}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={<UploadCloud size={26} />}
        title={`No ${type === 'datapack' ? 'data packs' : `${type}s`} installed`}
        description="Use Add Content to browse CurseForge and Modrinth. Dependencies are installed automatically."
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
            placeholder="Search installed content..."
            className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-3 text-[11.5px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
          />
        </div>
        <Select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="h-8 w-[130px] text-[11px]">
          <option value="all">All files</option>
          <option value="updates">Updates</option>
          <option value="disabled">Disabled</option>
        </Select>
        <Select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-8 w-[130px] text-[11px]">
          <option value="name">Name</option>
          <option value="recent">Recently added</option>
        </Select>
        <div className="relative">
          <Button variant="outline" size="sm" onClick={() => setColumnsOpen((value) => !value)}>
            <Columns3 size={13} /> Columns
          </Button>
          {columnsOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setColumnsOpen(false)} />
              <div className="absolute right-0 top-9 z-40 w-44 rounded-lg border border-white/10 bg-ink-700 p-2 shadow-xl">
                {[
                  ['author', 'Author'],
                  ['status', 'Update status'],
                  ['env', 'Environment']
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between rounded px-1.5 py-1.5 text-[11px] text-neutral-300 hover:bg-white/5">
                    {label}
                    <input
                      type="checkbox"
                      checked={columns[key as keyof typeof columns]}
                      onChange={(event) => setColumns((current) => ({ ...current, [key]: event.target.checked }))}
                      className="accent-[rgb(var(--accent))]"
                    />
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
        <IconButton
          onClick={() => {
            // Forced full rescan (ignores the watcher cache) plus update check.
            setChecking(true)
            void window.api.instances
              .rescanContent(instanceId)
              .catch((error) => toast('error', error instanceof Error ? error.message : 'Could not rescan the folder'))
              .finally(() => void load(true))
          }}
          title="Rescan the folder and check for updates"
          aria-label="Rescan the folder and check for updates"
        >
          <RefreshCw size={14} className={checking ? 'animate-spin' : ''} />
        </IconButton>
        {updateCount > 0 && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => void update(selected.size ? [...selected] : items.filter((item) => item.updateFileId).map((item) => item.key))}
            disabled={updating}
          >
            <RefreshCw size={12} className={updating ? 'animate-spin' : ''} />
            Update all
            <span className="rounded bg-black/20 px-1 text-[10px]">{updateCount}</span>
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          className="hidden sm:flex"
          onClick={() => setSort((current) => (current === 'name' ? 'recent' : 'name'))}
          title={`Sorted by ${sort === 'name' ? 'name' : 'recently added'}`}
        >
          <ArrowUpDown size={12} /> {sort === 'name' ? 'Name' : 'Recent'}
        </Button>
      </div>

      <div ref={listRef} onScroll={virtual.onScroll} className="max-h-[54vh] overflow-auto">
        <table className="w-full min-w-[640px] text-left">
          <thead>
            <tr className="border-b border-white/5 text-[10px] uppercase tracking-wider text-neutral-600">
              <th className="w-9 px-4 py-2">
                <input
                  type="checkbox"
                  checked={selected.size > 0 && selected.size === visible.filter((item) => item.updateFileId).length}
                  onChange={(event) => selectAll(event.target.checked)}
                  className="accent-[rgb(var(--accent))]"
                  aria-label="Select all updates"
                />
              </th>
              <th className="px-2 py-2 font-medium">Name</th>
              {columns.status && <th className="w-[150px] px-2 py-2 font-medium">Action</th>}
              {columns.author && <th className="w-[140px] px-2 py-2 font-medium">Author</th>}
              {columns.env && <th className="w-[90px] px-2 py-2 font-medium">Env</th>}
              <th className="w-[70px] px-2 py-2 text-center font-medium">Active</th>
              <th className="w-[50px] px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {virtual.start > 0 && (
              <tr aria-hidden>
                <td colSpan={7} style={{ height: virtual.paddingTop, padding: 0 }} />
              </tr>
            )}
            {visible.slice(virtual.start, virtual.end).map((item) => (
              <tr
                key={item.key}
                className={cn(
                  'group border-b border-white/[0.03] transition-colors hover:bg-white/[0.02]',
                  flash.has(item.key) && 'content-row-in',
                  removing.has(item.key) && 'content-row-out'
                )}
              >
                <td className="px-4 py-2">
                  <input
                    type="checkbox"
                    disabled={!item.updateFileId}
                    checked={selected.has(item.key)}
                    onChange={(event) => {
                      setSelected((current) => {
                        const next = new Set(current)
                        if (event.target.checked) next.add(item.key)
                        else next.delete(item.key)
                        return next
                      })
                    }}
                    className="accent-[rgb(var(--accent))] disabled:opacity-20"
                    aria-label={`Select ${item.name}`}
                  />
                </td>
                <td className="px-2 py-2">
                  <div className="flex items-center gap-2.5">
                    <RemoteImage
                      src={item.iconUrl}
                      seed={item.name}
                      letter
                      rounded="rounded-md"
                      className="h-8 w-8 shrink-0 border border-white/10"
                    />
                    <div className="min-w-0">
                      <button
                        onClick={() => openInfo(item)}
                        title={item.projectId.startsWith('local:') ? 'View file details' : 'View project page'}
                        className={cn(
                          'max-w-full truncate text-left text-[12px] font-medium hover:text-accent hover:underline',
                          item.enabled ? 'text-neutral-200' : 'text-neutral-500 line-through'
                        )}
                      >
                        {item.name}
                      </button>
                      <p className="truncate text-[10px] text-neutral-600">
                        {item.fileName} · {item.versionName}
                      </p>
                      {analyzing.has(item.key) && (
                        <span className="mt-1 inline-flex">
                          <Badge color="neutral">Analyzing…</Badge>
                        </span>
                      )}
                      {item.liveApplied && (
                        <span className="mt-1 inline-flex">
                          <Badge color="green">Applied live</Badge>
                        </span>
                      )}
                      {item.pendingRestart && (
                        <span className="mt-1 inline-flex" title="Restart Minecraft to load this mod.">
                          <Badge color="yellow">Pending restart</Badge>
                        </span>
                      )}
                    </div>
                  </div>
                </td>
                {columns.status && (
                  <td className="px-2 py-2">
                    {item.updateFileId ? (
                      <button onClick={() => void update([item.key])} className="flex items-center gap-1 text-[10.5px] font-medium text-accent hover:underline">
                        <RefreshCw size={10} /> Update available
                      </button>
                    ) : (
                      <span className="flex items-center gap-1 text-[10.5px] text-neutral-500">
                        <CheckCircle2 size={10} className="text-emerald-500" /> Up to date
                      </span>
                    )}
                    <span className="mt-0.5 block text-[9.5px] text-neutral-700">{formatDate(item.installedAt)}</span>
                  </td>
                )}
                {columns.author && <td className="truncate px-2 py-2 text-[11px] text-neutral-400">{item.author}</td>}
                {columns.env && (
                  <td className="px-2 py-2">
                    {item.type === 'shader' ? (
                      <Monitor size={13} className="text-sky-400" />
                    ) : item.type === 'world' ? (
                      <Globe2 size={13} className="text-neutral-500" />
                    ) : item.type === 'datapack' ? (
                      <Server size={13} className="text-accent" />
                    ) : (
                      <span className="flex items-center gap-1 text-neutral-500">
                        <Monitor size={12} /><Server size={12} />
                      </span>
                    )}
                  </td>
                )}
                <td className="px-2 py-2 text-center">
                  <div className="flex justify-center">
                    <Toggle checked={item.enabled} onChange={(value) => void toggle(item, value)} />
                  </div>
                </td>
                <td className="px-2 py-2">
                  {isProtected(item) ? (
                    <button
                      onClick={() => toast('info', 'Fabric API is required and cannot be removed.')}
                      className="rounded p-1.5 text-neutral-700 transition-colors hover:text-amber-300"
                      title="Required by the Fabric loader"
                    >
                      <Lock size={12} />
                    </button>
                  ) : (
                    <button
                      onClick={() => askDelete(item)}
                      className="rounded p-1.5 text-neutral-600 opacity-0 transition-colors hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"
                      title="Delete"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {virtual.end < visible.length && (
              <tr aria-hidden>
                <td colSpan={7} style={{ height: (visible.length - virtual.end) * 54, padding: 0 }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {visible.length === 0 && (
        <p className="py-10 text-center text-xs text-neutral-500">No files match this search or filter.</p>
      )}
      <div className="flex items-center justify-between border-t border-white/5 px-4 py-2 text-[10px] text-neutral-600">
        <span>{visible.length} files shown</span>
        <span className="flex items-center gap-2">
          {selected.size > 0 && (
            <>
              <Button size="xs" variant="secondary" onClick={() => void update([...selected])} disabled={updating}>
                <Check size={10} /> Update selected ({selected.size})
              </Button>
              <Button
                size="xs"
                variant="danger"
                onClick={() => askDelete(items.filter((entry) => selected.has(entry.key)))}
              >
                <Trash2 size={10} /> Delete selected ({selected.size})
              </Button>
            </>
          )}
          <Film size={11} /> Mods are disabled by renaming them to .jar.disabled
        </span>
      </div>

      <Modal
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="Delete content"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void confirmDelete()} disabled={deleting}>
              {deleting ? <Skeleton className="h-3 w-3" /> : <Trash2 size={12} />} Delete
            </Button>
          </div>
        }
      >
        <div className="space-y-2.5 text-xs leading-relaxed text-neutral-400">
          <p>
            Delete <span className="font-medium text-neutral-200">{pendingDelete?.label}</span>? The file moves to this
            instance's trash and Undo brings it back.
          </p>
          {dependents && (
            <div className="rounded-lg border border-amber-400/25 bg-amber-500/[0.06] px-3 py-2 text-amber-100/80">
              <p className="font-medium text-amber-200">{dependents.modName} is required by {dependents.dependents.length} mod{dependents.dependents.length === 1 ? '' : 's'}</p>
              <p className="mt-1 text-amber-100/70">{dependents.dependents.join(', ')}</p>
            </div>
          )}
          <p className="text-neutral-500">
            {type === 'mod' && 'Minecraft can stay open: the change applies on the next restart.'}
          </p>
        </div>
      </Modal>

      {/* Clicking an installed file opens its project page, so the description,
          screenshots and newer versions are one click away. */}
      <ProjectDetailModal
        open={Boolean(detail)}
        provider={detail?.provider ?? null}
        projectId={detail?.id ?? null}
        instanceId={instanceId}
        onClose={() => setDetail(null)}
        onInstalled={() => void load(false)}
      />

      {/* Files copied by hand have no provider page: show what is on disk. */}
      <Modal open={Boolean(info)} onClose={() => setInfo(null)} title={info?.name ?? 'File details'} size="sm"
        footer={
          <div className="flex justify-end">
            <Button variant="secondary" size="sm" onClick={() => setInfo(null)}>
              Close
            </Button>
          </div>
        }
      >
        {info && (
          <dl className="space-y-1.5 text-[11px] text-neutral-400">
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Type</dt><dd className="capitalize">{contentLabel(info.type)}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">File</dt><dd className="min-w-0 break-all">{info.fileName}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Folder</dt><dd className="min-w-0 break-all">{info.relPath}</dd></div>
            {info.sizeBytes !== undefined && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Size</dt><dd>{formatBytes(info.sizeBytes)}</dd></div>
            )}
            {info.modifiedAt !== undefined && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Modified</dt><dd>{formatDate(info.modifiedAt)}</dd></div>
            )}
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Status</dt><dd>{info.enabled ? 'Active' : 'Disabled (.disabled)'}</dd></div>
            {info.versionName && info.versionName !== 'Local file' && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Version</dt><dd className="min-w-0 break-all">{info.versionName}</dd></div>
            )}
            {info.author && info.author !== 'Local file' && (
              <div className="flex gap-2"><dt className="w-24 shrink-0 text-neutral-600">Author</dt><dd className="min-w-0 break-all">{info.author}</dd></div>
            )}
            <p className="flex items-center gap-1.5 pt-1 text-[10px] text-neutral-600">
              <FileText size={10} /> Local file: installed outside CurseForge or Modrinth, no update source.
            </p>
          </dl>
        )}
      </Modal>
    </div>
  )
}
