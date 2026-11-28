import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Boxes,
  Clock,
  Compass,
  Download,
  ExternalLink,
  Newspaper,
  Play,
  Plus,
  Search,
  Server,
  Shirt,
  Sparkles,
  Square,
  TrendingUp
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, SectionHeading, Skeleton, Spinner } from '../components/ui'
import { AnimatedImage } from '../components/AnimatedImage'
import { SkinFace } from '../components/SkinFace'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { TiltCard } from '../components/TiltCard'
import { cn, formatNumber, formatPlaytime, instanceIcon, loaderLabel, mediaUrl, timeAgo, totalPlaytime } from '../lib/utils'
import wordmark from '../assets/brand/wordmark.png'
import type { SearchHit } from '@shared/types'

interface NewsItem {
  title: string
  link: string
  date: string
  summary: string
}

export function HomePage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const instances = useApp((state) => state.instances)
  const navigate = useApp((state) => state.navigate)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const toast = useApp((state) => state.toast)
  const activeAccount = useApp((state) => state.activeAccount)
  const faces = useApp((state) => state.faces)
  const update = useApp((state) => state.update)
  const togglePalette = useApp((state) => state.togglePalette)
  const [modpacks, setModpacks] = useState<SearchHit[]>([])
  const [news, setNews] = useState<NewsItem[]>([])
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<SearchHit | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  const ordered = [...instances].sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created))
  const recent = ordered[0]
  const recentList = ordered.slice(0, 3)
  const updateReady = update.status === 'available' || update.status === 'downloaded'

  useEffect(() => {
    window.api.news
      .list()
      .then(setNews)
      .catch(() => setNews([]))
    setLoading(true)
    window.api.content
      .featured('modpack', 10)
      .then((value) => setModpacks(value.hits))
      .catch(() => setModpacks([]))
      .finally(() => setLoading(false))
  }, [])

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
      {/* Hero: the launcher's own identity, the last played instance and the
          state of the account and updates in one screen. */}
      <section className="relative mb-6 overflow-hidden rounded-3xl border border-white/5 bg-ink-850">
        {recent && (recent.banner || instanceIcon(recent)) && (
          <AnimatedImage
            src={mediaUrl(recent.banner) ?? instanceIcon(recent)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.16]"
          />
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(120deg, rgba(13,12,10,0.96) 12%, rgba(13,12,10,0.72) 48%, rgba(13,12,10,0.94) 100%), radial-gradient(circle at 12% 0%, rgb(var(--accent) / 0.16), transparent 46%)'
          }}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-6 p-6">
          <div className="min-w-0 max-w-xl">
            <div className="mb-4 flex items-center gap-2.5">
              <img src={wordmark} alt="Unknow Launcher" className="h-6 w-auto max-w-[220px] object-contain object-left" draggable={false} />
              <span className="rounded-full border border-accent/25 bg-accent-soft px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-accent">
                {instances.length} {instances.length === 1 ? 'instance' : 'instances'}
              </span>
            </div>
            <h1 className="font-display text-[26px] leading-tight font-semibold text-white">
              {greeting}
              {activeAccount ? `, ${activeAccount.username}` : ''}
            </h1>
            <p className="mt-1.5 max-w-lg text-[12.5px] leading-relaxed text-neutral-400">
              Every Minecraft version, loader and modpack in one place. CurseForge and Modrinth content installs with
              dependencies resolved automatically.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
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
                  {recent.status === 'running'
                    ? 'Stop'
                    : playing === recent.id
                      ? 'Launching...'
                      : `Play ${recent.name}`}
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
                className="mt-3 flex items-center gap-1.5 text-[11px] text-neutral-500 transition-colors hover:text-accent"
              >
                Last played {timeAgo(recent.lastPlayed)} · {formatPlaytime(recent.playtimeMs)}
                <ArrowRight size={11} />
              </button>
            )}
          </div>

          <div className="flex min-w-[260px] flex-1 flex-col gap-2 sm:max-w-[330px]">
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
                      ? activeAccount.needsReauth
                        ? 'Session expired — sign in again'
                        : 'Microsoft account'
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
                  {updateReady ? `Update available — v${update.version}` : 'Launcher up to date'}
                </span>
                <span className="block truncate text-[10px] text-neutral-500">
                  {update.status === 'downloading'
                    ? `Downloading ${update.percent ?? 0}%`
                    : update.status === 'downloaded'
                      ? 'Ready — restarting the launcher'
                      : `Version ${update.currentVersion ?? 'installed'}`}
                </span>
              </span>
              <ArrowRight size={13} className="text-neutral-600" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Playtime', value: formatPlaytime(totalPlaytime(instances)), icon: <Clock size={12} /> },
                { label: 'Shown as Fabric', value: String(instances.filter((entry) => entry.loader === 'fabric' || entry.loader === 'legacyfabric').length), icon: <Boxes size={12} /> }
              ].map((stat) => (
                <div key={stat.label} className="panel px-3 py-2">
                  <span className="flex items-center gap-1 text-[9.5px] uppercase tracking-wider text-neutral-600">
                    {stat.icon} {stat.label}
                  </span>
                  <p className="mt-0.5 font-display text-[15px] font-semibold text-neutral-100">{stat.value}</p>
                </div>
              ))}
            </div>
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
              const running = instance.status === 'running'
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
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-600">
                      <span className="rounded bg-white/5 px-1.5 py-0.5 text-neutral-400">MC {instance.mcVersion}</span>
                      <span className="rounded bg-white/5 px-1.5 py-0.5 text-neutral-400">{loaderLabel(instance.loader)}</span>
                      <span>{timeAgo(instance.lastPlayed)}</span>
                    </p>
                  </div>
                  <button
                    onClick={(event) => {
                      event.stopPropagation()
                      void (running ? stop(instance.id) : play(instance.id))
                    }}
                    disabled={playing === instance.id}
                    title={running ? 'Stop' : 'Play'}
                    aria-label={running ? `Stop ${instance.name}` : `Play ${instance.name}`}
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white transition-colors',
                      running ? 'bg-red-500 hover:bg-red-600' : 'bg-accent text-ink-950 hover:brightness-110'
                    )}
                  >
                    {playing === instance.id ? (
                      <Spinner size={13} />
                    ) : running ? (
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
            { label: 'Discover', description: 'Trending projects', icon: <TrendingUp size={16} />, onClick: () => navigate({ page: 'discover' }) },
            { label: 'Servers', description: 'Ping & auto-join', icon: <Server size={16} />, onClick: () => navigate({ page: 'servers' }) },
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

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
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
          {loading ? (
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-[148px]" />)}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
              {modpacks.slice(0, 6).map((pack) => (
                <TiltCard
                  key={`${pack.provider}-${pack.id}`}
                  onClick={() => setDetail(pack)}
                  className="card-hover flex flex-col overflow-hidden rounded-xl border border-white/5 bg-ink-800 p-3 text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="checker h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-white/10">
                      {pack.iconUrl ? <img src={pack.iconUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-semibold text-neutral-100">{pack.name}</p>
                      <p className="truncate text-[10px] text-neutral-500">by {pack.author}</p>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 min-h-[28px] text-[10px] leading-relaxed text-neutral-500">{pack.summary}</p>
                  <div className="mt-2 flex items-center justify-between text-[9.5px] text-neutral-600">
                    <span className="flex items-center gap-1"><Download size={9} /> {formatNumber(pack.downloads)}</span>
                    <Badge color={pack.provider === 'curseforge' ? 'orange' : 'green'}>{pack.provider === 'curseforge' ? 'CF' : 'MR'}</Badge>
                  </div>
                </TiltCard>
              ))}
            </div>
          )}
        </section>

        <section>
          <SectionHeading title="Minecraft news" subtitle="Latest from the official feed" />
          <div className="overflow-hidden rounded-xl border border-white/5 bg-ink-800">
            {news.length === 0 ? (
              <div className="flex flex-col items-center py-10 text-center">
                <Newspaper size={22} className="text-neutral-700" />
                <p className="mt-2 text-[11px] text-neutral-500">News is unavailable right now</p>
              </div>
            ) : (
              news.slice(0, 5).map((item, index) => (
                <button
                  key={`${item.link}-${index}`}
                  onClick={() => void window.api.app.openExternal(item.link)}
                  className={cn(
                    'flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.03]',
                    index > 0 && 'border-t border-white/[0.04]'
                  )}
                >
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent/70" />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[11.5px] font-medium text-neutral-200">{item.title}</span>
                    <span className="mt-0.5 block text-[9.5px] text-neutral-600">
                      {item.date ? new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Minecraft'}
                    </span>
                  </span>
                  <ExternalLink size={10} className="mt-1 shrink-0 text-neutral-700" />
                </button>
              ))
            )}
          </div>
        </section>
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
