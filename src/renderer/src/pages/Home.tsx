import { useMemo, useState } from 'react'
import { Play, Plus } from 'lucide-react'
import { useApp } from '../store'
import { Button, Skeleton } from '../components/ui'
import { useCachedResource } from '../lib/cache'
import { formatPlaytime, totalPlaytime } from '../lib/utils'
import type { VersionSummary } from '@shared/types'

interface LatestVersions {
  release?: VersionSummary
}

const HOUR = 60 * 60 * 1000

/**
 * Home: the greeting, the main action and a small footer. Nothing else.
 */
export function HomePage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const instances = useApp((state) => state.instances)
  const activeAccount = useApp((state) => state.activeAccount)
  const update = useApp((state) => state.update)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const toast = useApp((state) => state.toast)
  const navigate = useApp((state) => state.navigate)
  const [playing, setPlaying] = useState(false)

  const versions = useCachedResource<LatestVersions>(
    'home.versions',
    async () => {
      const releases = await window.api.versions.list('release')
      return { release: releases[0] }
    },
    { ttlMs: 6 * HOUR }
  )
  const changelog = useCachedResource<{ version: string }>(
    'home.changelog',
    () => window.api.updater.changelog(),
    { ttlMs: 6 * HOUR }
  )

  const ordered = useMemo(
    () => [...instances].sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created)),
    [instances]
  )
  const last = ordered[0]
  const latestRelease = versions.data?.release?.id
  const version = changelog.data?.version ?? update.currentVersion ?? '0.0.0'

  const greeting = (() => {
    const hour = new Date().getHours()
    if (hour < 5) return 'Good evening'
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  })()

  const play = async (): Promise<void> => {
    if (!last) return
    setPlaying(true)
    try {
      if (last.status === 'running') {
        await window.api.instances.kill(last.id)
        toast('info', 'Minecraft stopped')
      } else {
        await window.api.instances.play(last.id)
      }
      await refreshInstances()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not launch the game')
    } finally {
      setPlaying(false)
    }
  }

  const loading = !versions.data && !versions.error

  return (
    <div className="flex min-h-full flex-col px-10 pb-6">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <h1 className="font-display text-[48px] font-semibold leading-tight tracking-tight text-[#F4F5F7]">
          {greeting}
          {activeAccount ? `, ${activeAccount.username}` : ''}
        </h1>

        {loading ? (
          <div className="mt-5 flex flex-col items-center gap-4">
            <Skeleton className="h-5 w-64" />
            <Skeleton className="h-14 w-56 rounded-[14px]" />
          </div>
        ) : last ? (
          <>
            <p className="mt-4 text-[17px] text-[#8B909C]">
              {last.name} · {last.mcVersion}
              {last.loader !== 'vanilla' ? ` · ${last.loader}` : ''}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void play()}
                disabled={playing}
                className="press-scale inline-flex h-14 items-center gap-2.5 rounded-[14px] bg-[#F4F5F7] px-7 text-[16px] font-semibold text-[#0D0F13] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play size={18} fill="currentColor" />
                {last.status === 'running' ? `Stop ${last.name}` : `Play ${last.name}`}
              </button>
              <button
                type="button"
                onClick={onCreate}
                className="press-scale inline-flex h-14 items-center gap-2.5 rounded-[14px] border border-[#242832] px-7 text-[16px] font-semibold text-[#F4F5F7] transition-colors hover:border-[#323845] hover:bg-white/[0.03]"
              >
                <Plus size={18} />
                New instance
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-4 text-[17px] text-[#8B909C]">Create your first instance to start playing.</p>
            <div className="mt-6">
              <button
                type="button"
                onClick={onCreate}
                className="press-scale inline-flex h-14 items-center gap-2.5 rounded-[14px] bg-[#F4F5F7] px-7 text-[16px] font-semibold text-[#0D0F13] transition-colors hover:bg-white"
              >
                <Plus size={18} />
                New instance
              </button>
            </div>
          </>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1C1F26] pt-4 text-[13px] text-[#8B909C]">
        <span>Minecraft {latestRelease ?? '—'}</span>
        <span>
          {instances.length} {instances.length === 1 ? 'instance' : 'instances'} · {formatPlaytime(totalPlaytime(instances))} played
        </span>
        <span className="flex items-center gap-4">
          {update.status === 'available' || update.status === 'downloaded' ? (
            <button
              type="button"
              onClick={() => navigate({ page: 'settings', section: 'updates' })}
              className="text-[#F2C14E] hover:underline"
            >
              Update available
            </button>
          ) : null}
          <span>v{version}</span>
        </span>
      </footer>
    </div>
  )
}
