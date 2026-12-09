import { useEffect, useState } from 'react'
import { Download, ExternalLink, RefreshCw } from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, ProgressBar, Select, Spinner, Toggle } from '../../components/ui'
import { formatBytes, simpleMarkdown } from '../../lib/utils'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { AppInfo } from '@shared/types'

export function UpdatesSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const update = useApp((state) => state.update)

  const toast = useApp((state) => state.toast)
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    window.api.app
      .info()
      .then(setInfo)
      .catch(() => setInfo(null))
  }, [])

  const check = async (): Promise<void> => {
    try {
      const state = await window.api.updater.check()
      toast('info', state.message ?? `Updates: ${state.status}`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The update check failed.')
    }
  }

  return (
    <>
      <SectionHeader
        title="Updates"
        subtitle="The launcher looks for updates on startup, on the interval below, and whenever you ask."
      />

      <Panel id="updates-check" title="Launcher update">
        <div className="space-y-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {update.status === 'checking' && <Spinner size={13} className="text-accent" />}
            {update.status === 'error' ? (
              <Badge color="red">Update check failed</Badge>
            ) : update.status === 'downloading' ? (
              <Badge color="accent">Downloading {update.percent ?? 0}%</Badge>
            ) : update.status === 'downloaded' ? (
              <Badge color="green">Ready to install</Badge>
            ) : update.status === 'available' ? (
              <Badge color="accent">Update available: v{update.version}</Badge>
            ) : update.status === 'checking' ? (
              <Badge color="neutral">Checking…</Badge>
            ) : update.status === 'not-available' ? (
              <Badge color="green">Up to date</Badge>
            ) : (
              <Badge color="neutral">Not checked yet</Badge>
            )}
            <span className="tabular text-[11px] text-neutral-500">
              Installed v{info?.version ?? update.currentVersion ?? '0.0.0'}
            </span>
          </div>

          {update.status === 'checking' && <p className="text-[11px] text-neutral-400">Looking for a newer version…</p>}
          {update.status === 'not-available' && (
            <p className="text-[11px] text-neutral-400">You are on the latest version. Nothing to install.</p>
          )}
          {update.status === 'error' && (
            <div className="space-y-2 rounded-lg border border-red-500/25 bg-red-500/[0.06] p-3">
              <p className="text-[11px] font-medium text-red-300">
                {update.failedVersion ? `The update to v${update.failedVersion} did not install.` : 'The update could not be checked.'}
              </p>
              <p className="text-[10.5px] text-neutral-400">
                You are still on v{update.currentVersion}. The end of the setup log is below; the full log is in Advanced
                → Open logs.
              </p>
              {update.attemptLog && (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-ink-950 p-2 text-[10px] leading-relaxed text-neutral-400">
                  {update.attemptLog}
                </pre>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => void check()}>
                  <RefreshCw size={12} /> Retry
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void window.api.app
                      .openExternal(update.url ?? 'https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')
                      .catch(() => toast('error', 'The release page could not be opened.'))
                  }
                >
                  <Download size={12} /> Download installer
                </Button>
              </div>
            </div>
          )}
          {update.status === 'downloading' && (
            <div className="space-y-1">
              <ProgressBar value={update.percent ?? 0} />
              <p className="text-[10px] text-neutral-500">
                {update.percent ?? 0}%
                {update.total ? ` · ${formatBytes(update.transferred ?? 0)} of ${formatBytes(update.total)}` : ''}
              </p>
            </div>
          )}
          {update.status === 'downloaded' && (
            <div className="space-y-2 rounded-lg border border-accent/25 bg-accent/[0.06] p-3">
              <p className="text-[11px] font-medium text-accent">
                Update v{update.version ?? ''} is downloaded and installing.
              </p>
              <p className="text-[10.5px] leading-relaxed text-neutral-400">
                The launcher closes for a moment and reopens updated. Minecraft keeps running — an update never closes
                the game. If it is still waiting, restart it here.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  void window.api.updater
                    .install()
                    .catch((error) => toast('error', error instanceof Error ? error.message : 'The update could not start.'))
                }
              >
                <RefreshCw size={12} /> Restart &amp; install
              </Button>
            </div>
          )}
          {(update.status === 'available' || update.status === 'downloaded') &&
            (update.notes ? (
              <div
                className="markdown-body max-h-56 overflow-y-auto rounded-lg border border-white/[0.06] bg-ink-900/70 p-3"
                dangerouslySetInnerHTML={{ __html: simpleMarkdown(update.notes) }}
              />
            ) : (
              <p className="text-[10.5px] text-neutral-500">No release notes for this version.</p>
            ))}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void window.api.app
                  .openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')
                  .catch(() => toast('error', 'The release page could not be opened.'))
              }
            >
              <ExternalLink size={12} /> Release page
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void check()}>
              <RefreshCw size={12} /> Check for updates
            </Button>
            {update.status === 'available' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  void window.api.updater
                    .download()
                    .catch((error) => toast('error', error instanceof Error ? error.message : 'The download failed.'))
                }
              >
                <Download size={12} /> Download update
              </Button>
            )}
          </div>
        </div>
      </Panel>

      <Panel
        title="Automatic updates"
        onReset={() => {
          reset('updateIntervalMinutes')
          reset('autoInstallUpdates')
        }}
      >
        <Row
          id="updates-interval"
          title="Check for updates every"
          description="Background checks stay quiet and only flag a new version."
          onReset={() => reset('updateIntervalMinutes')}
        >
          <Select
            value={String(settings.updateIntervalMinutes)}
            onChange={(event) => patch({ updateIntervalMinutes: Number(event.target.value) })}
            className="h-8 w-[150px] text-[11px]"
            aria-label="Update check interval"
          >
            <option value="15">15 minutes</option>
            <option value="30">30 minutes</option>
            <option value="60">1 hour</option>
            <option value="180">3 hours</option>
            <option value="0">Manual only</option>
          </Select>
        </Row>
        <Row
          id="updates-auto-install"
          title="Automatically download and install updates"
          description="Skips the prompt and restarts the launcher as soon as an update is ready."
          onReset={() => reset('autoInstallUpdates')}
        >
          <Toggle checked={settings.autoInstallUpdates} onChange={(value) => patch({ autoInstallUpdates: value })} />
        </Row>
      </Panel>
    </>
  )
}
