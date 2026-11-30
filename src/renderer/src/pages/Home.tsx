import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Boxes,
  Clock,
  Compass,
  Download,
  ExternalLink,
  History,
  Newspaper,
  Play,
  Plus,
  Search,
  Server,
  Shirt,
  Sparkles,
  Square,
  TrendingUp,
  WifiOff
} from 'lucide-react'
import { useApp } from '../store'
import { RemoteImage } from '../components/RemoteImage'
import { Badge, Button, SectionHeading, Skeleton, Spinner } from '../components/ui'
import { AnimatedImage } from '../components/AnimatedImage'
import { SkinFace } from '../components/SkinFace'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { TiltCard } from '../components/TiltCard'
import { useCachedResource } from '../lib/cache'
import { cn, formatNumber, formatPlaytime, instanceIcon, loaderLabel, mediaUrl, timeAgo, totalPlaytime } from '../lib/utils'
import wordmark from '../assets/brand/wordmark.png'
import type { SearchHit, VersionSummary } from '@shared/types'

interface NewsItem {
  title: string
  link: string
  date: string
  summary: string
}

interface LatestVersions {
  release?: VersionSummary
  snapshot?: VersionSummary
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

export function HomePage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const instances = useApp((state) => state.instances)
  const navigate = useApp((state) => state.navigate)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const toast = useApp((state) => state.toast)
  const activeAccount = useApp((state) => state.activeAccount)
  const faces = useApp((state) => state.faces)
  const update = useApp((state) => state.update)
  const togglePalette = useApp((state) => state.togglePalette)
  const [detail, setDetail] = useState<SearchHit | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  // Every feed is cached: the dashboard paints from the last response and
  // refreshes behind it. When the network is gone the content stays visible.
  const news = useCachedResource<NewsItem[]>('home.news', () => window.api.news.list(), { ttlMs: 30 * MINUTE })
  const versions = useCachedResource<LatestVersions>(
    'home.versions',
    async () => {
      const [releases, snapshots] = await Promise.all([
        window.api.versions.list('release'),
        window.api.versions.list('snapshot')
      ])
      return { release: releases[0], snapshot: snapshots[0] }
    },
    { ttlMs: 6 * HOUR }
  )
  const packs = useCachedResource<SearchHit[]>(
    'home.modpacks',
    () => window.api.content.featured('modpack', 10).then((value) => value.hits),
    { ttlMs: 30 * MINUTE }
  )
  const changelog = useCachedResource<{ version: string; notes?: string }>(
    'home.changelog',
    () => window.api.updater.changelog(),
    { ttlMs: 6 * HOUR }
  )

  const ordered = useMemo(
    () => [...instances].sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created)),
    [instances]
  )
  const recent = ordered[0]
  const recentList = ordered.slice(0, 3)
  const mostPlayed = useMemo(
    () => [...instances].sort((a, b) => b.playtimeMs - a.playtimeMs)[0],
    [instances]
  )
  const running = instances.filter((instance) => instance.status === 'running')
  const updateReady = update.status === 'available' || update.status === 'downloaded'
  const offline = news.offline || versions.offline || packs.offline
  const latestRelease = versions.data?.release?.id
  const outdatedInstance = instances.find(
    (instance) => instance.loader !== 'vanilla' && latestRelease && instance.mcVersion !== latestRelease
  )
  const topNews = news.data?.[0]

  const play = async (id: string): Promise<void> => {
    setPlaying(id)
    try {
      await window.api.instances.play(id)
      await refreshInstances()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not launch the game')
    } finally {
      setPlaying(null)
    }
  }

  const stop = async (id: string): Promise<void> => {
    try {
      await window.api.instances.kill(id)
      await refreshInstances()
      toast('info', 'Minecraft stopped')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not stop the game')
    }
  }

  const greeting = (() => {
    const hour = new Date().getHours()
    if (hour < 5) return 'Playing late'
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  })()

  return (
    <div className="px-6 py-5">
      {offline && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-white/10 bg-ink-800 px-3 py-2 text-[11px] text-neutral-400">
          <WifiOff size={13} className="text-neutral-500" />
          You are offline. Showing the last saved information; everything refreshes when the connection returns.
        </div>
      )}

      {/* Hero: one clear action, the account and the launcher state. */}
      <section className="relative mb-6 overflow-hidden rounded-3xl border border-white/5 bg-ink-850">
        {recent && (recent.banner || instanceIcon(recent)) && (
          <AnimatedImage
            src={mediaUrl(recent.banner) ?? instanceIcon(recent)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.14]"
          />
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(120deg, rgba(10,7,18,0.97) 14%, rgba(10,7,18,0.74) 52%, rgba(10,7,18,0.95) 100%), radial-gradient(circle at 10% 0%, rgb(var(--accent) / 0.18), transparent 48%)'
          }}
        />
        <div className="relative flex flex-wrap items-end justify-between gap-6 p-6">
          <div className="min-w-0 max-w-2xl">
            <div className="mb-4 flex items-center gap-2.5">
              <img src={wordmark} alt="Unknow Launcher" className="h-5 w-auto max-w-[200px] object-contain object-left" draggable={false} />
              <span className="rounded-full border border-accent/25 bg-accent-soft px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-accent">
                {instances.length} {instances.length === 1 ? 'instance' : 'instances'}
              </span>
              {running.length > 0 && <Badge color="green">{running.length} running</Badge>}
            </div>
            <h1 className="font-display text-[30px] leading-[1.1] font-semibold tracking-tight text-white">
              {greeting}
              {activeAccount ? `, ${activeAccount.username}` : ''}
            </h1>
            <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed text-neutral-400">
              {recent
                ? `Pick up where you left off in ${recent.name}.`
                : 'Create your first instance and the launcher handles Java, files and mods.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {recent ? (
                <Button
                  variant={recent.status === 'running' ? 'danger' : 'primary'}
                  size="lg"
                  onClick={() => void (recent.status === 'running' ? stop(recent.id) : play(recent.id))}
                  disabled={playing === recent.id}
                >
                  {playing === recent.id ? (
                    <Spinner size={15} />
                  ) : recent.status === 'running' ? (
                    <Square size={14} fill="currentColor" />
                  ) : (
                    <Play size={15} fill="currentColor" />
                  )}
                  {recent.status === 'running' ? 'Stop' : playing === recent.id ? 'Launching…' : `Play ${recent.name}`}
                </Button>
              ) : (
                <Button variant="primary" size="lg" onClick={onCreate}>
                  <Plus size={15} /> Create your first instance
                </Button>
              )}
              <Button variant="secondary" size="lg" onClick={() => togglePalette(true)}>
                <Search size={14} /> Search &amp; commands
              </Button>
            </div>
            {recent && (
              <button
                onClick={() => navigate({ page: 'instance', instanceId: recent.id })}
                className="mt-4 flex items-center gap-1.5 text-[11px] text-neutral-500 transition-colors hover:text-accent"
              >
                <History size={11} /> Last played {timeAgo(recent.lastPlayed)} · {formatPlaytime(recent.playtimeMs)}
                <ArrowRight size={11} />
              </button>
            )}
          </div>

          <div className="flex min-w-[250px] flex-1 flex-col gap-2 sm:max-w-[320px]">
            <button
              onClick={() => navigate({ page: 'settings', section: 'accounts' })}
              className="panel-raised flex items-center gap-2.5 p-3 text-left transition-colors hover:border-white/15"
            >
              <SkinFace
                texture={activeAccount ? faces[activeAccount.id] : undefined}
                size={34}
                label={activeAccount?.username}
                className="rounded-lg border border-white/10 bg-ink-700"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-neutral-100">
                  {activeAccount?.username ?? 'No account yet'}
                </span>
                <span className="block truncate text-[10px] text-neutral-500">
                  {activeAccount
                    ? activeAccount.type === 'microsoft'
                      ? 'Microsoft account · renews automatically'
                      : 'Offline account'
                    : 'Add a Microsoft or offline account'}
                </span>
              </span>
              {activeAccount?.needsReauth ? <Badge color="red">Sign in</Badge> : <ArrowRight size={13} className="text-neutral-600" />}
            </button>

            <button
              onClick={() => navigate({ page: 'settings', section: 'updates' })}
              className="panel-raised flex items-center gap-2.5 p-3 text-left transition-colors hover:border-white/15"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Sparkles size={14} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-neutral-100">
                  {updateReady
                    ? update.status === 'downloaded'
                      ? 'Ready to install'
                      : `Launcher update v${update.version}`
                    : 'Launcher up to date'}
                </span>
                <span className="block truncate text-[10px] text-neutral-500">
                  {update.status === 'downloading'
                    ? `Downloading ${update.percent ?? 0}%`
                    : `Version ${changelog.data?.version ?? update.currentVersion ?? 'installed'}`}
                </span>
              </span>
              <ArrowRight size={13} className="text-neutral-600" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              <div className="panel px-3 py-2">
                <span className="flex items-center gap-1 text-[9.5px] uppercase tracking-wider text-neutral-600">
                  <Clock size={11} /> Playtime
                </span>
                <p className="tabular mt-0.5 text-[15px] font-semibold text-neutral-100">{formatPlaytime(totalPlaytime(instances))}</p>
              </div>
              <div className="panel px-3 py-2">
                <span className="flex items-center gap-1 text-[9.5px] uppercase tracking-wider text-neutral-600">
                  <Boxes size={11} /> Instances
                </span>
                <p className="tabular mt-0.5 text-[15px] font-semibold text-neutral-100">{instances.length}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* What is new, in two columns: the game and the launcher. */}
      <div className="mb-7 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <section>
          <SectionHeading title="What's new in Minecraft" subtitle="Official version manifest and news feed" />
          <div className="grid gap-2.5 md:grid-cols-2">
            {versions.loading ? (
              <>
                <Skeleton className="h-[172px]" />
                <Skeleton className="h-[172px]" />
              </>
            ) : (
              <>
                <div className="flex flex-col rounded-2xl border border-white/5 bg-ink-800 p-4">
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-neutral-600">Latest release</span>
                  <p className="tabular mt-1 font-display text-[26px] font-semibold leading-none text-white">
                    {versions.data?.release?.id ?? '—'}
                  </p>
                  <p className="mt-1 text-[10.5px] text-neutral-500">
                    {versions.data?.release
                      ? new Date(versions.data.release.releaseTime).toLocaleDateString('en-US', {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric'
                        })
                      : 'Unavailable'}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                    <Badge color="neutral">Snapshot {versions.data?.snapshot?.id ?? '—'}</Badge>
                    {latestRelease && <Badge color="accent">{instances.filter((entry) => entry.mcVersion === latestRelease).length} ready</Badge>}
                  </div>
                </div>
                {topNews ? (
                  <button
                    onClick={() => void window.api.app.openExternal(topNews.link)}
                    className="group flex flex-col rounded-2xl border border-accent/20 bg-accent/[0.04] p-4 text-left transition-colors hover:border-accent/40"
                  >
                    <span className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-accent">
                      <Newspaper size={11} /> Featured
                    </span>
                    <p className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-snug text-neutral-100">{topNews.title}</p>
                    <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-neutral-500">{topNews.summary}</p>
                    <span className="mt-auto flex items-center gap-1 pt-3 text-[10px] text-neutral-500 group-hover:text-accent">
                      Read on minecraft.net <ExternalLink size={9} />
                    </span>
                  </button>
                ) : (
                  <div className="flex flex-col justify-center rounded-2xl border border-white/5 bg-ink-800 p-4 text-[11px] text-neutral-500">
                    <Newspaper size={18} className="mb-2 text-neutral-700" />
                    No news right now. The version list above still comes from the official manifest.
                  </div>
                )}
              </>
            )}
          </div>
          {news.data && news.data.length > 1 && (
            <div className="mt-2.5 overflow-hidden rounded-2xl border border-white/5 bg-ink-800">
              {news.data.slice(1, 4).map((item, index) => (
                <button
                  key={`${item.link}-${index}`}
                  onClick={() => void window.api.app.openExternal(item.link)}
                  className="flex w-full items-start justify-between gap-3 border-b border-white/[0.04] px-3.5 py-2.5 text-left last:border-0 hover:bg-white/[0.02]"
                >
                  <span className="min-w-0">
                    <span className="line-clamp-1 text-[11.5px] font-medium text-neutral-200">{item.title}</span>
                    <span className="mt-0.5 block text-[9.5px] text-neutral-600">
                      {item.date ? new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Minecraft'}
                    </span>
                  </span>
                  <ExternalLink size={10} className="mt-1 shrink-0 text-neutral-700" />
                </button>
              ))}
            </div>
          )}
        </section>

        <section>
          <SectionHeading
            title="What's new in the launcher"
            subtitle={`Installed v${changelog.data?.version ?? update.currentVersion ?? '0.0.0'}`}
            action={
              updateReady ? (
                <Button variant="primary" size="sm" onClick={() => navigate({ page: 'settings', section: 'updates' })}>
                  {update.status === 'downloaded' ? 'Restart & install' : 'Update'}
                </Button>
              ) : undefined
            }
          />
          <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
            {changelog.loading ? (
              <div className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-20" />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge color={updateReady ? 'accent' : 'green'}>
                    {updateReady ? `v${update.version} available` : 'Up to date'}
                  </Badge>
                  <span className="text-[10px] text-neutral-600">
                    {update.status === 'downloading' ? `Downloading ${update.percent ?? 0}%` : 'Stable channel'}
                  </span>
                </div>
                <div className="mt-3 max-h-[168px] overflow-y-auto whitespace-pre-wrap text-[10.5px] leading-relaxed text-neutral-400">
                  {(changelog.data?.notes ?? update.notes ?? 'No release notes for this version.').slice(0, 1400)}
                </div>
                <div className="mt-3 flex gap-2">
                  <Button variant="ghost" size="xs" onClick={() => navigate({ page: 'settings', section: 'updates' })}>
                    All updates <ArrowRight size={10} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')}
                  >
                    Releases <ExternalLink size={9} />
                  </Button>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Your activity, with suggestions that come from real instance data. */}
      <section className="mb-7">
        <SectionHeading title="Your activity" subtitle="Built from this PC, never uploaded" />
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-white/5 bg-ink-800 p-3.5">
            <span className="text-[9.5px] uppercase tracking-wider text-neutral-600">Most played</span>
            <p className="mt-1 truncate text-[13px] font-medium text-neutral-100">{mostPlayed?.name ?? 'No sessions yet'}</p>
            <p className="tabular mt-0.5 text-[10.5px] text-neutral-500">
              {mostPlayed ? formatPlaytime(mostPlayed.playtimeMs) : 'Play something to start the count'}
            </p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-ink-800 p-3.5">
            <span className="text-[9.5px] uppercase tracking-wider text-neutral-600">Last session</span>
            <p className="mt-1 truncate text-[13px] font-medium text-neutral-100">
              {recent ? timeAgo(recent.lastPlayed) : '—'}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-neutral-500">{recent ? recent.name : 'Nothing to resume'}</p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-ink-800 p-3.5">
            <span className="text-[9.5px] uppercase tracking-wider text-neutral-600">Total playtime</span>
            <p className="tabular mt-1 text-[13px] font-medium text-neutral-100">{formatPlaytime(totalPlaytime(instances))}</p>
            <p className="mt-0.5 text-[10.5px] text-neutral-500">Across every instance</p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-ink-800 p-3.5">
            <span className="text-[9.5px] uppercase tracking-wider text-neutral-600">Suggestion</span>
            {updateReady ? (
              <>
                <p className="mt-1 text-[13px] font-medium text-neutral-100">Update is ready</p>
                <button
                  onClick={() => navigate({ page: 'settings', section: 'updates' })}
                  className="mt-0.5 text-[10.5px] text-accent hover:underline"
                >
                  Install v{update.version}
                </button>
              </>
            ) : outdatedInstance && latestRelease ? (
              <>
                <p className="mt-1 truncate text-[13px] font-medium text-neutral-100">{outdatedInstance.name}</p>
                <button
                  onClick={() => navigate({ page: 'instance', instanceId: outdatedInstance.id })}
                  className="mt-0.5 text-[10.5px] text-accent hover:underline"
                >
                  Runs {outdatedInstance.mcVersion}; {latestRelease} is out
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[13px] font-medium text-neutral-100">Everything is tidy</p>
                <p className="mt-0.5 text-[10.5px] text-neutral-500">No updates pending</p>
              </>
            )}
          </div>
        </div>
      </section>

      {recentList.length > 0 && (
        <section className="mb-7">
          <SectionHeading
            title="Recent instances"
            subtitle="One click back into whatever you played last"
            action={
              <button onClick={() => navigate({ page: 'instances' })} className="flex items-center gap-1 text-[11px] text-neutral-500 hover:text-accent">
                All instances <ArrowRight size={11} />
              </button>
            }
          />
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {recentList.map((instance) => {
              const isRunning = instance.status === 'running'
              return (
                <div
                  key={instance.id}
                  onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
                  className="card-hover group flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-white/5 bg-ink-800 p-2.5"
                >
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-ink-750">
                    {instanceIcon(instance) ? (
                      <AnimatedImage src={instanceIcon(instance)} className="h-full w-full object-cover" />
                    ) : (
                      <Boxes size={16} className="m-auto mt-3.5 text-neutral-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-neutral-100">{instance.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-600">
                      <span className="tabular rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-neutral-300">MC {instance.mcVersion}</span>
                      <span className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-neutral-300">{loaderLabel(instance.loader)}</span>
                      <span>{timeAgo(instance.lastPlayed)}</span>
                    </p>
                  </div>
                  <button
                    onClick={(event) => {
                      event.stopPropagation()
                      void (isRunning ? stop(instance.id) : play(instance.id))
                    }}
                    disabled={playing === instance.id}
                    title={isRunning ? 'Stop' : 'Play'}
                    aria-label={isRunning ? `Stop ${instance.name}` : `Play ${instance.name}`}
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white transition-colors',
                      isRunning ? 'bg-red-500 hover:bg-red-600' : 'bg-accent text-ink-950 hover:brightness-110'
                    )}
                  >
                    {playing === instance.id ? (
                      <Spinner size={13} />
                    ) : isRunning ? (
                      <Square size={12} fill="currentColor" />
                    ) : (
                      <Play size={13} fill="currentColor" />
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="mb-7">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {[
            { label: 'Browse content', description: 'Mods, packs, shaders', icon: <Download size={16} />, onClick: () => navigate({ page: 'browse' }) },
            { label: 'Discover', description: 'Modpacks and servers', icon: <TrendingUp size={16} />, onClick: () => navigate({ page: 'discover' }) },
            { label: 'Servers', description: 'Live status, one-click join', icon: <Server size={16} />, onClick: () => navigate({ page: 'servers' }) },
            { label: 'Skins', description: 'Change your look', icon: <Shirt size={16} />, onClick: () => navigate({ page: 'skins' }) }
          ].map((action) => (
            <button
              key={action.label}
              onClick={action.onClick}
              className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-ink-800 p-3 text-left transition-colors hover:border-accent/25 hover:bg-ink-750"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">{action.icon}</span>
              <span className="min-w-0">
                <span className="block truncate text-[12px] font-medium text-neutral-200">{action.label}</span>
                <span className="block truncate text-[10px] text-neutral-600">{action.description}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <SectionHeading
          title="Popular modpacks"
          subtitle="Curated from CurseForge and Modrinth"
          action={
            <button onClick={() => navigate({ page: 'discover' })} className="flex items-center gap-1 text-[11px] text-neutral-500 hover:text-accent">
              See all <ArrowRight size={11} />
            </button>
          }
        />
        {packs.loading ? (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-[148px]" />
            ))}
          </div>
        ) : (packs.data ?? []).length === 0 ? (
          <p className="rounded-xl border border-white/5 bg-ink-800 p-4 text-center text-[11px] text-neutral-500">
            Modpacks are unavailable right now. Your instances still work offline.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
            {(packs.data ?? []).slice(0, 6).map((pack) => (
              <TiltCard
                key={`${pack.provider}-${pack.id}`}
                onClick={() => setDetail(pack)}
                className="card-hover flex flex-col overflow-hidden rounded-xl border border-white/5 bg-ink-800 p-3 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <RemoteImage
                    src={pack.iconUrl}
                    seed={pack.name}
                    letter
                    rounded="rounded-lg"
                    className="h-11 w-11 shrink-0 border border-white/10"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-neutral-100">{pack.name}</p>
                    <p className="truncate text-[10px] text-neutral-500">by {pack.author}</p>
                  </div>
                </div>
                <p className="mt-2 line-clamp-2 min-h-[28px] text-[10px] leading-relaxed text-neutral-500">{pack.summary}</p>
                <div className="mt-2 flex items-center justify-between text-[9.5px] text-neutral-600">
                  <span className="tabular flex items-center gap-1"><Download size={9} /> {formatNumber(pack.downloads)}</span>
                  <Badge color={pack.provider === 'curseforge' ? 'orange' : 'green'}>{pack.provider === 'curseforge' ? 'CF' : 'MR'}</Badge>
                </div>
              </TiltCard>
            ))}
          </div>
        )}
      </section>

      <ProjectDetailModal
        open={Boolean(detail)}
        provider={detail?.provider ?? null}
        projectId={detail?.id ?? null}
        onClose={() => setDetail(null)}
        onInstalled={() => void refreshInstances()}
      />
    </div>
  )
}
