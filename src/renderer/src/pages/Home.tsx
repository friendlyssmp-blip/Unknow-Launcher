import { useEffect, useMemo, useState } from 'react'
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
 * The page fills the whole height, the centre block owns the free space and
 * the footer stays pinned to the bottom in any window size.
 */
export function HomePage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const instances = useApp((state) => state.instances)
  const activeAccount = useApp((state) => state.activeAccount)
  const update = useApp((state) => state.update)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const toast = useApp((state) => state.toast)
  const navigate = useApp((state) => state.navigate)
  const [playing, setPlaying] = useState(false)
  const [appVersion, setAppVersion] = useState('')

  // One version source for the whole app: the same app.info() the title bar
  // reads, never a stale changelog value.
  useEffect(() => {
    let active = true
    window.api.app
      .info()
      .then((info) => {
        if (active) setAppVersion(info.version)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  const versions = useCachedResource<LatestVersions>(
    'home.versions',
    async () => {
      const releases = await window.api.versions.list('release')
      return { release: releases[0] }
    },
    { ttlMs: 6 * HOUR }
  )

  const ordered = useMemo(
    () => [...instances].sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created)),
    [instances]
  )
  const last = ordered[0]
  const latestRelease = versions.data?.release?.id
  const version = appVersion || update.currentVersion || '0.0.0'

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
    <div className="flex h-full min-h-0 flex-1 flex-col px-10 pb-6">
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <div className="home-glow" aria-hidden="true" />
        <div className="relative z-10 flex flex-col items-center text-center">
          <h1 className="font-display text-[48px] font-semibold leading-tight tracking-tight text-[#F4F5F7]">
            {greeting}
            {activeAccount ? `, ${activeAccount.username}` : ''}
          </h1>

          {loading ? (
            <div className="mt-5 flex flex-col items-center gap-4">
              <Skeleton className="h-5 w-64" />
              <Skeleton className="h-[52px] w-[180px] rounded-[14px]" />
            </div>
          ) : last ? (
            <>
              <p className="mt-4 text-[17px] text-[#8B909C]">
                {last.name} · {last.mcVersion}
                {last.loader !== 'vanilla' ? ` · ${last.loader}` : ''}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => void play()}
                  disabled={playing}
                >
                  <Play size={18} fill="currentColor" />
                  {last.status === 'running' ? `Stop ${last.name}` : `Play ${last.name}`}
                </Button>
                <Button variant="secondary" size="lg" onClick={onCreate}>
                  <Plus size={18} />
                  New instance
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-4 text-[17px] text-[#8B909C]">Create your first instance to start playing.</p>
              <div className="mt-6">
                <Button variant="primary" size="lg" onClick={onCreate}>
                  <Plus size={18} />
                  New instance
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#1C1F26] pt-4 text-[13px] text-[#8B909C]">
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
