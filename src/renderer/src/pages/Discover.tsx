import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Compass,
  Download,
  RefreshCw,
  Server,
  Sparkles,
  Users
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, SectionHeading, Select, Skeleton } from '../components/ui'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { RemoteImage, projectTone } from '../components/RemoteImage'
import { ProviderBadge } from '../components/ProviderIcon'
import { useCachedResource } from '../lib/cache'
import { formatDate, formatNumber, loaderLabel } from '../lib/utils'
import type { FeaturedServer, Loader, Provider, SearchHit, VersionSummary } from '@shared/types'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

const COLLECTIONS: { slug: string; title: string; blurb: string; query: string }[] = [
  {
    slug: 'adventure',
    title: 'Adventure',
    blurb: 'Quests, dungeons and worlds to explore',
    query: 'adventure'
  },
  {
    slug: 'technology',
    title: 'Technology',
    blurb: 'Machines, automation and factories',
    query: 'technology'
  },
  {
    slug: 'lightweight',
    title: 'Lightweight',
    blurb: 'Runs well on modest PCs',
    query: 'lightweight'
  },
  {
    slug: 'pokemon',
    title: 'Pokémon',
    blurb: 'Catch, train and battle with friends',
    query: 'pokemon'
  }
]

function dayIndex(length: number): number {
  if (!length) return 0
  const now = new Date()
  const start = Date.UTC(now.getUTCFullYear(), 0, 0)
  const day = Math.floor(
    (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - start) / 86_400_000
  )
  return day % length
}

/**
 * Banners come from the project payload, not from the search hit, so they are
 * asked for only when a card is about to be seen. Three requests at a time and
 * one shared cache: scrolling a long page never floods the providers.
 */
const BANNER_PARALLEL = 3
const bannerCache = new Map<string, string | null>()
const bannerPending = new Map<string, Promise<string | null>>()
const bannerQueue: (() => void)[] = []
let bannerActive = 0

function requestBanner(provider: Provider, id: string): Promise<string | null> {
  const key = `${provider}:${id}`
  if (bannerCache.has(key)) return Promise.resolve(bannerCache.get(key) ?? null)
  const pending = bannerPending.get(key)
  if (pending) return pending
  const task = new Promise<string | null>((resolve) => {
    const run = (): void => {
      bannerActive += 1
      window.api.content
        .banner(provider, id)
        .then((value) => value ?? null)
        .catch(() => null)
        .then((value) => {
          bannerCache.set(key, value)
          // A long session can walk through many packs; the cache stays small.
          if (bannerCache.size > 400) bannerCache.clear()
          bannerPending.delete(key)
          resolve(value)
        })
        .finally(() => {
          bannerActive = Math.max(0, bannerActive - 1)
          bannerQueue.shift()?.()
        })
    }
    if (bannerActive < BANNER_PARALLEL) run()
    else bannerQueue.push(run)
  })
  bannerPending.set(key, task)
  return task
}

function useBanner(provider: Provider, id: string): {
  ref: React.RefObject<HTMLDivElement>
  banner: string | null
  loading: boolean
} {
  const key = `${provider}:${id}`
  const ref = useRef<HTMLDivElement>(null)
  const [banner, setBanner] = useState<string | null>(() => bannerCache.get(key) ?? null)
  const [loading, setLoading] = useState(() => !bannerCache.has(key))

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (bannerCache.has(key)) {
      setBanner(bannerCache.get(key) ?? null)
      setLoading(false)
      return
    }
    setLoading(true)
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return
        observer.disconnect()
        void requestBanner(provider, id).then((value) => {
          setBanner(value)
          setLoading(false)
        })
      },
      { rootMargin: '240px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [key, provider, id])

  return { ref, banner, loading }
}

function PackCard({ hit, onClick }: { hit: SearchHit; onClick: () => void }): React.JSX.Element {
  const { ref, banner, loading } = useBanner(hit.provider, hit.id)
  const loader = hit.loaders[0]
  return (
    <button
      onClick={onClick}
      title={hit.name}
      className="card-hover group flex h-full flex-col overflow-hidden rounded-2xl border border-white/5 bg-ink-800 text-left"
    >
      {/* A gallery shot fills the header; without one the pack's own logo is
          shown large over its colour, never stretched into a banner. */}
      <div ref={ref} className="relative h-[124px] w-full shrink-0 overflow-hidden bg-ink-750">
        {banner ? (
          <RemoteImage
            src={banner}
            seed={hit.name}
            className="h-full w-full"
            imageClassName="transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <>
            <div aria-hidden className={`absolute inset-0 bg-gradient-to-br ${projectTone(hit.name)}`} />
            <div className="absolute inset-0 flex items-center justify-center">
              <RemoteImage
                src={hit.iconUrl}
                seed={hit.name}
                letter
                rounded="rounded-xl"
                className="h-14 w-14 border border-white/15 shadow-lg"
              />
            </div>
          </>
        )}
        {loading && !banner && <div aria-hidden className="skeleton absolute inset-0" />}
        <div className="absolute inset-0 bg-gradient-to-t from-ink-800 via-ink-800/10 to-transparent" />
        <div className="absolute right-2 top-2">
          <ProviderBadge provider={hit.provider} compact />
        </div>
        {banner && (
          <span className="absolute bottom-2 left-3 block">
            <RemoteImage
              src={hit.iconUrl}
              seed={hit.name}
              letter
              rounded="rounded-lg"
              className="h-8 w-8 border border-white/20"
            />
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-3">
        <p className="truncate text-[12.5px] font-semibold text-neutral-100" title={hit.name}>
          {hit.name}
        </p>
        <p className="truncate text-[10px] text-neutral-500" title={`by ${hit.author}`}>
          by {hit.author}
        </p>
        <p className="mt-1.5 line-clamp-2 min-h-[28px] text-[10.5px] leading-relaxed text-neutral-500">
          {hit.summary}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {loader && (
            <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[9px] text-neutral-400">
              {loaderLabel(loader as Loader)}
            </span>
          )}
          {hit.versions.slice(0, 2).map((version) => (
            <span
              key={version}
              className="rounded bg-white/[0.03] px-1.5 py-0.5 text-[9px] text-neutral-500"
            >
              MC {version}
            </span>
          ))}
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-[9.5px] text-neutral-600">
          <span className="tabular flex shrink-0 items-center gap-1">
            <Download size={9} /> {formatNumber(hit.downloads)}
          </span>
          <span className="truncate">{formatDate(hit.updated)}</span>
        </div>
      </div>
    </button>
  )
}

function Row({
  title,
  subtitle,
  hits,
  loading,
  onOpen
}: {
  title: string
  subtitle: string
  hits: SearchHit[]
  loading: boolean
  onOpen: (hit: SearchHit) => void
}): React.JSX.Element | null {
  if (!loading && hits.length === 0) return null
  return (
    <section className="mb-8">
      <SectionHeading title={title} subtitle={subtitle} />
      {loading ? (
        <div className="grid grid-cols-2 items-stretch gap-2.5 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[250px]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 items-stretch gap-2.5 md:grid-cols-3 xl:grid-cols-4">
          {hits.slice(0, 8).map((hit) => (
            <PackCard key={`${hit.provider}-${hit.id}`} hit={hit} onClick={() => onOpen(hit)} />
          ))}
        </div>
      )}
    </section>
  )
}

export function DiscoverPage(): React.JSX.Element {
  const navigate = useApp((state) => state.navigate)
  const goBrowse = useApp((state) => state.navigate)
  const [detail, setDetail] = useState<SearchHit | null>(null)
  const [mcVersion, setMcVersion] = useState('')
  const [loader, setLoader] = useState<'all' | Loader>('all')
  const [versions, setVersions] = useState<VersionSummary[]>([])

  const versionKey = `${mcVersion || 'any'}.${loader}`
  const params = {
    mcVersion: mcVersion || undefined,
    loader: loader === 'all' ? undefined : loader
  }

  const versionList = useCachedResource<VersionSummary[]>(
    'discover.versions',
    () => window.api.versions.list('release'),
    {
      ttlMs: 6 * HOUR
    }
  )
  useEffect(() => {
    if (versionList.data) setVersions(versionList.data.slice(0, 40))
  }, [versionList.data])

  const trending = useCachedResource<SearchHit[]>(
    `discover.trending.${versionKey}`,
    () =>
      window.api.content
        .featured('modpack', 12, params.mcVersion, params.loader)
        .then((value) => value.hits),
    { ttlMs: 20 * MINUTE }
  )
  const updated = useCachedResource<SearchHit[]>(
    `discover.updated.${versionKey}`,
    () =>
      window.api.content
        .search({
          provider: 'both',
          type: 'modpack',
          query: '',
          ...params,
          sort: 'updated',
          offset: 0,
          limit: 8
        })
        .then((value) => value.hits),
    { ttlMs: 20 * MINUTE }
  )
  const fresh = useCachedResource<SearchHit[]>(
    `discover.new.${versionKey}`,
    () =>
      window.api.content
        .search({
          provider: 'both',
          type: 'modpack',
          query: '',
          ...params,
          sort: 'newest',
          offset: 0,
          limit: 8
        })
        .then((value) => value.hits),
    { ttlMs: 30 * MINUTE }
  )
  const servers = useCachedResource<FeaturedServer[]>(
    'discover.servers',
    () => window.api.servers.featured(),
    {
      ttlMs: 60 * MINUTE
    }
  )

  const adventure = useCachedResource<SearchHit[]>(
    'discover.collection.adventure',
    () =>
      window.api.content
        .search({
          provider: 'both',
          type: 'modpack',
          query: 'adventure',
          sort: 'popularity',
          offset: 0,
          limit: 8
        })
        .then((value) => value.hits),
    { ttlMs: 6 * HOUR }
  )
  const tech = useCachedResource<SearchHit[]>(
    'discover.collection.technology',
    () =>
      window.api.content
        .search({
          provider: 'both',
          type: 'modpack',
          query: 'technology',
          sort: 'popularity',
          offset: 0,
          limit: 8
        })
        .then((value) => value.hits),
    { ttlMs: 6 * HOUR }
  )

  const hero = trending.data?.[dayIndex(trending.data.length)]
  const anyLoading = trending.loading || updated.loading || fresh.loading
  // Nothing cached and the providers refused: one clear message and a retry,
  // instead of a page of empty rows.
  const failure = !trending.data && (trending.error ?? updated.error ?? fresh.error)
  const serverList = (servers.data ?? []).slice(0, 8)
  const topServers = useMemo(
    () => [...serverList].sort((a, b) => (b.players ?? 0) - (a.players ?? 0)).slice(0, 4),
    [serverList]
  )

  const refreshAll = (): void => {
    void trending.refresh(true)
    void updated.refresh(true)
    void fresh.refresh(true)
    void servers.refresh(true)
    void adventure.refresh(true)
    void tech.refresh(true)
  }

  return (
    <div className="px-6 py-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-white">
            <Compass size={19} className="text-accent" /> Discover
          </h1>
          <p className="mt-0.5 text-xs text-neutral-500">
            Modpacks to start and servers to join. Individual mods live in Browse.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            value={mcVersion}
            onChange={(event) => setMcVersion(event.target.value)}
            className="h-8 w-[140px] text-[11px]"
            aria-label="Minecraft version filter"
          >
            <option value="">All versions</option>
            {versions.map((version) => (
              <option key={version.id} value={version.id}>
                {version.id}
              </option>
            ))}
          </Select>
          <Select
            value={loader}
            onChange={(event) => setLoader(event.target.value as 'all' | Loader)}
            className="h-8 w-[126px] text-[11px]"
            aria-label="Mod loader filter"
          >
            <option value="all">All loaders</option>
            <option value="fabric">Fabric</option>
            <option value="forge">Forge</option>
            <option value="neoforge">NeoForge</option>
            <option value="quilt">Quilt</option>
          </Select>
          <Button variant="secondary" size="sm" onClick={refreshAll}>
            <RefreshCw size={12} className={anyLoading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>
      </div>

      {failure && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-red-400/20 bg-red-500/[0.06] px-4 py-3">
          <AlertTriangle size={15} className="shrink-0 text-red-300" />
          <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-red-200/90">{failure}</p>
          <Button variant="secondary" size="sm" onClick={refreshAll}>
            <RefreshCw size={12} /> Retry
          </Button>
        </div>
      )}

      {/* Featured pack: deterministic by date, so it changes every day without
          depending on the order the provider happened to answer. */}
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-white/5 bg-ink-850">
        {hero && (
          <div
            aria-hidden
            className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${projectTone(hero.name)} opacity-25`}
          />
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(110deg, rgba(10,7,18,0.96) 20%, rgba(10,7,18,0.7) 60%, rgba(10,7,18,0.94) 100%), radial-gradient(circle at 85% 10%, rgb(var(--accent) / 0.2), transparent 50%)'
          }}
        />
        <div className="relative flex flex-wrap items-end justify-between gap-6 p-6">
          <div className="min-w-0 max-w-xl">
            <span className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-accent">
              <CalendarDays size={11} /> Featured today
            </span>
            {trending.loading ? (
              <>
                <Skeleton className="mt-3 h-8 w-64" />
                <Skeleton className="mt-2 h-4 w-full" />
              </>
            ) : hero ? (
              <>
                <h2 className="mt-2 font-display text-[28px] font-semibold leading-tight text-white">
                  {hero.name}
                </h2>
                <p className="mt-1 text-[11px] text-neutral-500">
                  by {hero.author} · {formatNumber(hero.downloads)} downloads
                  {hero.versions[0] ? ` · MC ${hero.versions[0]}` : ''}
                </p>
                <p className="mt-2 line-clamp-2 max-w-lg text-[12px] leading-relaxed text-neutral-400">
                  {hero.summary}
                </p>
              </>
            ) : (
              <p className="mt-2 text-[12px] text-neutral-400">
                No modpacks available right now. Try again in a moment.
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {hero && (
              <Button variant="primary" onClick={() => setDetail(hero)}>
                <Sparkles size={13} /> View pack
              </Button>
            )}
            <Button variant="secondary" onClick={() => goBrowse({ page: 'browse' })}>
              Browse everything <ArrowRight size={13} />
            </Button>
          </div>
        </div>
      </section>

      <Row
        title="Trending modpacks"
        subtitle="What the community is installing right now"
        hits={trending.data ?? []}
        loading={trending.loading}
        onOpen={setDetail}
      />
      <Row
        title="New modpacks"
        subtitle="Fresh adventures from CurseForge and Modrinth"
        hits={fresh.data ?? []}
        loading={fresh.loading}
        onOpen={setDetail}
      />
      <Row
        title="Updated recently"
        subtitle="Packs that just received a new version"
        hits={updated.data ?? []}
        loading={updated.loading}
        onOpen={setDetail}
      />

      <section className="mb-8">
        <SectionHeading
          title="Featured servers"
          subtitle="Popular places to play right now"
          action={
            <button
              onClick={() => navigate({ page: 'servers' })}
              className="flex items-center gap-1 text-[11px] text-neutral-500 hover:text-accent"
            >
              All servers <ArrowRight size={11} />
            </button>
          }
        />
        {servers.loading ? (
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-[86px]" />
            ))}
          </div>
        ) : serverList.length === 0 ? (
          <p className="rounded-xl border border-white/5 bg-ink-800 p-4 text-center text-[11px] text-neutral-500">
            The featured server list is unavailable right now.
          </p>
        ) : (
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {topServers.map((server) => (
              <button
                key={server.id}
                onClick={() => navigate({ page: 'servers' })}
                className="card-hover flex flex-col rounded-xl border border-white/5 bg-ink-800 p-3 text-left"
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                    <Server size={13} />
                  </span>
                  <span className="min-w-0 truncate text-[12px] font-medium text-neutral-100">
                    {server.name}
                  </span>
                </span>
                <span className="mt-1 truncate text-[10px] text-neutral-600">{server.address}</span>
                <span className="mt-1 flex items-center gap-2 text-[9.5px] text-neutral-500">
                  {typeof server.players === 'number' && (
                    <span className="tabular flex items-center gap-1">
                      <Users size={9} /> {formatNumber(server.players)}
                    </span>
                  )}
                  {server.category && <Badge color="neutral">{server.category}</Badge>}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <Row
        title="Adventure packs"
        subtitle="Quests, dungeons and worlds to explore"
        hits={adventure.data ?? []}
        loading={adventure.loading}
        onOpen={setDetail}
      />
      <Row
        title="Technology packs"
        subtitle="Machines, automation and factories"
        hits={tech.data ?? []}
        loading={tech.loading}
        onOpen={setDetail}
      />

      <section className="mb-4 grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
        {COLLECTIONS.map((collection) => (
          <button
            key={collection.slug}
            onClick={() => goBrowse({ page: 'browse', query: collection.query })}
            className="rounded-2xl border border-white/5 bg-ink-800 p-3.5 text-left transition-colors hover:border-accent/25"
          >
            <p className="text-[12px] font-semibold text-neutral-100">{collection.title}</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-neutral-500">
              {collection.blurb}
            </p>
          </button>
        ))}
      </section>

      <ProjectDetailModal
        open={Boolean(detail)}
        provider={detail?.provider ?? null}
        projectId={detail?.id ?? null}
        onClose={() => setDetail(null)}
      />
    </div>
  )
}
