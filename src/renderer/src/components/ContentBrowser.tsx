import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Download,
  Grid2x2,
  List,
  Package,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Modal, ProgressBar, Select, Skeleton, Spinner } from './ui'
import { ProjectDetailModal } from './ProjectDetailModal'
import { RemoteImage } from './RemoteImage'
import { CurseForgeIcon, ModrinthIcon, ProviderBadge } from './ProviderIcon'
import { cn, formatDate, formatNumber, loaderLabel, mediaUrl } from '../lib/utils'
import { installToast } from '../lib/live'
import { reloadHint } from '@shared/contentTypes'
import type {
  ContentType,
  Instance,
  InstalledContent,
  Provider,
  ProviderFilter,
  SearchHit
} from '@shared/types'

const TYPES: { value: ContentType; label: string }[] = [
  { value: 'mod', label: 'Mods' },
  { value: 'modpack', label: 'Modpacks' },
  { value: 'resourcepack', label: 'Resource Packs' },
  { value: 'shader', label: 'Shaders' },
  { value: 'datapack', label: 'Data Packs' },
  { value: 'world', label: 'Worlds' }
]

const SORTS = [
  { value: 'featured', label: 'Featured' },
  { value: 'popularity', label: 'Popularity' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'updated', label: 'Latest update' },
  { value: 'newest', label: 'Newest' },
  { value: 'name', label: 'Name' }
]

const PAGE_SIZE = 24

export function ContentBrowser({
  instance,
  initialType = 'mod',
  initialQuery = '',
  onInstalled,
  compact = false
}: {
  instance?: Instance
  initialType?: ContentType
  /** Search text carried by a palette entry or a Discover collection card. */
  initialQuery?: string
  onInstalled?: () => void
  compact?: boolean
}): React.JSX.Element {
  const { instances, toast, refreshInstances, navigate, progress } = useApp()
  const [targetId, setTargetId] = useState<string | undefined>(instance?.id ?? instances[0]?.id)
  const target = instance ?? instances.find((entry) => entry.id === targetId) ?? instances[0]
  // A vanilla destination cannot load mods or shaders at all, with or without
  // an `instance` prop (the Browse page installs into a picked target).
  const vanilla = (instance ?? target)?.loader === 'vanilla'
  const allowedTypes = vanilla
    ? TYPES.filter((entry) => ['resourcepack', 'datapack', 'world'].includes(entry.value))
    : TYPES
  const [provider, setProvider] = useState<ProviderFilter>('both')
  const [type, setType] = useState<ContentType>(
    vanilla && (initialType === 'mod' || initialType === 'shader') ? 'resourcepack' : initialType
  )
  const [query, setQuery] = useState(initialQuery)
  const [debounced, setDebounced] = useState('')
  const [sort, setSort] = useState('popularity')
  const [category, setCategory] = useState('')
  const [categories, setCategories] = useState<{ name: string; slug: string }[]>([])
  const [useMc, setUseMc] = useState(Boolean(instance))
  const [useLoader, setUseLoader] = useState(Boolean(instance))
  const [results, setResults] = useState<SearchHit[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [view, setView] = useState<'list' | 'grid'>('list')
  // One entry per project, so starting an install never disables the others.
  const [installing, setInstalling] = useState<Set<string>>(new Set())
  // Multi-select: queue several projects with one click, then keep browsing
  // while they download in the background.
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const isInstalling = (id: string): boolean => installing.has(id)
  const markInstalling = (id: string, active: boolean): void =>
    setInstalling((current) => {
      const next = new Set(current)
      if (active) next.add(id)
      else next.delete(id)
      return next
    })
  const [installed, setInstalled] = useState<InstalledContent[]>([])
  const [detail, setDetail] = useState<{ provider: Provider; id: string } | null>(null)
  // Shown instead of failing when no instance is selected yet.
  const [picker, setPicker] = useState<{ hit: SearchHit; fileId?: string } | null>(null)
  const requestId = useRef(0)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (vanilla && (type === 'mod' || type === 'shader' || type === 'modpack'))
      setType('resourcepack')
  }, [vanilla, type])

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 320)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!target) return
    window.api.instances
      .content(target.id, type)
      .then(setInstalled)
      .catch(() => undefined)
  }, [target?.id, type, instance, onInstalled])

  const normalizeName = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  // Identity is the project, not the provider: a pack installed from Modrinth is
  // still "installed" when the same project is listed by CurseForge.
  const installedFor = (hit: SearchHit): InstalledContent | undefined =>
    installed.find(
      (item) =>
        item.type === hit.type &&
        (item.projectId === hit.id ||
          item.projectIds?.modrinth === hit.id ||
          item.projectIds?.curseforge === hit.id ||
          (item.slug && hit.slug && item.slug.toLowerCase() === hit.slug.toLowerCase()))
    )

  const [removing, setRemoving] = useState<Set<string>>(new Set())

  /** Same safe removal as the instance list: trash first, Undo in the toast. */
  const removeFromTarget = async (hit: SearchHit, entry: InstalledContent): Promise<void> => {
    if (!target || removing.has(hit.id)) return
    setRemoving((current) => new Set(current).add(hit.id))
    try {
      const removed = await window.api.instances.deleteContents(target.id, [entry.key])
      setInstalled(await window.api.instances.content(target.id, type))
      onInstalled?.()
      const ids = removed.map((item) => item.id)
      toast(
        'success',
        `${hit.name} removed from ${target.name}.`,
        ids.length
          ? {
              label: 'Undo',
              run: () => {
                void window.api.instances
                  .restoreTrash(target.id, ids)
                  .then(() => window.api.instances.content(target.id, type))
                  .then((items) => {
                    setInstalled(items)
                    onInstalled?.()
                  })
                  .catch(() => undefined)
              }
            }
          : undefined,
        'Removed'
      )
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Could not remove this item')
    } finally {
      setRemoving((current) => {
        const next = new Set(current)
        next.delete(hit.id)
        return next
      })
    }
  }

  const updateInTarget = async (hit: SearchHit, entry: InstalledContent): Promise<void> => {
    if (!target) return
    setRemoving((current) => new Set(current).add(hit.id))
    try {
      const result = await window.api.content.applyUpdates(target.id, entry.type, [entry.relPath])
      setInstalled(await window.api.instances.content(target.id, type))
      onInstalled?.()
      if (result.updated.length) toast('success', `${hit.name} updated`)
      for (const failure of result.failed) toast('error', `${failure.name}: ${failure.error}`)
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Could not update this item')
    } finally {
      setRemoving((current) => {
        const next = new Set(current)
        next.delete(hit.id)
        return next
      })
    }
  }

  useEffect(() => {
    if (provider === 'both') {
      setCategories([])
      setCategory('')
      return
    }
    window.api.content
      .categories(provider, type)
      .then((items) => setCategories(items.slice(0, 40)))
      .catch(() => setCategories([]))
  }, [provider, type])

  const search = async (offset: number, replace: boolean): Promise<void> => {
    const id = ++requestId.current
    if (replace) setLoading(true)
    else setLoadingMore(true)
    setError(null)
    if (replace) setWarning(null)
    try {
      const response = await window.api.content.search({
        provider,
        type,
        query: debounced,
        mcVersion: useMc ? target?.mcVersion : undefined,
        loader: useLoader ? target?.loader : undefined,
        category: category || undefined,
        sort,
        offset,
        limit: PAGE_SIZE
      })
      if (id !== requestId.current) return
      setTotal(response.total)
      setWarning(response.warning ?? null)
      setResults((current) => (replace ? response.hits : [...current, ...response.hits]))
    } catch (reason) {
      if (id !== requestId.current) return
      setError(reason instanceof Error ? reason.message : 'Search failed')
      if (replace) setResults([])
    } finally {
      if (id === requestId.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }

  useEffect(() => {
    void search(0, true)
  }, [
    provider,
    type,
    debounced,
    sort,
    category,
    useMc,
    useLoader,
    target?.id,
    target?.mcVersion,
    target?.loader
  ])

  useEffect(() => {
    if (!sentinel.current) return
    const observer = new IntersectionObserver((entries) => {
      if (
        entries[0]?.isIntersecting &&
        !loading &&
        !loadingMore &&
        results.length > 0 &&
        results.length < total
      ) {
        void search(results.length, false)
      }
    })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [results.length, total, loading, loadingMore])

  /** Downloads the newest file matching the destination's version and loader. */
  const installInto = async (
    hit: SearchHit,
    dest: Instance,
    fileId?: string,
    replace = false
  ): Promise<void> => {
    if (isInstalling(hit.id)) return
    markInstalling(hit.id, true)
    try {
      const installedNow = await window.api.content.install(
        dest.id,
        hit.provider,
        hit.type === 'world' ? 'world' : hit.type,
        hit.id,
        fileId,
        replace ? { replace: true } : undefined
      )
      if (dest.id === target?.id) {
        const items = await window.api.instances.content(dest.id, type)
        setInstalled(items)
      }
      const primary = installedNow.find((entry) => entry.projectId === hit.id)
      const result = installToast(hit.name, primary?.live)
      toast(result.kind, result.message)
      // Packs need no restart; a short hint tells the player how to load them.
      const hint = reloadHint(hit.type)
      if (hint && dest.status === 'running') toast('info', `${hit.name}: ${hint}`)
      onInstalled?.()
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Install failed'
      // The backend refuses a second copy of the same mod id; name where the
      // installed one came from instead of showing the raw marker.
      const already = /^ALREADY_INSTALLED:([^:]+):([^:]+):/.exec(message)
      if (already) {
        const from = already[1] === 'modrinth' ? 'Modrinth' : 'CurseForge'
        toast('info', `${already[2]} is already installed from ${from}.`, {
          label: 'Replace',
          run: () => void installInto(hit, dest, fileId, true)
        })
        if (dest.id === target?.id) setInstalled(await window.api.instances.content(dest.id, type))
      } else {
        toast('error', message)
      }
    } finally {
      markInstalling(hit.id, false)
    }
  }

  const install = async (hit: SearchHit, fileId?: string): Promise<void> => {
    if (hit.type === 'modpack') {
      if (isInstalling(hit.id)) return
      markInstalling(hit.id, true)
      try {
        const created = await window.api.content.installModpack(hit.provider, hit.id)
        await refreshInstances()
        toast('success', `${created.name} installed`)
        navigate({ page: 'instance', instanceId: created.id })
      } catch (reason) {
        toast('error', reason instanceof Error ? reason.message : 'Modpack install failed')
      } finally {
        markInstalling(hit.id, false)
      }
      return
    }
    // Ask which instance to use instead of failing with an error toast.
    if (!target) {
      if (!instances.length) {
        toast('info', 'Create an instance first, then install this content.')
        return
      }
      setPicker({ hit, fileId })
      return
    }
    await installInto(hit, target, fileId)
  }

  /** Installs every selected project at once (each one is its own download). */
  const installSelected = async (): Promise<void> => {
    if (!target) {
      toast('info', 'Pick an instance before installing several projects.')
      return
    }
    const chosen = results.filter(
      (hit) => selection.has(`${hit.provider}:${hit.id}`) && hit.type !== 'modpack'
    )
    if (!chosen.length) {
      toast('info', 'Modpacks create their own instance; install those one by one.')
      return
    }
    setSelection(new Set())
    toast('info', `Installing ${chosen.length} projects in parallel...`)
    await Promise.allSettled(chosen.map((hit) => installInto(hit, target)))
  }

  const typeSupportsLoader = type === 'mod' || type === 'modpack' || type === 'datapack'
  const activeFilters = (useMc ? 1 : 0) + (useLoader && typeSupportsLoader ? 1 : 0)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn('border-b border-white/5 bg-ink-850/60', compact ? 'px-5 py-3' : 'px-1 pb-3')}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/5 bg-ink-800 p-0.5">
            {(['curseforge', 'modrinth', 'both'] as ProviderFilter[]).map((value) => (
              <button
                key={value}
                onClick={() => setProvider(value)}
                title={value === 'both' ? 'CurseForge + Modrinth' : undefined}
                className={cn(
                  'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                  provider === value
                    ? 'bg-ink-600 text-white shadow-sm'
                    : 'text-neutral-500 hover:text-neutral-200'
                )}
              >
                {value === 'curseforge' && <CurseForgeIcon size={12} className="text-[#f16436]" />}
                {value === 'modrinth' && <ModrinthIcon size={12} className="text-[#1bd96a]" />}
                {value === 'both' ? 'Both' : value === 'curseforge' ? 'CurseForge' : 'Modrinth'}
              </button>
            ))}
          </div>

          <Select
            value={type}
            onChange={(event) => setType(event.target.value as ContentType)}
            className="h-8 w-[140px] text-[11.5]"
          >
            {allowedTypes
              .filter((entry) => !instance || entry.value !== 'modpack')
              .map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
          </Select>

          <div className="relative min-w-[180px] flex-1">
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${TYPES.find((entry) => entry.value === type)?.label.toLowerCase() ?? 'content'}...`}
              className="h-8 w-full rounded-lg border border-ink-600 bg-ink-800 pl-8 pr-3 text-[12px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
            />
          </div>

          <Select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            className="h-8 w-[140px] text-[11.5px]"
          >
            {SORTS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>

          {provider !== 'both' && categories.length > 0 && (
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-8 w-[140px] text-[11.5px]"
            >
              <option value="">All categories</option>
              {categories.map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </Select>
          )}

          <div className="flex items-center rounded-lg border border-white/5 bg-ink-800 p-0.5">
            <button
              onClick={() => setView('list')}
              className={cn(
                'rounded p-1.5',
                view === 'list' ? 'bg-ink-600 text-white' : 'text-neutral-500 hover:text-white'
              )}
              title="List view"
            >
              <List size={13} />
            </button>
            <button
              onClick={() => setView('grid')}
              className={cn(
                'rounded p-1.5',
                view === 'grid' ? 'bg-ink-600 text-white' : 'text-neutral-500 hover:text-white'
              )}
              title="Grid view"
            >
              <Grid2x2 size={13} />
            </button>
          </div>

          <button
            onClick={() => void search(0, true)}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/5 bg-ink-800 px-2.5 text-[11px] text-neutral-400 hover:text-white"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {/* The destination is always visible: every action below depends on
              it, and switching instances is one click away. */}
          <span className="text-[10px] uppercase tracking-wider text-neutral-600">Install to</span>
          <Select
            value={target?.id ?? ''}
            onChange={(event) => setTargetId(event.target.value)}
            className="h-7 w-[170px] text-[11px]"
          >
            {instances.length === 0 && <option value="">No instances</option>}
            {!target && <option value="">Pick an instance</option>}
            {instances.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} · {entry.mcVersion}
              </option>
            ))}
          </Select>
          {instance && (
            <>
              {useMc && (
                <FilterChip
                  label={`Minecraft ${instance.mcVersion}`}
                  onRemove={() => setUseMc(false)}
                />
              )}
              {useLoader && typeSupportsLoader && instance.loader !== 'vanilla' && (
                <FilterChip
                  label={loaderLabel(instance.loader)}
                  onRemove={() => setUseLoader(false)}
                />
              )}
              {!useMc && (
                <button
                  onClick={() => setUseMc(true)}
                  className="rounded-md border border-dashed border-white/10 px-2 py-1 text-[10px] text-neutral-500 hover:text-neutral-200"
                >
                  + Minecraft {instance.mcVersion}
                </button>
              )}
              {!useLoader && typeSupportsLoader && instance.loader !== 'vanilla' && (
                <button
                  onClick={() => setUseLoader(true)}
                  className="rounded-md border border-dashed border-white/10 px-2 py-1 text-[10px] text-neutral-500 hover:text-neutral-200"
                >
                  + {loaderLabel(instance.loader)}
                </button>
              )}
            </>
          )}
          <div className="flex-1" />
          <span className="flex items-center gap-1 text-[10px] text-neutral-500">
            <SlidersHorizontal size={10} /> {activeFilters} filters · {formatNumber(total)} results
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {selection.size > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-accent/25 bg-accent/[0.06] px-3 py-2">
            <span className="text-[11px] font-medium text-neutral-200">
              {selection.size} selected
            </span>
            <span className="text-[10px] text-neutral-500">
              They download in parallel, up to your limit.
            </span>
            <div className="flex-1" />
            <Button variant="ghost" size="xs" onClick={() => setSelection(new Set())}>
              Clear
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!target}
              onClick={() => void installSelected()}
            >
              <Download size={12} /> Install {selection.size} selected
            </Button>
          </div>
        )}
        {warning && !error && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-200/90">
            <AlertTriangle size={12} /> {warning}
          </div>
        )}
        {vanilla && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] leading-relaxed text-neutral-400">
            <AlertTriangle size={12} className="mt-0.5 shrink-0 text-neutral-500" />
            Vanilla does not support mods or shaders. Use Fabric, Forge, NeoForge or Quilt for
            those; resource packs, data packs and worlds install normally.
          </div>
        )}
        {installing.size > 0 &&
          progress &&
          (!progress.instanceId || progress.instanceId === target?.id) && (
            <div className="mb-3 rounded-lg border border-accent/20 bg-accent/[0.05] px-3 py-2">
              <div className="flex items-center justify-between gap-3 text-[11px]">
                <span className="flex min-w-0 items-center gap-2 text-neutral-300">
                  <Spinner size={11} className="shrink-0 text-accent" />
                  <span className="truncate">{progress.detail ?? progress.stage}</span>
                </span>
                <span className="shrink-0 text-neutral-500">
                  {Math.round((progress.current / Math.max(1, progress.total)) * 100)}%
                </span>
              </div>
              <ProgressBar
                className="mt-2"
                value={progress.current}
                max={Math.max(1, progress.total)}
              />
            </div>
          )}
        {error ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Package size={28} className="text-neutral-700" />
            <p className="mt-3 text-sm font-medium text-neutral-300">Search is unavailable</p>
            <p className="mt-1 max-w-md text-xs text-neutral-500">{error}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => void search(0, true)}
            >
              Try again
            </Button>
          </div>
        ) : loading ? (
          <div
            className={cn(
              view === 'grid' ? 'grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4' : 'space-y-2'
            )}
          >
            {Array.from({ length: view === 'grid' ? 8 : 9 }).map((_, index) =>
              view === 'grid' ? (
                <Skeleton key={index} className="h-[180px]" />
              ) : (
                <Skeleton key={index} className="h-[72px]" />
              )
            )}
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <Search size={26} className="text-neutral-700" />
            <p className="mt-3 text-sm font-medium text-neutral-300">No results</p>
            <p className="mt-1 max-w-sm text-xs text-neutral-500">
              Try a different search term{useMc || useLoader ? ', or remove a filter chip' : ''}.
            </p>
          </div>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {results.map((hit) => {
              const key = `${hit.provider}:${hit.id}`
              const entry = installedFor(hit)
              const isInstalled = Boolean(entry) && hit.type !== 'modpack'
              return (
                <div
                  key={key}
                  className="group flex flex-col rounded-xl border border-white/5 bg-ink-800 p-3 transition-colors hover:border-white/10"
                >
                  <button
                    className="flex items-start gap-2.5 text-left"
                    onClick={() => setDetail({ provider: hit.provider, id: hit.id })}
                  >
                    <RemoteImage
                      src={hit.iconUrl}
                      seed={hit.name}
                      letter
                      rounded="rounded-lg"
                      className="h-12 w-12 shrink-0 border border-white/10"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-semibold text-neutral-100">
                        {hit.name}
                      </p>
                      <p className="truncate text-[10.5px] text-neutral-500">by {hit.author}</p>
                      <div className="mt-1 flex items-center gap-1">
                        <ProviderBadge provider={hit.provider} compact />
                        <span className="text-[10px] text-neutral-600">
                          {formatNumber(hit.downloads)}
                        </span>
                      </div>
                    </div>
                  </button>
                  <p className="mt-2 line-clamp-2 min-h-[30px] text-[10.5px] leading-relaxed text-neutral-500">
                    {hit.summary}
                  </p>
                  <div className="mt-2 flex-1" />
                  <Button
                    variant={
                      isInstalled ? (entry?.updateFileId ? 'secondary' : 'danger') : 'primary'
                    }
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      if (!entry) return void install(hit)
                      if (entry.updateFileId) return void updateInTarget(hit, entry)
                      return void removeFromTarget(hit, entry)
                    }}
                    disabled={isInstalling(hit.id) || removing.has(hit.id)}
                  >
                    {isInstalling(hit.id) || removing.has(hit.id) ? (
                      <Spinner size={12} />
                    ) : isInstalled ? (
                      entry?.updateFileId ? (
                        <RefreshCw size={12} />
                      ) : (
                        <Trash2 size={12} />
                      )
                    ) : (
                      <Download size={12} />
                    )}
                    {isInstalling(hit.id)
                      ? 'Installing...'
                      : removing.has(hit.id)
                        ? 'Removing...'
                        : isInstalled
                          ? entry?.updateFileId
                            ? 'Update'
                            : 'Remove'
                          : hit.type === 'modpack'
                            ? 'Create instance'
                            : 'Install'}
                  </Button>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            {results.map((hit) => {
              const key = `${hit.provider}:${hit.id}`
              const entry = installedFor(hit)
              const isInstalled = Boolean(entry) && hit.type !== 'modpack'
              return (
                <div
                  key={key}
                  className="group flex items-center gap-3 rounded-xl border border-transparent bg-ink-800/50 px-3 py-2.5 transition-colors hover:border-white/5 hover:bg-ink-800"
                >
                  {hit.type !== 'modpack' && (
                    <input
                      type="checkbox"
                      checked={selection.has(key)}
                      onChange={() =>
                        setSelection((current) => {
                          const next = new Set(current)
                          if (next.has(key)) next.delete(key)
                          else next.add(key)
                          return next
                        })
                      }
                      className="h-3.5 w-3.5 shrink-0 accent-[rgb(var(--accent))]"
                      aria-label={`Select ${hit.name}`}
                    />
                  )}
                  <button
                    onClick={() => setDetail({ provider: hit.provider, id: hit.id })}
                    className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-white/10"
                    aria-label={`Open ${hit.name}`}
                  >
                    <RemoteImage
                      src={hit.iconUrl}
                      seed={hit.name}
                      letter
                      rounded="rounded-lg"
                      className="h-11 w-11"
                    />
                  </button>
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setDetail({ provider: hit.provider, id: hit.id })}
                  >
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[12.5px] font-semibold text-neutral-100">
                        {hit.name}
                      </p>
                      <span className="text-[10px] text-neutral-600">by {hit.author}</span>
                      <ProviderBadge provider={hit.provider} />
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-neutral-500">
                      {hit.summary}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {hit.categories.slice(0, 3).map((category) => (
                        <span
                          key={category}
                          className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] text-neutral-500"
                        >
                          {category}
                        </span>
                      ))}
                      {hit.versions.slice(0, 3).map((version) => (
                        <span
                          key={version}
                          className="rounded bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-neutral-600"
                        >
                          {version}
                        </span>
                      ))}
                    </div>
                  </button>
                  <div className="hidden w-24 shrink-0 text-right md:block">
                    <p className="text-[11px] font-medium text-neutral-300">
                      {formatNumber(hit.downloads)}
                    </p>
                    <p className="text-[9.5px] text-neutral-600">downloads</p>
                  </div>
                  <div className="hidden w-24 shrink-0 text-right lg:block">
                    <p className="text-[10.5px] text-neutral-400">{formatDate(hit.updated)}</p>
                    <p className="text-[9.5px] text-neutral-600">updated</p>
                  </div>
                  <Button
                    variant={
                      isInstalled ? (entry?.updateFileId ? 'secondary' : 'danger') : 'primary'
                    }
                    size="sm"
                    className="w-[150px] shrink-0 px-2 text-[10.5px]"
                    onClick={() => {
                      if (!entry) return void install(hit)
                      if (entry.updateFileId) return void updateInTarget(hit, entry)
                      return void removeFromTarget(hit, entry)
                    }}
                    disabled={isInstalling(hit.id) || removing.has(hit.id)}
                  >
                    {isInstalling(hit.id) || removing.has(hit.id) ? (
                      <Spinner size={12} />
                    ) : isInstalled ? (
                      entry?.updateFileId ? (
                        <RefreshCw size={12} />
                      ) : (
                        <Trash2 size={12} />
                      )
                    ) : (
                      <Download size={12} />
                    )}
                    {isInstalling(hit.id)
                      ? 'Installing'
                      : removing.has(hit.id)
                        ? 'Removing'
                        : isInstalled
                          ? entry?.updateFileId
                            ? 'Update'
                            : 'Remove'
                          : hit.type === 'modpack'
                            ? 'Get'
                            : 'Install'}
                  </Button>
                </div>
              )
            })}
          </div>
        )}
        <div ref={sentinel} className="h-8" />
        {loadingMore && (
          <div className="flex items-center justify-center py-3 text-[11px] text-neutral-500">
            <Spinner size={12} className="mr-2" /> Loading more...
          </div>
        )}
        {!loading && results.length > 0 && results.length >= total && (
          <p className="py-4 text-center text-[10.5px] text-neutral-700">
            End of results · {formatNumber(total)} projects
          </p>
        )}
      </div>

      <ProjectDetailModal
        open={Boolean(detail)}
        provider={detail?.provider ?? null}
        projectId={detail?.id ?? null}
        instanceId={target?.id}
        onClose={() => setDetail(null)}
        onInstalled={() => {
          if (target)
            void window.api.instances
              .content(target.id, type)
              .then(setInstalled)
              .catch(() => undefined)
          onInstalled?.()
        }}
      />

      <Modal
        open={Boolean(picker)}
        onClose={() => setPicker(null)}
        title="Install to which instance?"
        subtitle={
          picker
            ? `${picker.hit.name} installs the newest file that matches the instance's version and loader.`
            : undefined
        }
        size="sm"
      >
        <div className="space-y-1.5">
          {instances.map((entry) => (
            <button
              key={entry.id}
              onClick={() => {
                const current = picker
                setPicker(null)
                setTargetId(entry.id)
                if (current) void installInto(current.hit, entry, current.fileId)
              }}
              className="flex w-full items-center gap-2.5 rounded-lg border border-white/5 bg-ink-800 px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-ink-750"
            >
              <div className="checker h-9 w-9 shrink-0 overflow-hidden rounded-md border border-white/10">
                {entry.icon ? (
                  <img src={mediaUrl(entry.icon)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Package size={14} className="m-auto mt-2.5 text-neutral-600" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-neutral-200">{entry.name}</p>
                <p className="text-[10px] text-neutral-500">
                  Minecraft {entry.mcVersion} · {loaderLabel(entry.loader)}
                </p>
              </div>
              {entry.loader === 'vanilla' &&
                picker &&
                (picker.hit.type === 'mod' || picker.hit.type === 'shader') && (
                  <Badge color="yellow">No loader</Badge>
                )}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed text-neutral-600">
          Dependencies required by the file are installed automatically.
        </p>
      </Modal>
    </div>
  )
}

function FilterChip({
  label,
  onRemove
}: {
  label: string
  onRemove: () => void
}): React.JSX.Element {
  return (
    <span className="flex items-center gap-1 rounded-md border border-accent/20 bg-accent-soft px-2 py-1 text-[10px] font-medium text-accent">
      {label}
      <button onClick={onRemove} className="text-accent/70 hover:text-accent">
        <X size={10} />
      </button>
    </span>
  )
}
