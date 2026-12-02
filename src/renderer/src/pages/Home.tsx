import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Boxes,
  Clock,
  Download,
  ExternalLink,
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
import { Button, Skeleton, Spinner } from '../components/ui'
import { SkinFace } from '../components/SkinFace'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { useCachedResource } from '../lib/cache'
import {
  cn,
  formatNumber,
  formatPlaytime,
  instanceIcon,
  loaderLabel,
  timeAgo,
  totalPlaytime
} from '../lib/utils'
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

function Panel({
  children,
  className
}: {
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <section className={cn('rounded-xl border border-white/[0.07] bg-ink-850', className)}>
      {children}
    </section>
  )
}

function PanelLabel({
  children,
  action
}: {
  children: React.ReactNode
  action?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex h-7 items-center justify-between gap-2">
      <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-neutral-600">
        {children}
      </p>
      {action}
    </div>
  )
}

/**
 * Home is a dense dashboard: what you played last, your instances, and one
 * short column of launcher and Minecraft facts. Flat fills, hairlines and a
 * 4 px rhythm; the only motion is a 150 ms page fade.
 */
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
  const news = useCachedResource<NewsItem[]>('home.news', () => window.api.news.list(), {
    ttlMs: 30 * MINUTE
  })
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
  const recentList = ordered.slice(0, 4)
  const mostPlayed = useMemo(
    () => [...instances].sort((a, b) => b.playtimeMs - a.playtimeMs)[0],
    [instances]
  )
  const running = instances.filter((instance) => instance.status === 'running')
  const updateReady = update.status === 'available' || update.status === 'downloaded'
  const offline = news.offline || versions.offline || packs.offline
  const latestRelease = versions.data?.release?.id
  const outdatedInstance = instances.find(
    (instance) =>
      instance.loader !== 'vanilla' && latestRelease && instance.mcVersion !== latestRelease
  )
  const version = changelog.data?.version ?? update.currentVersion ?? '0.0.0'
  const releaseCount = latestRelease
    ? instances.filter((instance) => instance.mcVersion === latestRelease).length
    : 0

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

  const toggle = (id: string, isRunning: boolean): void => {
    void (isRunning ? stop(id) : play(id))
  }

  const greeting = (() => {
    const hour = new Date().getHours()
    if (hour < 5) return 'Playing late'
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  })()

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric'
  })

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-3.5">
      {offline && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-white/[0.07] bg-ink-850 px-2.5 py-1.5 text-[10.5px] text-neutral-500">
          <WifiOff size={11} className="shrink-0 text-neutral-600" />
          You are offline. Showing the last saved information.
        </div>
      )}

      <header className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] uppercase tracking-[0.16em] text-neutral-600">{today}</p>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="truncate font-display text-[20px] font-semibold leading-tight tracking-tight text-white">
              {greeting}
              {activeAccount ? `, ${activeAccount.username}` : ''}
            </h1>
            {running.length > 0 && (
              <span className="flex shrink-0 items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-400">
                <span className="h-1 w-1 rounded-full bg-emerald-400" />
                {running.length} running
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-neutral-600">
            <span className="flex items-center gap-1">
              <Boxes size={9} />
              {instances.length} {instances.length === 1 ? 'instance' : 'instances'}
            </span>
            <span className="flex items-center gap-1">
              <Clock size={9} />
              {formatPlaytime(totalPlaytime(instances))}
            </span>
            {mostPlayed && (
              <span className="hidden truncate sm:inline">Most played: {mostPlayed.name}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" onClick={() => togglePalette(true)}>
            <Search size={12} /> Search
          </Button>
          <Button variant="primary" onClick={onCreate}>
            <Plus size={12} strokeWidth={2.5} /> New instance
          </Button>
        </div>
      </header>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="min-w-0 space-y-3">
          {recent ? (
            <Panel>
              <div className="flex items-center gap-2.5 p-3">
                <div className="relative h-10 w-10 shrink-0">
                  <RemoteImage
                    src={instanceIcon(recent)}
                    seed={recent.name}
                    letter
                    rounded="rounded-lg"
                    className="h-full w-full border border-white/10"
                  />
                  {recent.status === 'running' && (
                    <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-ink-850" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-neutral-600">
                    Continue
                  </p>
                  <p className="mt-0.5 truncate text-[13.5px] font-semibold leading-tight text-white">
                    {recent.name}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-neutral-500">
                    <span>{loaderLabel(recent.loader)}</span>
                    <span className="text-neutral-700">·</span>
                    <span>MC {recent.mcVersion}</span>
                    <span className="text-neutral-700">·</span>
                    <span>{timeAgo(recent.lastPlayed)}</span>
                  </p>
                </div>
                <Button
                  variant={recent.status === 'running' ? 'danger' : 'primary'}
                  onClick={() => toggle(recent.id, recent.status === 'running')}
                  disabled={playing === recent.id}
                  className="shrink-0"
                >
                  {playing === recent.id ? (
                    <Spinner size={11} />
                  ) : recent.status === 'running' ? (
                    <Square size={10} fill="currentColor" />
                  ) : (
                    <Play size={11} fill="currentColor" />
                  )}
                  {recent.status === 'running' ? 'Stop' : 'Play'}
                </Button>
              </div>
              <div className="flex items-center gap-2 border-t border-white/[0.05] px-3 py-1.5 text-[9.5px] text-neutral-600">
                <span className="tabular">{formatPlaytime(recent.playtimeMs)} played</span>
                <span className="text-neutral-700">·</span>
                <span>{recent.loader === 'vanilla' ? 'Vanilla' : 'Modded'}</span>
                <div className="flex-1" />
                <button
                  onClick={() => navigate({ page: 'instance', instanceId: recent.id })}
                  className="flex items-center gap-1 text-neutral-500 transition-colors hover:text-neutral-200"
                >
                  Details <ArrowRight size={9} />
                </button>
              </div>
            </Panel>
          ) : (
            <Panel className="border-dashed p-4">
              <p className="text-[12px] font-medium text-neutral-200">No instances yet</p>
              <p className="mt-0.5 max-w-md text-[10.5px] leading-relaxed text-neutral-500">
                Create one and the launcher takes care of Java, the game files and every mod it
                needs.
              </p>
              <Button variant="primary" size="sm" className="mt-2.5" onClick={onCreate}>
                <Plus size={11} strokeWidth={2.5} /> Create instance
              </Button>
            </Panel>
          )}

          {recentList.length > 0 && (
            <section>
              <div className="mb-1.5 flex h-6 items-center justify-between">
                <h2 className="text-[11px] font-semibold text-neutral-300">Instances</h2>
                <button
                  onClick={() => navigate({ page: 'instances' })}
                  className="flex items-center gap-1 text-[10px] text-neutral-500 transition-colors hover:text-neutral-200"
                >
                  All <ArrowRight size={9} />
                </button>
              </div>
              <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-ink-850">
                {recentList.map((instance, index) => {
                  const isRunning = instance.status === 'running'
                  const icon = instanceIcon(instance)
                  return (
                    <div
                      key={instance.id}
                      onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
                      className={cn(
                        'group flex cursor-pointer items-center gap-2.5 px-3 py-1.5 transition-colors hover:bg-white/[0.03]',
                        index > 0 && 'border-t border-white/[0.04]'
                      )}
                    >
                      <RemoteImage
                        src={icon}
                        seed={instance.name}
                        letter
                        rounded="rounded"
                        className="h-6 w-6 shrink-0 border border-white/10"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11.5px] font-medium text-neutral-200">
                          {instance.name}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[9px] text-neutral-600">
                          <span className="rounded bg-white/[0.06] px-1 py-0.5 text-neutral-400">
                            MC {instance.mcVersion}
                          </span>
                          <span className="rounded bg-white/[0.06] px-1 py-0.5 text-neutral-400">
                            {loaderLabel(instance.loader)}
                          </span>
                          <span className="hidden truncate sm:inline">
                            {timeAgo(instance.lastPlayed)}
                          </span>
                        </p>
                      </div>
                      <button
                        onClick={(event) => {
                          event.stopPropagation()
                          toggle(instance.id, isRunning)
                        }}
                        disabled={playing === instance.id}
                        title={isRunning ? 'Stop' : 'Play'}
                        aria-label={isRunning ? `Stop ${instance.name}` : `Play ${instance.name}`}
                        className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors',
                          isRunning
                            ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400 hover:bg-emerald-400/20'
                            : 'border-white/10 text-neutral-500 hover:border-accent/40 hover:bg-accent/10 hover:text-accent'
                        )}
                      >
                        {playing === instance.id ? (
                          <Spinner size={10} />
                        ) : isRunning ? (
                          <Square size={9} fill="currentColor" />
                        ) : (
                          <Play size={10} fill="currentColor" />
                        )}
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {[
              {
                label: 'Browse content',
                icon: <Download size={12} />,
                onClick: () => navigate({ page: 'browse' })
              },
              {
                label: 'Discover',
                icon: <TrendingUp size={12} />,
                onClick: () => navigate({ page: 'discover' })
              },
              {
                label: 'Servers',
                icon: <Server size={12} />,
                onClick: () => navigate({ page: 'servers' })
              },
              {
                label: 'Skins',
                icon: <Shirt size={12} />,
                onClick: () => navigate({ page: 'skins' })
              }
            ].map((action) => (
              <button
                key={action.label}
                onClick={action.onClick}
                className="press-scale flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-ink-850 px-2.5 py-2 text-[11px] text-neutral-400 transition-colors hover:border-white/15 hover:bg-ink-800 hover:text-neutral-200"
              >
                <span className="text-neutral-600">{action.icon}</span>
                <span className="truncate">{action.label}</span>
              </button>
            ))}
          </div>

          <Panel className="p-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-neutral-600">
                Popular modpacks
              </p>
              <button
                onClick={() => navigate({ page: 'discover' })}
                className="flex items-center gap-1 text-[10px] text-neutral-500 transition-colors hover:text-neutral-200"
              >
                See all <ArrowRight size={9} />
              </button>
            </div>
            {packs.loading ? (
              <div className="mt-1.5 space-y-1.5">
                <Skeleton className="h-9" />
                <Skeleton className="h-9" />
                <Skeleton className="h-9" />
              </div>
            ) : (packs.data ?? []).length === 0 ? (
              <p className="px-1 py-2 text-[10px] text-neutral-600">
                Modpacks are unavailable right now.
              </p>
            ) : (
              <div className="mt-1">
                {(packs.data ?? []).slice(0, 3).map((pack) => (
                  <button
                    key={`${pack.provider}-${pack.id}`}
                    onClick={() => setDetail(pack)}
                    className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <RemoteImage
                      src={pack.iconUrl}
                      seed={pack.name}
                      letter
                      rounded="rounded"
                      className="h-7 w-7 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-medium text-neutral-200">
                        {pack.name}
                      </span>
                      <span className="block truncate text-[9.5px] text-neutral-600">
                        by {pack.author} · {formatNumber(pack.downloads)} downloads
                      </span>
                    </span>
                    <ArrowRight size={10} className="shrink-0 text-neutral-700" />
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-3">
          <Panel className="p-3">
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  updateReady ? 'bg-accent' : 'bg-emerald-400'
                )}
              />
              <p className="flex-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-neutral-600">
                Launcher
              </p>
              <span className="text-[9.5px] text-neutral-600">v{version}</span>
            </div>
            <p className="mt-1.5 text-[11.5px] font-medium text-white">
              {updateReady
                ? update.status === 'downloaded'
                  ? 'Ready to install'
                  : `Update v${update.version} available`
                : 'Up to date'}
            </p>
            <p className="mt-0.5 text-[10px] text-neutral-500">
              {update.status === 'downloading'
                ? `Downloading ${update.percent ?? 0}%`
                : updateReady
                  ? 'Restart to finish'
                  : 'Stable channel'}
            </p>
            {updateReady && (
              <Button
                variant="primary"
                size="sm"
                className="mt-2 w-full"
                onClick={() => navigate({ page: 'settings', section: 'updates' })}
              >
                {update.status === 'downloaded' ? 'Restart & install' : 'Install update'}
              </Button>
            )}
          </Panel>

          <Panel className="p-3">
            <div className="flex items-center gap-1">
              <PanelLabel>Latest Minecraft</PanelLabel>
              <div className="flex-1" />
              <Sparkles size={10} className="text-neutral-700" />
            </div>
            {versions.loading ? (
              <Skeleton className="mt-1.5 h-6 w-16" />
            ) : (
              <>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="tabular font-display text-[17px] font-semibold leading-none text-white">
                    {versions.data?.release?.id ?? '—'}
                  </span>
                  <span className="text-[9px] text-neutral-600">release</span>
                </div>
                <p className="mt-1 text-[10px] text-neutral-500">
                  {versions.data?.release
                    ? new Date(versions.data.release.releaseTime).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric'
                      })
                    : 'Unavailable'}
                  <span className="text-neutral-700"> · </span>Snapshot{' '}
                  {versions.data?.snapshot?.id ?? '—'}
                </p>
                {latestRelease && (
                  <p className="mt-1.5 text-[10px] text-neutral-500">
                    {releaseCount} of {instances.length} instances on it
                  </p>
                )}
                {outdatedInstance && latestRelease && (
                  <button
                    onClick={() => navigate({ page: 'instance', instanceId: outdatedInstance.id })}
                    className="mt-1.5 flex items-center gap-1 text-[10px] text-accent hover:underline"
                  >
                    <span className="truncate">
                      {outdatedInstance.name} runs {outdatedInstance.mcVersion}
                    </span>
                    <ArrowRight size={9} className="shrink-0" />
                  </button>
                )}
              </>
            )}
          </Panel>

          <Panel className="p-3">
            <PanelLabel
              action={
                <button
                  onClick={() =>
                    void window.api.app.openExternal('https://www.minecraft.net/en-us/news')
                  }
                  className="text-neutral-600 transition-colors hover:text-neutral-300"
                  aria-label="Open Minecraft news"
                >
                  <ExternalLink size={10} />
                </button>
              }
            >
              News
            </PanelLabel>
            {news.loading ? (
              <div className="mt-1.5 space-y-1.5">
                <Skeleton className="h-4" />
                <Skeleton className="h-4" />
                <Skeleton className="h-4" />
              </div>
            ) : (news.data ?? []).length === 0 ? (
              <p className="py-1 text-[10px] text-neutral-600">No news right now.</p>
            ) : (
              <div className="mt-1">
                {(news.data ?? []).slice(0, 3).map((item, index) => (
                  <button
                    key={`${item.link}-${index}`}
                    onClick={() => void window.api.app.openExternal(item.link)}
                    className="flex w-full items-start gap-2 rounded-md py-1.5 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[10.5px] leading-snug text-neutral-300">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-[9px] text-neutral-600">
                        {item.date
                          ? new Date(item.date).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric'
                            })
                          : 'Minecraft'}
                      </span>
                    </span>
                    <ExternalLink size={9} className="mt-0.5 shrink-0 text-neutral-700" />
                  </button>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="p-3">
            <PanelLabel>Account</PanelLabel>
            <button
              onClick={() => navigate({ page: 'settings', section: 'accounts' })}
              className="mt-1 flex w-full items-center gap-2 rounded-md py-1 text-left transition-colors hover:bg-white/[0.03]"
            >
              <SkinFace
                texture={activeAccount ? faces[activeAccount.id] : undefined}
                size={26}
                label={activeAccount?.username}
                className="rounded border border-white/10 bg-ink-800"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-medium text-neutral-200">
                  {activeAccount?.username ?? 'No account yet'}
                </span>
                <span className="block truncate text-[9.5px] text-neutral-600">
                  {activeAccount
                    ? activeAccount.type === 'microsoft'
                      ? 'Microsoft account'
                      : 'Offline account'
                    : 'Add Microsoft or offline'}
                </span>
              </span>
              <ArrowRight size={10} className="shrink-0 text-neutral-700" />
            </button>
          </Panel>
        </div>
      </div>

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
