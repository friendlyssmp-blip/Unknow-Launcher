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
import { RemoteImage } from '../components/RemoteImage'
import { ProviderBadge } from '../components/ProviderIcon'
import { useCachedResource } from '../lib/cache'
import { useTilt } from '../lib/useTilt'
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
  const tilt = useTilt(7)
  const loader = hit.loaders[0]
  return (
    <div
      ref={tilt.ref}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onClick()
        }
      }}
      title={hit.name}
      className="tilt-card card-hover group flex h-full min-w-0 cursor-pointer flex-col rounded-[14px] border border-[#242832] bg-[#12151B] p-[14px] text-left"
    >
      <span className="tilt-shine" aria-hidden="true" />
      <div ref={ref} className="tilt-icon relative flex h-[100px] w-full shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[#1C1F26]">
        <RemoteImage
          src={hit.iconUrl}
          seed={hit.name}
          letter
          rounded="rounded-[10px]"
          className="h-16 w-16"
        />
        {loading && !banner && <div aria-hidden className="hidden" />}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col pt-[14px]">
        <p className="truncate text-[15px] font-semibold text-[#F4F5F7]" title={hit.name}>
          {hit.name}
        </p>
        <p className="truncate text-[13px] text-[#8B909C]" title={`by ${hit.author}`}>
          by {hit.author}
        </p>
        <p className="mt-0.5 text-[12px] text-[#8B909C]">{formatNumber(hit.downloads)} downloads</p>
      </div>
    </div>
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
        <div className="stagger-grid grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[190px]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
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
    <div className="px-10 pb-8">
      <div className="mb-5 mt-7 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-semibold leading-tight text-[#F4F5F7]">Discover</h1>
          <p className="mt-1 text-[13px] text-[#8B909C]">Modpacks to start and servers to join</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Select
            value={mcVersion}
            onChange={(event) => setMcVersion(event.target.value)}
            className="h-11 w-[160px] rounded-[12px] bg-transparent text-[14px]"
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
            className="h-11 w-[150px] rounded-[12px] bg-transparent text-[14px]"
            aria-label="Mod loader filter"
          >
            <option value="all">All loaders</option>
            <option value="fabric">Fabric</option>
            <option value="forge">Forge</option>
            <option value="neoforge">NeoForge</option>
            <option value="quilt">Quilt</option>
          </Select>
          <Button variant="secondary" onClick={refreshAll}>
            <RefreshCw size={15} className={anyLoading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>
      </div>

      {failure && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-[#F87171]/20 bg-[#F87171]/[0.06] px-4 py-3">
          <AlertTriangle size={15} className="shrink-0 text-[#F87171]" />
          <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[#F87171]">{failure}</p>
          <Button variant="secondary" size="sm" onClick={refreshAll}>
            <RefreshCw size={12} /> Retry
          </Button>
        </div>
      )}

      {/* Featured pack: deterministic by date, so it changes every day without
          depending on the order the provider happened to answer. */}
      <section className="relative mb-8 overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
        <div className="relative flex flex-wrap items-center justify-between gap-6 p-7">
          <div className="min-w-0 max-w-xl">
            <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-[#8B909C]">
              FEATURED TODAY
            </span>
            {trending.loading ? (
              <>
                <Skeleton className="mt-3 h-8 w-64" />
                <Skeleton className="mt-2 h-4 w-full" />
              </>
            ) : hero ? (
              <>
                <h2 className="mt-2 font-display text-[26px] font-semibold leading-tight text-[#F4F5F7]">
                  {hero.name}
                </h2>
                <p className="mt-1 text-[13px] text-[#8B909C]">
                  by {hero.author} · {formatNumber(hero.downloads)} downloads
                  {hero.versions[0] ? ` · MC ${hero.versions[0]}` : ''}
                </p>
              </>
            ) : (
              <p className="mt-2 text-[12px] text-[#A7ACB8]">
                No modpacks available right now. Try again in a moment.
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {hero && (
              <Button variant="primary" onClick={() => setDetail(hero)}>
                View pack
              </Button>
            )}
            <Button variant="secondary" onClick={() => goBrowse({ page: 'browse' })}>
              Browse everything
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
              className="flex items-center gap-1 text-[11px] text-[#8B909C] hover:text-accent"
            >
              All servers <ArrowRight size={11} />
            </button>
          }
        />
        {servers.loading ? (
          <div className="stagger-grid grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-[86px]" />
            ))}
          </div>
        ) : serverList.length === 0 ? (
          <p className="rounded-xl border border-[#242832] bg-[#12151B] p-4 text-center text-[11px] text-[#8B909C]">
            The featured server list is unavailable right now.
          </p>
        ) : (
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {topServers.map((server) => (
              <button
                key={server.id}
                onClick={() => navigate({ page: 'servers' })}
                className="card-hover flex flex-col rounded-xl border border-[#242832] bg-[#12151B] p-3 text-left"
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/10 text-accent">
                    <Server size={13} />
                  </span>
                  <span className="min-w-0 truncate text-[12px] font-medium text-[#F4F5F7]">
                    {server.name}
                  </span>
                </span>
                <span className="mt-1 truncate text-[10px] text-[#6B707C]">{server.address}</span>
                <span className="mt-1 flex items-center gap-2 text-[9.5px] text-[#8B909C]">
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

      <section className="stagger-grid mb-4 grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
        {COLLECTIONS.map((collection) => (
          <button
            key={collection.slug}
            onClick={() => goBrowse({ page: 'browse', query: collection.query })}
            className="rounded-[14px] border border-[#242832] bg-[#12151B] p-3.5 text-left transition-colors hover:border-[#323845]"
          >
            <p className="text-[12px] font-semibold text-[#F4F5F7]">{collection.title}</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-[#8B909C]">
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
