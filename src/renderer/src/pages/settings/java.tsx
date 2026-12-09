import { useEffect, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, Spinner, TextInput, Toggle } from '../../components/ui'
import { cn } from '../../lib/utils'
import { Note, Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { JavaInfo } from '@shared/types'

export function JavaSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [runtimes, setRuntimes] = useState<JavaInfo[]>([])
  const [detecting, setDetecting] = useState(false)
  const [downloading, setDownloading] = useState<number | null>(null)

  const detect = async (): Promise<void> => {
    setDetecting(true)
    try {
      setRuntimes(await window.api.java.detect())
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Java could not be detected on this PC.')
    } finally {
      setDetecting(false)
    }
  }

  useEffect(() => {
    void detect()
    // Detection runs once when the page opens; the button repeats it on demand.
  }, [])

  const download = async (major: number): Promise<void> => {
    setDownloading(major)
    try {
      const java = await window.api.java.download(major)
      setRuntimes((current) => [java, ...current])
      patch({ javaPath: java.path })
      toast('success', `Java ${java.version} is ready`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : `Java ${major} could not be downloaded.`)
    } finally {
      setDownloading(null)
    }
  }

  const pickJava = async (): Promise<void> => {
    try {
      const file = await window.api.app.pickFile([{ name: 'Java executable', extensions: ['exe'] }])
      if (file) patch({ javaPath: file })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That Java executable could not be opened.')
    }
  }

  return (
    <>
      <SectionHeader
        title="Java & memory"
        subtitle="The launcher installs the runtime each Minecraft version needs. Instances can still override the runtime and the heap."
      />

      <Panel
        title="Memory"
        onReset={() => {
          reset('useRecommendedRam')
          reset('ramMinMb')
          reset('ramMaxMb')
        }}
      >
        <Row
          id="java-recommended-ram"
          title="Use RAM recommended by the launcher"
          description="Picks a safe heap from your system memory and this profile's mod count, without starving Windows."
          onReset={() => reset('useRecommendedRam')}
        >
          <div className="flex items-center gap-2">
            <span className="tabular text-[11px] text-neutral-500">
              {Math.max(1, Math.round(settings.ramMaxMb / 1024))} GB
            </span>
            <Toggle checked={settings.useRecommendedRam} onChange={(value) => patch({ useRecommendedRam: value })} />
          </div>
        </Row>
        <div className={settings.useRecommendedRam ? 'pointer-events-none opacity-45' : ''}>
          <Row
            id="java-min-ram"
            title="Minimum RAM"
            description={`${settings.ramMinMb} MB reserved at launch.`}
            onReset={() => reset('ramMinMb')}
          >
            <input
              type="range"
              min={512}
              max={16384}
              step={512}
              value={settings.ramMinMb}
              onChange={(event) => {
                const value = Number(event.target.value)
                patch({ ramMinMb: value, ...(value > settings.ramMaxMb ? { ramMaxMb: value } : {}) })
              }}
              className="w-52 accent-[rgb(var(--accent))]"
              aria-label="Minimum RAM"
            />
          </Row>
          <Row
            id="java-max-ram"
            title="Maximum RAM"
            description={`${settings.ramMaxMb} MB available to Minecraft.`}
            onReset={() => reset('ramMaxMb')}
          >
            <input
              type="range"
              min={1024}
              max={32768}
              step={512}
              value={settings.ramMaxMb}
              onChange={(event) => {
                const value = Number(event.target.value)
                patch({ ramMaxMb: value, ...(value < settings.ramMinMb ? { ramMinMb: value } : {}) })
              }}
              className="w-52 accent-[rgb(var(--accent))]"
              aria-label="Maximum RAM"
            />
          </Row>
        </div>
        <Note>Per-instance overrides live in Instance settings → Java &amp; memory.</Note>
      </Panel>

      <Panel id="java-detect" title="Default runtime" onReset={() => reset('javaPath')}>
        <div className="flex flex-wrap items-center gap-2 py-3">
          <Button variant="secondary" size="sm" onClick={() => void detect()} disabled={detecting}>
            {detecting ? <Spinner size={12} /> : <RefreshCw size={12} />} Detect Java
          </Button>
          <span id="java-download" data-setting-id="java-download" className="flex flex-wrap gap-2">
            {[8, 17, 21].map((major) => (
              <Button
                key={major}
                variant="secondary"
                size="sm"
                onClick={() => void download(major)}
                disabled={downloading !== null}
              >
                {downloading === major ? <Spinner size={11} /> : <Download size={11} />} Java {major}
              </Button>
            ))}
          </span>
        </div>
        <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {runtimes.map((java) => (
            <button
              key={java.path}
              onClick={() => patch({ javaPath: java.path })}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                settings.javaPath === java.path
                  ? 'border-accent/40 bg-accent/[0.05]'
                  : 'border-white/[0.05] hover:bg-white/[0.04]'
              )}
            >
              <Badge color="accent">Java {java.major}</Badge>
              <span className="min-w-0 flex-1 truncate text-[10.5px] text-neutral-400">{java.path}</span>
              <span className="text-[9px] uppercase tracking-wide text-neutral-600">{java.vendor?.slice(0, 26)}</span>
            </button>
          ))}
          {!runtimes.length && !detecting && (
            <p className="py-3 text-[11px] text-neutral-600">
              No Java runtime found yet. Download one, or pick the executable yourself.
            </p>
          )}
        </div>
        <Row
          id="java-custom-path"
          title="Custom Java path"
          description="Overrides detection for every instance without its own path."
          onReset={() => reset('javaPath')}
        >
          <button
            onClick={() => void pickJava()}
            className="max-w-[260px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white"
          >
            {settings.javaPath ?? 'Automatic'}
          </button>
        </Row>
        <Row
          id="java-jvm-args"
          title="Default JVM arguments"
          description="Applied to instances that use the default arguments."
          onReset={() => reset('defaultJvmArgs')}
        >
          <TextInput
            value={settings.defaultJvmArgs}
            onChange={(event) => patch({ defaultJvmArgs: event.target.value })}
            className="h-8 w-[300px] text-[11px]"
            aria-label="Default JVM arguments"
          />
        </Row>
      </Panel>
    </>
  )
}
