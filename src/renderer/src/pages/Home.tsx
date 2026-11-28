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
  Server,
  Shirt,
  Sparkles,
  Square,
  TrendingUp
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, SectionHeading, Skeleton, Spinner } from '../components/ui'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { cn, formatNumber, formatPlaytime, instanceIcon, timeAgo, totalPlaytime } from '../lib/utils'
import wordmark from '../assets/brand/wordmark.png'
import type { SearchHit } from '@shared/types'

interface NewsItem {
  title: string
  link: string
  date: string
  summary: string
}

export function HomePage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const { instances, navigate, refreshInstances, toast, activeAccount } = useApp()
  const [modpacks, setModpacks] = useState<SearchHit[]>([])
  const [news, setNews] = useState<NewsItem[]>([])
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<SearchHit | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  const recent = [...instances].sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created))[0]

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
      <div className="relative mb-6 overflow-hidden rounded-2xl border border-white/5 bg-gradient-to-br from-[#241a16] via-ink-850 to-ink-900 p-6">
        <div
          className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full opacity-30 blur-3xl"
          style={{ background: 'radial-gradient(circle, rgb(var(--accent)) 0%, transparent 70%)' }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="max-w-xl">
            <img
              src={wordmark}
              alt="Unknow Launcher"
              className="mb-3 h-6 w-auto max-w-[240px] object-contain object-left"
              draggable={false}
            />
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              {greeting}{activeAccount ? `, ${activeAccount.username}` : ''}
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-neutral-400">
              Manage every Minecraft version, mod loader and modpack from one place. CurseForge and Modrinth content
              installs with dependencies resolved automatically.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {recent ? (
                <Button
                  variant={recent.status === 'running' ? 'danger' : 'primary'}
                  onClick={() => void (recent.status === 'running' ? stop(recent.id) : play(recent.id))}
                  disabled={playing === recent.id}
                >
                  {playing === recent.id ? (
                    <Spinner size={14} />
                  ) : recent.status === 'running' ? (
                    <Square size={13} fill="currentColor" />
                  ) : (
                    <Play size={14} fill="currentColor" />
                  )}
                  {recent.status === 'running'
                    ? 'Stop'
                    : playing === recent.id
                      ? 'Launching...'
                      : `Play ${recent.name}`}
                </Button>
              ) : (
                <Button variant="primary" onClick={onCreate}>
                  <Plus size={14} /> Create your first instance
                </Button>
              )}
              <Button variant="secondary" onClick={() => navigate({ page: 'discover' })}>
                <Compass size={14} /> Discover modpacks
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Instances', value: String(instances.length), icon: <Boxes size={14} /> },
              { label: 'Playtime', value: formatPlaytime(totalPlaytime(instances)), icon: <Clock size={14} /> },
              { label: 'Loaders', value: String(new Set(instances.map((entry) => entry.loader)).size), icon: <Sparkles size={14} /> }
            ].map((stat) => (
              <div key={stat.label} className="min-w-[92px] rounded-xl border border-white/5 bg-black/20 px-3 py-2.5 backdrop-blur">
                <div className="text-accent">{stat.icon}</div>
                <p className="mt-1.5 text-lg font-semibold text-white">{stat.value}</p>
                <p className="text-[10px] text-neutral-500">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {recent && (
        <section className="mb-7">
          <SectionHeading
            title="Continue playing"
            subtitle={`Pick up where you left off · ${timeAgo(recent.lastPlayed)}`}
            action={
              <button onClick={() => navigate({ page: 'instances' })} className="flex items-center gap-1 text-[11px] text-neutral-500 hover:text-accent">
                All instances <ArrowRight size={11} />
              </button>
            }
          />
          <div
            onClick={() => navigate({ page: 'instance', instanceId: recent.id })}
            className="group relative flex cursor-pointer items-center gap-4 overflow-hidden rounded-xl border border-white/5 bg-ink-800 p-4 transition-colors hover:border-white/10"
          >
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-accent/30 to-ink-700">
              {instanceIcon(recent) && <img src={instanceIcon(recent)} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-white">{recent.name}</p>
                <Badge color="neutral">MC {recent.mcVersion}</Badge>
                <Badge color="purple" className="capitalize">{recent.loader}</Badge>
                {recent.status === 'running' && <Badge color="green">Running</Badge>}
              </div>
              <p className="mt-0.5 line-clamp-1 text-[11px] text-neutral-500">{recent.description || 'No description'}</p>
              <p className="mt-1 text-[10px] text-neutral-600">
                {formatPlaytime(recent.playtimeMs)} played · {recent.settings.maxRamMb} MB RAM
              </p>
            </div>
            <Button
              variant={recent.status === 'running' ? 'danger' : 'primary'}
              className="shrink-0"
              onClick={(event) => {
                event.stopPropagation()
                void (recent.status === 'running' ? stop(recent.id) : play(recent.id))
              }}
              disabled={playing === recent.id}
            >
              {playing === recent.id ? (
                <Spinner size={14} />
              ) : recent.status === 'running' ? (
                <Square size={13} fill="currentColor" />
              ) : (
                <Play size={14} fill="currentColor" />
              )}
              {recent.status === 'running' ? 'Stop' : 'Play'}
            </Button>
          </div>
        </section>
      )}

      <section className="mb-7">
        <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {[
            { label: 'Browse mods', description: 'CurseForge + Modrinth', icon: <Download size={16} />, onClick: () => navigate({ page: 'browse' }) },
            { label: 'Discover', description: 'Trending projects', icon: <TrendingUp size={16} />, onClick: () => navigate({ page: 'discover' }) },
            { label: 'Servers', description: 'Ping & auto-join', icon: <Server size={16} />, onClick: () => navigate({ page: 'servers' }) },
            { label: 'Skins', description: 'Change your look', icon: <Shirt size={16} />, onClick: () => navigate({ page: 'skins' }) }
          ].map((action) => (
            <button
              key={action.label}
              onClick={action.onClick}
              className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-ink-800 p-3 text-left transition-colors hover:border-accent/20 hover:bg-ink-750"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">{action.icon}</span>
              <span>
                <span className="block text-[12px] font-medium text-neutral-200">{action.label}</span>
                <span className="block text-[10px] text-neutral-600">{action.description}</span>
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
                <button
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
                    <Badge color={pack.provider === 'curseforge' ? 'accent' : 'green'}>{pack.provider === 'curseforge' ? 'CF' : 'MR'}</Badge>
                  </div>
                </button>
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
