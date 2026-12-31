import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Download,
  Grid2x2,
  List,
  Package,
  RefreshCw,
  Lock,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Chip, Modal, Select, Skeleton, Spinner } from './ui'
import { TaskProgress } from './Progress'
import { ContentTypeMenu } from './ContentTypeMenu'
import { ProjectDetailModal } from './ProjectDetailModal'
import { RemoteImage } from './RemoteImage'
import { TiltCard } from './TiltCard'
import { CurseForgeIcon, ModrinthIcon, ProviderBadge } from './ProviderIcon'
import { cn, formatBytes, formatDate, formatNumber, loaderLabel, mediaUrl } from '../lib/utils'
import { installToast } from '../lib/live'
import { reloadHint } from '@shared/contentTypes'
import { isFabricApiIdentity, isFabricFamily } from '@shared/fabricApi'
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
  const instances = useApp((state) => state.instances)

  const toast = useApp((state) => state.toast)

  const refreshInstances = useApp((state) => state.refreshInstances)

  const navigate = useApp((state) => state.navigate)

  const progress = useApp((state) => state.progress)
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
  const [useMc] = useState(Boolean(instance))
  const [useLoader] = useState(Boolean(instance))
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
  const [typeCounts, setTypeCounts] = useState<Record<string, number>>({})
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

  // Installed counts per content type, shown inside the "Mods ▾" menu.
  useEffect(() => {
    if (!target) {
      setTypeCounts({})
      return
    }
    let active = true
    const kinds: ContentType[] = ['mod', 'modpack', 'resourcepack', 'shader', 'datapack', 'world']
    Promise.all(
      kinds.map((kind) =>
        window.api.instances
          .content(target.id, kind)
          .then((items) => [kind, items.length] as const)
          .catch(() => [kind, 0] as const)
      )
    ).then((entries) => {
      if (active) setTypeCounts(Object.fromEntries(entries))
    })
    return () => {
      active = false
    }
  }, [target?.id, onInstalled, installed.length])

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
        mcVersion: target && instance ? target.mcVersion : useMc ? target?.mcVersion : undefined,
        loader: target && instance ? target.loader : useLoader ? target?.loader : undefined,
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
      <div className={compact ? 'pb-3' : 'pb-4'}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8B909C]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${(TYPES.find((entry) => entry.value === type)?.label ?? 'content').toLowerCase()}`}
              className="h-11 w-full rounded-[14px] border border-[#242832] bg-[#12151B] pl-11 pr-4 text-[14px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-[#F2C14E]"
            />
          </div>
          <Select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            aria-label="Sort"
            className="h-11 w-[190px] rounded-[12px] bg-transparent text-[14px]"
          >
            {SORTS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>
          {!compact && (
            <Select
              value={target?.id ?? ''}
              onChange={(event) => setTargetId(event.target.value)}
              aria-label="Install target"
              className="h-11 w-[240px] rounded-[12px] bg-transparent text-[14px]"
            >
              {instances.length === 0 && <option value="">Install to: No instances</option>}
              {!target && instances.length > 0 && <option value="">Install to: pick an instance</option>}
              {instances.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  Install to: {entry.name}
                </option>
              ))}
            </Select>
          )}
          <button
            type="button"
            onClick={() => void search(0, true)}
            className="flex h-11 items-center gap-2 rounded-[12px] border border-[#242832] px-[18px] text-[14px] font-medium text-[#F4F5F7] transition-colors hover:border-[#323845]"
            title="Refresh"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView('grid')}
              className={cn(
                'flex h-11 w-11 items-center justify-center rounded-[12px] border border-[#242832]',
                view === 'grid' ? 'text-[#F2C14E]' : 'text-[#8B909C] hover:text-[#F4F5F7]'
              )}
              title="Grid view"
              aria-label="Grid view"
            >
              <Grid2x2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className={cn(
                'flex h-11 w-11 items-center justify-center rounded-[12px] border border-[#242832]',
                view === 'list' ? 'text-[#F2C14E]' : 'text-[#8B909C] hover:text-[#F4F5F7]'
              )}
              title="List view"
              aria-label="List view"
            >
              <List size={16} />
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Chip active={provider === 'both'} onClick={() => setProvider('both')}>
            All sources
          </Chip>
          <Chip active={provider === 'curseforge'} onClick={() => setProvider('curseforge')}>
            <CurseForgeIcon size={14} className="text-[#F16436]" /> CurseForge
          </Chip>
          <Chip active={provider === 'modrinth'} onClick={() => setProvider('modrinth')}>
            <ModrinthIcon size={14} className="text-[#1BD96A]" /> Modrinth
          </Chip>
          <span className="mx-1 h-6 w-px bg-[#242832]" aria-hidden="true" />
          <ContentTypeMenu
            value={type}
            onChange={(next) => {
              if (next === 'worlds') setType('world')
              else setType(next)
            }}
            options={allowedTypes
              .filter((entry) => !instance || entry.value !== 'modpack')
              .map((entry) => ({
                value: entry.value,
                label: entry.label,
                count: typeCounts[entry.value] ?? 0
              }))}
          />
          {provider !== 'both' && categories.length > 0 && (
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              aria-label="Category"
              className="h-9 w-[160px] rounded-[18px] text-[13px]"
            >
              <option value="">All categories</option>
              {categories.map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </Select>
          )}
          {instance && (
            <>
              {/* The Minecraft version and the modloader are fixed for this
                  instance: shown as locked chips with no remove button. */}
              <span className="inline-flex h-[34px] items-center gap-1.5 rounded-[18px] border border-accent/25 bg-accent/[0.07] px-3.5 text-[13px] font-medium text-accent">
                <Lock size={12} /> Minecraft {instance.mcVersion}
              </span>
              {typeSupportsLoader && instance.loader !== 'vanilla' && (
                <span className="inline-flex h-[34px] items-center gap-1.5 rounded-[18px] border border-accent/25 bg-accent/[0.07] px-3.5 text-[13px] font-medium text-accent">
                  <Lock size={12} /> {loaderLabel(instance.loader)}
                </span>
              )}
            </>
          )}
          <div className="flex-1" />
          <span className="text-[12px] text-[#8B909C]">{formatNumber(total)} results</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {selection.size > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-accent/25 bg-accent/[0.06] px-3 py-2">
            <span className="text-[11px] font-medium text-[#F4F5F7]">
              {selection.size} selected
            </span>
            <span className="text-[10px] text-[#8B909C]">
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
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-accent/20 bg-accent/[0.06] px-3 py-2 text-[11px] text-accent/90">
            <AlertTriangle size={12} /> {warning}
          </div>
        )}
        {vanilla && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-[#242832] bg-[#1C1F26] px-3 py-2 text-[11px] leading-relaxed text-[#A7ACB8]">
            <AlertTriangle size={12} className="mt-0.5 shrink-0 text-[#8B909C]" />
            Vanilla does not support mods or shaders. Use Fabric, Forge, NeoForge or Quilt for
            those; resource packs, data packs and worlds install normally.
          </div>
        )}
        {installing.size > 0 &&
          progress &&
          (!progress.instanceId || progress.instanceId === target?.id) && (
            <div className="mb-3 rounded-lg border border-accent/20 bg-accent/[0.05] px-3 py-2">
              <TaskProgress
                label={progress.detail ?? progress.stage}
                count={`${formatBytes(progress.current)} / ${formatBytes(progress.total)}`}
                current={progress.current}
                total={progress.total}
              />
            </div>
          )}
        {error ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Package size={28} className="text-[#6B707C]" />
            <p className="mt-3 text-sm font-medium text-[#A7ACB8]">Search is unavailable</p>
            <p className="mt-1 max-w-md text-xs text-[#8B909C]">{error}</p>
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
            <Search size={26} className="text-[#6B707C]" />
            <p className="mt-3 text-sm font-medium text-[#A7ACB8]">No results</p>
            <p className="mt-1 max-w-sm text-xs text-[#8B909C]">
              Try a different search term{useMc || useLoader ? ', or remove a filter chip' : ''}.
            </p>
          </div>
        ) : view === 'grid' ? (
          <div className="stagger-grid grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {results.map((hit) => {
              const key = hit.provider + ':' + hit.id
              const entry = installedFor(hit)
              const isInstalled = Boolean(entry) && hit.type !== 'modpack'
              const required = Boolean(
                entry && isFabricFamily((instance ?? target)?.loader) && isFabricApiIdentity(entry)
              )
              return (
                <TiltCard
                  key={key}
                  className="card-hover group flex min-w-0 flex-col rounded-[14px] border border-[#242832] bg-[#12151B] p-[14px]"
                >
                  <button
                    type="button"
                    className="flex items-center gap-3 text-left"
                    onClick={() => setDetail({ provider: hit.provider, id: hit.id })}
                  >
                    <RemoteImage
                      src={hit.iconUrl}
                      seed={hit.name}
                      letter
                      letterSize={24}
                      rounded="rounded-[10px]"
                      className="tilt-icon h-[52px] w-[52px] shrink-0 border border-[#242832]"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-[16px] font-semibold text-[#F4F5F7]">{hit.name}</span>
                      <span
                        className="mt-0.5 flex items-center gap-1.5 text-[12px]"
                        style={{ color: hit.provider === 'curseforge' ? '#F16436' : '#1BD96A' }}
                      >
                        {hit.provider === 'curseforge' ? (
                          <CurseForgeIcon size={12} />
                        ) : (
                          <ModrinthIcon size={12} />
                        )}
                        {hit.provider === 'curseforge' ? 'CurseForge' : 'Modrinth'}
                      </span>
                    </span>
                  </button>
                  <p className="mt-3 line-clamp-2 min-h-[40px] text-[14px] leading-relaxed text-[#8B909C]">
                    {hit.summary}
                  </p>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-[12px] text-[#8B909C]">{formatNumber(hit.downloads)} downloads</span>
                    <div className="flex items-center gap-2">
                      {isInstalled && (
                        <span className="flex items-center gap-1 text-[12px] font-medium text-[#4ADE80]">
                          <Check size={13} /> Installed
                        </span>
                      )}
                      {required && (
                        <span title="Fabric API is required for Fabric and cannot be removed" className="flex items-center gap-1 rounded-md border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[11px] font-medium text-accent">
                          <Lock size={11} /> Required
                        </span>
                      )}
                      {!(isInstalled && !entry?.updateFileId && required) && (
                      <Button
                        variant={isInstalled ? (entry?.updateFileId ? 'secondary' : 'danger') : 'primary'}
                        className="h-10 rounded-[12px] px-4 text-[14px]"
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
                      )}
                    </div>
                  </div>
                </TiltCard>
              )
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            {results.map((hit) => {
              const key = `${hit.provider}:${hit.id}`
              const entry = installedFor(hit)
              const isInstalled = Boolean(entry) && hit.type !== 'modpack'
              const required = Boolean(
                entry && isFabricFamily((instance ?? target)?.loader) && isFabricApiIdentity(entry)
              )
              return (
                <div
                  key={key}
                  className="card-hover group flex items-center gap-3 rounded-[14px] border border-[#242832] bg-[#12151B] px-3 py-2.5"
                >
                  {hit.type !== 'modpack' && !required && (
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
                    className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[#242832]"
                    aria-label={`Open ${hit.name}`}
                  >
                    <RemoteImage
                      src={hit.iconUrl}
                      seed={hit.name}
                      letter
                      letterSize={20}
                      rounded="rounded-lg"
                      className="h-11 w-11"
                    />
                  </button>
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setDetail({ provider: hit.provider, id: hit.id })}
                  >
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[12.5px] font-semibold text-[#F4F5F7]">
                        {hit.name}
                      </p>
                      <span className="text-[10px] text-[#6B707C]">by {hit.author}</span>
                      <ProviderBadge provider={hit.provider} />
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[#8B909C]">
                      {hit.summary}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {hit.categories.slice(0, 3).map((category) => (
                        <span
                          key={category}
                          className="rounded bg-[#1C1F26] px-1.5 py-0.5 text-[9.5px] text-[#8B909C]"
                        >
                          {category}
                        </span>
                      ))}
                      {hit.versions.slice(0, 3).map((version) => (
                        <span
                          key={version}
                          className="rounded bg-[#1C1F26] px-1.5 py-0.5 text-[9.5px] text-[#6B707C]"
                        >
                          {version}
                        </span>
                      ))}
                    </div>
                  </button>
                  <div className="hidden w-24 shrink-0 text-right md:block">
                    <p className="text-[11px] font-medium text-[#A7ACB8]">
                      {formatNumber(hit.downloads)}
                    </p>
                    <p className="text-[9.5px] text-[#6B707C]">downloads</p>
                  </div>
                  <div className="hidden w-24 shrink-0 text-right lg:block">
                    <p className="text-[10.5px] text-[#A7ACB8]">{formatDate(hit.updated)}</p>
                    <p className="text-[9.5px] text-[#6B707C]">updated</p>
                  </div>
                  {isInstalled && (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#4ADE80]">
                      <Check size={12} /> Installed
                    </span>
                  )}
                  {required && (
                    <span title="Fabric API is required for Fabric and cannot be removed" className="flex shrink-0 items-center gap-1 rounded-md border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                      <Lock size={10} /> Required
                    </span>
                  )}
                  {!(isInstalled && !entry?.updateFileId && required) && (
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
                  )}
                </div>
              )
            })}
          </div>
        )}
        <div ref={sentinel} className="h-8" />
        {loadingMore && (
          <div className="flex items-center justify-center py-3 text-[11px] text-[#8B909C]">
            <Spinner size={12} className="mr-2" /> Loading more...
          </div>
        )}
        {!loading && results.length > 0 && results.length >= total && (
          <p className="py-4 text-center text-[10.5px] text-[#6B707C]">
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
              className="flex w-full items-center gap-2.5 rounded-lg border border-[#242832] bg-[#12151B] px-2.5 py-2 text-left transition-colors hover:border-[#323845] hover:bg-[#1C1F26]"
            >
              <div className="checker h-9 w-9 shrink-0 overflow-hidden rounded-md border border-[#242832]">
                {entry.icon ? (
                  <img src={mediaUrl(entry.icon)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Package size={14} className="m-auto mt-2.5 text-[#6B707C]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-[#F4F5F7]">{entry.name}</p>
                <p className="text-[10px] text-[#8B909C]">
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
        <p className="mt-3 text-[10.5px] leading-relaxed text-[#6B707C]">
          Dependencies required by the file are installed automatically.
        </p>
      </Modal>
    </div>
  )
}


