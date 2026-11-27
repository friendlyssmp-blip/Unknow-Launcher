import { Calendar, Clock, Play } from 'lucide-react'
import { useApp } from '../store'
import { Badge } from './ui'
import { cn, formatPlaytime, instanceIcon, timeAgo } from '../lib/utils'
import type { Instance } from '@shared/types'

const LOADER_COLORS: Record<string, string> = {
  vanilla: 'from-neutral-500/30 to-neutral-800/10',
  fabric: 'from-amber-400/30 to-amber-900/10',
  forge: 'from-red-400/30 to-red-900/10',
  neoforge: 'from-orange-400/30 to-orange-900/10',
  quilt: 'from-fuchsia-400/30 to-fuchsia-900/10'
}

export function InstanceCard({ instance, view }: { instance: Instance; view: 'grid' | 'list' }): React.JSX.Element {
  const { navigate, toast, refreshInstances } = useApp()
  const icon = instanceIcon(instance)
  const running = instance.status === 'running' || instance.status === 'launching'

  const play = async (event: React.MouseEvent): Promise<void> => {
    event.stopPropagation()
    if (running) {
      navigate({ page: 'instance', instanceId: instance.id })
      return
    }
    try {
      await window.api.instances.play(instance.id)
      await refreshInstances()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not launch this instance')
    }
  }

  if (view === 'list') {
    return (
      <button
        onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
        className="group flex w-full items-center gap-3.5 rounded-xl border border-white/5 bg-ink-800/70 px-3 py-2.5 text-left transition-colors hover:border-white/10 hover:bg-ink-800"
      >
        <div className={cn('h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br', LOADER_COLORS[instance.loader])}>
          {icon && <img src={icon} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[13px] font-semibold text-neutral-100">{instance.name}</p>
            <Badge color="neutral">MC {instance.mcVersion}</Badge>
            <Badge color={instance.loader === 'fabric' ? 'yellow' : instance.loader === 'forge' ? 'red' : instance.loader === 'neoforge' ? 'accent' : 'purple'}>
              {instance.loader}
            </Badge>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-neutral-500">{instance.description || 'No description yet'}</p>
        </div>
        <div className="hidden w-24 text-right lg:block">
          <p className="text-[10px] text-neutral-600">Playtime</p>
          <p className="text-[11px] text-neutral-300">{formatPlaytime(instance.playtimeMs)}</p>
        </div>
        <div className="hidden w-28 text-right md:block">
          <p className="text-[10px] text-neutral-600">Last played</p>
          <p className="text-[11px] text-neutral-300">{timeAgo(instance.lastPlayed)}</p>
        </div>
        <span
          onClick={play}
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white transition-transform hover:scale-105"
        >
          <Play size={13} fill="currentColor" />
        </span>
      </button>
    )
  }

  return (
    <div
      onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
      className="card-hover group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border border-white/5 bg-ink-800"
    >
      <div className={cn('relative h-[104px] overflow-hidden bg-gradient-to-br', LOADER_COLORS[instance.loader])}>
        {icon ? (
          <img src={icon} alt="" className="h-full w-full object-cover opacity-80 transition-transform duration-500 group-hover:scale-105" />
        ) : (
          <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'radial-gradient(circle at 30% 20%, rgba(255,255,255,0.25), transparent 55%)' }} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-ink-800 via-ink-800/20 to-transparent" />
        <div className="absolute left-2.5 top-2.5 flex gap-1">
          <Badge color="neutral" className="border-black/20 bg-black/50 backdrop-blur">MC {instance.mcVersion}</Badge>
          <Badge
            color={instance.loader === 'fabric' ? 'yellow' : instance.loader === 'forge' ? 'red' : instance.loader === 'neoforge' ? 'accent' : 'purple'}
            className="border-black/20 bg-black/50 capitalize backdrop-blur"
          >
            {instance.loader}
          </Badge>
        </div>
        {running && (
          <Badge color="green" className="absolute right-2.5 top-2.5 border-black/20 bg-black/60 backdrop-blur">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Running
          </Badge>
        )}
      </div>
      <div className="flex flex-1 flex-col p-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-neutral-100">{instance.name}</p>
            <p className="mt-0.5 line-clamp-2 min-h-[28px] text-[10.5px] leading-relaxed text-neutral-500">
              {instance.description || 'A fresh Minecraft instance.'}
            </p>
          </div>
          <button
            onClick={play}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white opacity-0 shadow-lg transition-all hover:brightness-110 group-hover:opacity-100"
            title="Play"
          >
            <Play size={13} fill="currentColor" />
          </button>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-white/[0.04] pt-2 text-[9.5px] text-neutral-600">
          <span className="flex items-center gap-1"><Clock size={9} /> {formatPlaytime(instance.playtimeMs)}</span>
          <span className="flex items-center gap-1"><Calendar size={9} /> {timeAgo(instance.lastPlayed)}</span>
        </div>
      </div>
    </div>
  )
}
