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
import { InstanceLogo } from '../components/InstanceLogo'
import { Button, Skeleton, Spinner } from '../components/ui'
import { SkinFace } from '../components/SkinFace'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { useCachedResource } from '../lib/cache'
import {
  cn,
  formatNumber,
  formatPlaytime,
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
    <section className={cn('rounded-[14px] border border-[#242832] bg-[#12151B]', className)}>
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
    <div className="flex min-h-7 items-center justify-between gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">
        {children}
      </p>
      {action}
    </div>
  )
}

/**
 * Home is the dashboard: what you played last, the main action, your
 * instances, and one short column of launcher and Minecraft facts. Flat
 * surfaces, hairline borders, gold accent; the only motion is a 150 ms fade.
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
    <div className="mx-auto w-full max-w-[1120px] px-6 py-6">
      {offline && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-[#242832] bg-[#12151B] px-4 py-2.5 text-[12px] text-[#8B909C]">
          <WifiOff size={14} className="shrink-0" />
          You are offline. Showing the last saved information.
        </div>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#8B909C]">{today}</p>
          <div className="mt-1.5 flex items-center gap-3">
            <h1 className="truncate font-display text-[24px] font-semibold leading-tight tracking-tight text-[#F4F5F7]">
              {greeting}
              {activeAccount ? `, ${activeAccount.username}` : ''}
            </h1>
            {running.length > 0 && (
              <span className="flex shrink-0 items-center gap-1.5 rounded-[18px] border border-[#4ADE80]/25 px-2.5 py-1 text-[11px] font-medium text-[#4ADE80]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
                {running.length} running
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#8B909C]">
            <span className="flex items-center gap-1.5">
              <Boxes size={12} />
              {instances.length} {instances.length === 1 ? 'instance' : 'instances'}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock size={12} />
              {formatPlaytime(totalPlaytime(instances))}
            </span>
            {mostPlayed && (
              <span className="hidden truncate sm:inline">Most played: {mostPlayed.name}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => togglePalette(true)}>
            <Search size={14} /> Search
          </Button>
          <Button variant="primary" onClick={onCreate}>
            <Plus size={14} strokeWidth={2.5} /> New instance
          </Button>
        </div>
      </header>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Panel className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">Instances</p>
          <p className="tabular mt-2 text-[22px] font-semibold leading-none text-[#F4F5F7]">{instances.length}</p>
        </Panel>
        <Panel className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">Playtime</p>
          <p className="tabular mt-2 truncate text-[22px] font-semibold leading-none text-[#F4F5F7]">
            {formatPlaytime(totalPlaytime(instances))}
          </p>
        </Panel>
        <Panel className="col-span-2 p-4 sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">Most played</p>
          <p className="mt-2 truncate text-[16px] font-semibold leading-tight text-[#F4F5F7]">
            {mostPlayed?.name ?? '—'}
          </p>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {recent ? (
            <Panel>
              <div className="flex items-center gap-4 p-5">
                <div className="relative shrink-0">
                  <InstanceLogo
                    instance={recent}
                    size="sm"
                    className="rounded-xl border border-[#242832]"
                  />
                  {recent.status === 'running' && (
                    <span className="absolute bottom-1 right-1 h-2.5 w-2.5 rounded-full bg-[#4ADE80] ring-2 ring-[#12151B]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">
                    Continue
                  </p>
                  <p className="mt-1 truncate text-[20px] font-semibold leading-tight text-[#F4F5F7]">
                    {recent.name}
                  </p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[12px] text-[#8B909C]">
                    <span>{loaderLabel(recent.loader)}</span>
                    <span className="text-[#242832]">·</span>
                    <span>MC {recent.mcVersion}</span>
                    <span className="text-[#242832]">·</span>
                    <span>{timeAgo(recent.lastPlayed)}</span>
                  </p>
                </div>
                <Button
                  variant={recent.status === 'running' ? 'danger' : 'primary'}
                  size="lg"
                  onClick={() => toggle(recent.id, recent.status === 'running')}
                  disabled={playing === recent.id}
                  className="shrink-0"
                >
                  {playing === recent.id ? (
                    <Spinner size={13} />
                  ) : recent.status === 'running' ? (
                    <Square size={12} fill="currentColor" />
                  ) : (
                    <Play size={13} fill="currentColor" />
                  )}
                  {recent.status === 'running' ? 'Stop' : 'Play'}
                </Button>
              </div>
              <div className="flex items-center gap-2.5 border-t border-[#1C1F26] px-5 py-2.5 text-[12px] text-[#8B909C]">
                <span className="tabular">{formatPlaytime(recent.playtimeMs)} played</span>
                <span className="text-[#242832]">·</span>
                <span>{recent.loader === 'vanilla' ? 'Vanilla' : 'Modded'}</span>
                <div className="flex-1" />
                <button
                  onClick={() => navigate({ page: 'instance', instanceId: recent.id })}
                  className="flex items-center gap-1.5 text-[12px] font-medium text-[#A7ACB8] transition-colors hover:text-[#F4F5F7]"
                >
                  Details <ArrowRight size={12} />
                </button>
              </div>
            </Panel>
          ) : (
            <Panel className="border-dashed p-6">
              <p className="text-[16px] font-semibold text-[#F4F5F7]">No instances yet</p>
              <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[#8B909C]">
                Create one and the launcher takes care of Java, the game files and every mod it
                needs.
              </p>
              <Button variant="primary" size="sm" className="mt-4" onClick={onCreate}>
                <Plus size={13} strokeWidth={2.5} /> Create instance
              </Button>
            </Panel>
          )}

          {recentList.length > 0 && (
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-[15px] font-semibold text-[#F4F5F7]">Instances</h2>
                <button
                  onClick={() => navigate({ page: 'instances' })}
                  className="flex items-center gap-1.5 text-[12px] font-medium text-[#A7ACB8] transition-colors hover:text-[#F4F5F7]"
                >
                  All <ArrowRight size={12} />
                </button>
              </div>
              <div className="overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
                {recentList.map((instance, index) => {
                  const isRunning = instance.status === 'running'
                  return (
                    <div
                      key={instance.id}
                      onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
                      className={cn(
                        'group flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white/[0.02]',
                        index > 0 && 'border-t border-[#1C1F26]'
                      )}
                    >
                      <InstanceLogo
                        instance={instance}
                        size="xs"
                        className="rounded-lg border border-[#242832]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-[#F4F5F7]">
                          {instance.name}
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#8B909C]">
                          <span className="rounded-md border border-[#242832] px-1.5 py-0.5 text-[#A7ACB8]">
                            MC {instance.mcVersion}
                          </span>
                          <span className="rounded-md border border-[#242832] px-1.5 py-0.5 text-[#A7ACB8]">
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
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                          isRunning
                            ? 'border-[#4ADE80]/30 text-[#4ADE80] hover:bg-[#4ADE80]/10'
                            : 'border-[#242832] text-[#A7ACB8] hover:border-accent/50 hover:text-accent'
                        )}
                      >
                        {playing === instance.id ? (
                          <Spinner size={12} />
                        ) : isRunning ? (
                          <Square size={11} fill="currentColor" />
                        ) : (
                          <Play size={12} fill="currentColor" />
                        )}
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          <Panel className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">
                Popular modpacks
              </p>
              <button
                onClick={() => navigate({ page: 'discover' })}
                className="flex items-center gap-1.5 text-[12px] font-medium text-[#A7ACB8] transition-colors hover:text-[#F4F5F7]"
              >
                See all <ArrowRight size={12} />
              </button>
            </div>
            {packs.loading ? (
              <div className="mt-3 space-y-2">
                <Skeleton className="h-11" />
                <Skeleton className="h-11" />
                <Skeleton className="h-11" />
              </div>
            ) : (packs.data ?? []).length === 0 ? (
              <p className="mt-2 pb-1 text-[12px] text-[#8B909C]">
                Modpacks are unavailable right now.
              </p>
            ) : (
              <div className="mt-2 space-y-1">
                {(packs.data ?? []).slice(0, 3).map((pack) => (
                  <button
                    key={`${pack.provider}-${pack.id}`}
                    onClick={() => setDetail(pack)}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <RemoteImage
                      src={pack.iconUrl}
                      seed={pack.name}
                      letter
                      rounded="rounded-lg"
                      className="h-9 w-9 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-[#F4F5F7]">
                        {pack.name}
                      </span>
                      <span className="block truncate text-[11px] text-[#8B909C]">
                        by {pack.author} · {formatNumber(pack.downloads)} downloads
                      </span>
                    </span>
                    <ArrowRight size={13} className="shrink-0 text-[#8B909C]" />
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel className="p-4">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  updateReady ? 'bg-accent' : 'bg-[#4ADE80]'
                )}
              />
              <p className="flex-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">
                Launcher
              </p>
              <span className="tabular text-[11px] text-[#8B909C]">v{version}</span>
            </div>
            <p className="mt-2 text-[14px] font-medium text-[#F4F5F7]">
              {updateReady
                ? update.status === 'downloaded'
                  ? 'Ready to install'
                  : `Update v${update.version} available`
                : 'Up to date'}
            </p>
            <p className="mt-1 text-[12px] text-[#8B909C]">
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
                className="mt-3 w-full"
                onClick={() => navigate({ page: 'settings', section: 'updates' })}
              >
                {update.status === 'downloaded' ? 'Restart & install' : 'Install update'}
              </Button>
            )}
          </Panel>

          <Panel className="p-4">
            <div className="flex items-center gap-1">
              <PanelLabel>Latest Minecraft</PanelLabel>
              <div className="flex-1" />
              <Sparkles size={13} className="text-[#8B909C]" />
            </div>
            {versions.loading ? (
              <Skeleton className="mt-2 h-7 w-20" />
            ) : (
              <>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="tabular font-display text-[22px] font-semibold leading-none text-[#F4F5F7]">
                    {versions.data?.release?.id ?? '—'}
                  </span>
                  <span className="text-[11px] text-[#8B909C]">release</span>
                </div>
                <p className="mt-2 text-[12px] text-[#8B909C]">
                  {versions.data?.release
                    ? new Date(versions.data.release.releaseTime).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric'
                      })
                    : 'Unavailable'}
                  <span className="text-[#242832]"> · </span>Snapshot{' '}
                  {versions.data?.snapshot?.id ?? '—'}
                </p>
                {latestRelease && (
                  <p className="mt-2 text-[12px] text-[#8B909C]">
                    {releaseCount} of {instances.length} instances on it
                  </p>
                )}
                {outdatedInstance && latestRelease && (
                  <button
                    onClick={() => navigate({ page: 'instance', instanceId: outdatedInstance.id })}
                    className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline"
                  >
                    <span className="truncate">
                      {outdatedInstance.name} runs {outdatedInstance.mcVersion}
                    </span>
                    <ArrowRight size={12} className="shrink-0" />
                  </button>
                )}
              </>
            )}
          </Panel>

          <Panel className="p-4">
            <PanelLabel
              action={
                <button
                  onClick={() =>
                    void window.api.app.openExternal('https://www.minecraft.net/en-us/news')
                  }
                  className="text-[#8B909C] transition-colors hover:text-[#F4F5F7]"
                  aria-label="Open Minecraft news"
                >
                  <ExternalLink size={13} />
                </button>
              }
            >
              News
            </PanelLabel>
            {news.loading ? (
              <div className="mt-2 space-y-2">
                <Skeleton className="h-5" />
                <Skeleton className="h-5" />
                <Skeleton className="h-5" />
              </div>
            ) : (news.data ?? []).length === 0 ? (
              <p className="mt-1 text-[12px] text-[#8B909C]">No news right now.</p>
            ) : (
              <div className="mt-1.5 space-y-0.5">
                {(news.data ?? []).slice(0, 3).map((item, index) => (
                  <button
                    key={`${item.link}-${index}`}
                    onClick={() => void window.api.app.openExternal(item.link)}
                    className="flex w-full items-start gap-2.5 rounded-lg px-1.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[12px] leading-snug text-[#F4F5F7]">
                        {item.title}
                      </span>
                      <span className="mt-1 block text-[11px] text-[#8B909C]">
                        {item.date
                          ? new Date(item.date).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric'
                            })
                          : 'Minecraft'}
                      </span>
                    </span>
                    <ExternalLink size={12} className="mt-0.5 shrink-0 text-[#8B909C]" />
                  </button>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="p-4">
            <PanelLabel>Account</PanelLabel>
            <button
              onClick={() => navigate({ page: 'settings', section: 'accounts' })}
              className="mt-2 flex w-full items-center gap-3 rounded-xl px-1.5 py-1.5 text-left transition-colors hover:bg-white/[0.03]"
            >
              <SkinFace
                texture={activeAccount ? faces[activeAccount.id] : undefined}
                size={32}
                label={activeAccount?.username}
                className="rounded-lg border border-[#242832] bg-[#1C1F26]"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[#F4F5F7]">
                  {activeAccount?.username ?? 'No account yet'}
                </span>
                <span className="block truncate text-[11px] text-[#8B909C]">
                  {activeAccount
                    ? activeAccount.type === 'microsoft'
                      ? 'Microsoft account'
                      : 'Offline account'
                    : 'Add Microsoft or offline'}
                </span>
              </span>
              <ArrowRight size={13} className="shrink-0 text-[#8B909C]" />
            </button>
          </Panel>
        </div>
      </div>

      <footer className="mt-6 border-t border-[#1C1F26] pt-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            {
              label: 'Browse content',
              icon: <Download size={14} />,
              onClick: () => navigate({ page: 'browse' })
            },
            {
              label: 'Discover',
              icon: <TrendingUp size={14} />,
              onClick: () => navigate({ page: 'discover' })
            },
            {
              label: 'Servers',
              icon: <Server size={14} />,
              onClick: () => navigate({ page: 'servers' })
            },
            {
              label: 'Skins',
              icon: <Shirt size={14} />,
              onClick: () => navigate({ page: 'skins' })
            }
          ].map((action) => (
            <button
              key={action.label}
              onClick={action.onClick}
              className="press-scale flex items-center gap-2 rounded-xl border border-[#242832] bg-[#12151B] px-3 py-2.5 text-[13px] text-[#A7ACB8] transition-colors hover:border-[#323845] hover:text-[#F4F5F7]"
            >
              <span className="text-[#8B909C]">{action.icon}</span>
              <span className="truncate">{action.label}</span>
            </button>
          ))}
        </div>
      </footer>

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
