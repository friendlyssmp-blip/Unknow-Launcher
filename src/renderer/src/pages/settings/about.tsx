import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '../../components/ui'
import { formatBytes } from '../../lib/utils'
import { Panel, SectionHeader, type SectionProps } from './parts'
import brandIcon from '../../assets/brand/icon.png'
import type { AppInfo } from '@shared/types'

export function AboutSection(_props: SectionProps): React.JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    window.api.app
      .info()
      .then(setInfo)
      .catch(() => setInfo(null))
  }, [])

  const avatarUrl = `https://unavatar.io/youtube/@MoustachePetit?v=${new Date().toISOString().slice(0, 13)}`

  return (
    <>
      <SectionHeader title="About" subtitle="Version, system information and who builds the launcher." />
      <Panel id="about-version" title="Unknow Launcher">
        <div className="flex items-center gap-3 py-2">
          <img src={brandIcon} alt="Unknow Launcher" className="h-14 w-14 rounded-xl object-cover" draggable={false} />
          <div>
            <p className="font-display text-base font-semibold text-neutral-50">Unknow Launcher</p>
            <p className="text-[10.5px] text-neutral-500">Version {info?.version ?? '0.1.0'} · MIT License</p>
            <p className="text-[10px] text-neutral-700">
              {info?.platform} · {info?.system.arch}
            </p>
          </div>
        </div>
        <div className="mt-2 grid gap-1 text-[10.5px] text-neutral-500">
          <span>CPU: {info?.system.cpu ?? '—'}</span>
          <span>Memory: {info ? formatBytes(info.system.totalMemMb * 1024 * 1024) : '—'}</span>
        </div>
        <div className="mt-3 flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher')}
          >
            GitHub <ExternalLink size={11} />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')}
          >
            Releases
          </Button>
        </div>
      </Panel>

      <Panel id="about-credits" title="Credits">
        <div className="flex items-center gap-3 py-2">
          {avatarFailed ? (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-accent/30 bg-accent/15 text-sm font-bold text-accent">
              A
            </div>
          ) : (
            <img
              src={avatarUrl}
              alt="Ande"
              onError={() => setAvatarFailed(true)}
              className="h-11 w-11 shrink-0 rounded-full border border-white/10 bg-ink-700 object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-semibold text-neutral-100">Creator</p>
            <button
              onClick={() => void window.api.app.openExternal('https://www.youtube.com/@MoustachePetit')}
              className="truncate text-[10.5px] text-neutral-500 transition-colors hover:text-accent"
            >
              @MoustachePetit
            </button>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void window.api.app.openExternal('https://www.youtube.com/@MoustachePetit')}
          >
            YouTube <ExternalLink size={11} />
          </Button>
        </div>
        <p className="mt-1 border-t border-white/[0.04] pt-2 text-[10.5px] leading-relaxed text-neutral-500">
          Launcher design and development by Ande (@MoustachePetit). Data from Mojang, CurseForge (via community proxy)
          and Modrinth. Built with Electron, React, Vite, TailwindCSS and electron-updater.
        </p>
      </Panel>
    </>
  )
}
