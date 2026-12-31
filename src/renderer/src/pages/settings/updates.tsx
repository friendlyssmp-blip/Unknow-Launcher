import { useEffect, useRef, useState } from 'react'
import { Check, Download, ExternalLink, RefreshCw } from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, Modal, ProgressBar, Select, Spinner, Toggle } from '../../components/ui'
import { formatBytes, simpleMarkdown } from '../../lib/utils'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { AppInfo, UpdateState } from '@shared/types'

function formatTime(date: Date | null): string {
  if (!date) return '—'
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** Update dialog with the real states reported by the updater. */
function UpdateDialog({
  open,
  onClose,
  update,
  checkedAt,
  speed,
  onRetry,
  onDownload,
  onInstall
}: {
  open: boolean
  onClose: () => void
  update: UpdateState
  checkedAt: Date | null
  speed: number
  onRetry: () => void
  onDownload: () => void
  onInstall: () => void
}): React.JSX.Element {
  const status = update.status
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Update"
      subtitle={update.currentVersion ? `Current version v${update.currentVersion}` : undefined}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          {status === 'available' && (
            <>
              <Button variant="secondary" size="sm" onClick={onClose}>
                Later
              </Button>
              <Button variant="primary" size="sm" onClick={onDownload}>
                <Download size={12} /> Update now
              </Button>
            </>
          )}
          {(status === 'not-available' || status === 'idle') && (
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
          {status === 'error' && (
            <Button variant="primary" size="sm" onClick={onRetry}>
              <RefreshCw size={12} /> Retry
            </Button>
          )}
          {status === 'downloaded' && (
            <Button variant="primary" size="sm" onClick={onInstall}>
              <RefreshCw size={12} /> Restart to finish
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col items-center py-3 text-center">
        {status === 'checking' && (
          <>
            <div className="h-12 w-12 animate-spin rounded-full border-[3px] border-[#242832] border-t-accent" />
            <p className="mt-4 text-[15px] font-medium text-[#F4F5F7]">Checking for updates…</p>
          </>
        )}
        {status === 'not-available' && (
          <>
            <div className="check-pop flex h-14 w-14 items-center justify-center rounded-full border border-[#4ADE80]/40 bg-[#4ADE80]/10 text-[#4ADE80]">
              <Check size={26} />
            </div>
            <p className="mt-4 text-[16px] font-semibold text-[#F4F5F7]">You&apos;re up to date</p>
            <p className="mt-1 text-[12px] text-[#8B909C]">
              Version v{update.version ?? update.currentVersion ?? '—'} · checked at {formatTime(checkedAt)}
            </p>
          </>
        )}
        {status === 'available' && (
          <div className="w-full text-left">
            <p className="text-[16px] font-semibold text-[#F4F5F7]">Version v{update.version} is available</p>
            <p className="mt-1 text-[12px] text-[#8B909C]">
              You are on v{update.currentVersion}
              {update.total ? ` · ${formatBytes(update.total)}` : ''}
            </p>
            {update.notes ? (
              <div
                className="markdown-body mt-3 max-h-[45vh] overflow-y-auto rounded-lg border border-[#242832] bg-[#0D0F13] p-3 text-[11.5px]"
                dangerouslySetInnerHTML={{ __html: simpleMarkdown(update.notes) }}
              />
            ) : (
              <p className="mt-3 text-[11.5px] text-[#8B909C]">No release notes for this version.</p>
            )}
          </div>
        )}
        {status === 'downloading' && (
          <div className="w-full text-left">
            <div className="flex items-baseline justify-between">
              <p className="text-[15px] font-medium text-[#F4F5F7]">Downloading update…</p>
              <span className="tabular text-[14px] font-semibold text-accent">{update.percent ?? 0}%</span>
            </div>
            <ProgressBar value={update.percent ?? 0} className="mt-3" />
            <p className="mt-2 text-[11px] text-[#8B909C]">
              {update.total
                ? `${formatBytes(update.transferred ?? 0)} of ${formatBytes(update.total)}`
                : 'Starting download…'}
              {speed > 0 ? ` · ${formatBytes(speed)}/s` : ''}
            </p>
          </div>
        )}
        {status === 'downloaded' && (
          <>
            <div className="check-pop flex h-14 w-14 items-center justify-center rounded-full border border-[#4ADE80]/40 bg-[#4ADE80]/10 text-[#4ADE80]">
              <Check size={26} />
            </div>
            <p className="mt-4 text-[16px] font-semibold text-[#F4F5F7]">Installing…</p>
            <p className="mt-1 text-[12px] text-[#8B909C]">
              The installer was verified. Restart to finish the update to v{update.version ?? ''}.
            </p>
          </>
        )}
        {status === 'error' && (
          <>
            <p className="text-[15px] font-semibold text-[#F87171]">The update could not finish</p>
            <p className="mt-2 text-[12px] leading-relaxed text-[#A7ACB8]">
              {update.message || 'The update server did not answer. Check your connection and retry.'}
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}

export function UpdatesSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const update = useApp((state) => state.update)
  const toast = useApp((state) => state.toast)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [speed, setSpeed] = useState(0)
  const [history, setHistory] = useState<{ version: string; notes?: string; date?: string }[]>([])
  const sample = useRef<{ at: number; transferred: number } | null>(null)

  useEffect(() => {
    window.api.app
      .info()
      .then(setInfo)
      .catch(() => setInfo(null))
    void window.api.updater
      .history()
      .then(setHistory)
      .catch(() => undefined)
  }, [])

  // Real download speed from consecutive byte counts; never simulated.
  useEffect(() => {
    if (update.status !== 'downloading') {
      sample.current = null
      setSpeed(0)
      return
    }
    const now = performance.now()
    const transferred = update.transferred ?? 0
    const previous = sample.current
    if (!previous) {
      sample.current = { at: now, transferred }
      return
    }
    const elapsed = (now - previous.at) / 1000
    if (elapsed >= 0.4) {
      setSpeed(Math.max(0, (transferred - previous.transferred) / elapsed))
      sample.current = { at: now, transferred }
    }
  }, [update.status, update.transferred])

  const check = async (): Promise<void> => {
    setDialogOpen(true)
    setCheckedAt(null)
    setSpeed(0)
    try {
      const state = await window.api.updater.check()
      setCheckedAt(new Date())
      if (state.status === 'available') void window.api.updater.history().then(setHistory).catch(() => undefined)
    } catch (error) {
      setCheckedAt(new Date())
      toast('error', error instanceof Error ? error.message : 'The update check failed.')
    }
  }

  const download = (): void => {
    void window.api.updater
      .download()
      .catch((error) => toast('error', error instanceof Error ? error.message : 'The download failed.'))
  }

  const install = (): void => {
    void window.api.updater
      .install()
      .catch((error) => toast('error', error instanceof Error ? error.message : 'The update could not start.'))
  }

  const openExternal = (url: string): void => {
    void window.api.app.openExternal(url).catch(() => toast('error', 'The release page could not be opened.'))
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
            <span className="tabular text-[12px] text-[#A7ACB8]">
              Current version <span className="font-semibold text-[#F4F5F7]">v{info?.version ?? update.currentVersion ?? '0.0.0'}</span>
            </span>
            <Badge color="neutral">Stable channel</Badge>
            <Badge color={update.status === 'error' ? 'red' : update.status === 'available' ? 'accent' : 'neutral'}>
              {update.status === 'checking'
                ? 'Checking…'
                : update.status === 'downloading'
                  ? `Downloading ${update.percent ?? 0}%`
                  : update.status === 'downloaded'
                    ? 'Ready to install'
                    : update.status === 'available'
                      ? `Update available: v${update.version}`
                      : update.status === 'not-available'
                        ? 'Up to date'
                        : update.status === 'error'
                          ? 'Update check failed'
                          : 'Not checked yet'}
            </Badge>
          </div>
          {update.status === 'downloading' && (
            <div className="space-y-1">
              <ProgressBar value={update.percent ?? 0} />
              <p className="text-[10px] text-[#8B909C]">
                {update.percent ?? 0}%{speed > 0 ? ` · ${formatBytes(speed)}/s` : ''}
                {update.total ? ` · ${formatBytes(update.transferred ?? 0)} of ${formatBytes(update.total)}` : ''}
              </p>
            </div>
          )}
          {update.status === 'error' && (
            <p className="text-[11px] text-[#F87171]">{update.message || 'The update could not be checked.'}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => void check()} loading={update.status === 'checking'}>
              {update.status !== 'checking' && <RefreshCw size={12} />} Check for updates
            </Button>
            {update.status === 'available' && (
              <Button variant="primary" size="sm" onClick={download}>
                <Download size={12} /> Update now
              </Button>
            )}
            {update.status === 'downloaded' && (
              <Button variant="primary" size="sm" onClick={install}>
                <RefreshCw size={12} /> Restart to finish
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')}
            >
              <ExternalLink size={12} /> Release page
            </Button>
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
          title="Install updates automatically"
          description="Download and restart when an update is ready. When off, you press Restart to finish."
          onReset={() => reset('autoInstallUpdates')}
        >
          <Toggle checked={settings.autoInstallUpdates} onChange={(value) => patch({ autoInstallUpdates: value })} />
        </Row>
      </Panel>

      <Panel id="updates-history" title="Changelog" description="Recent launcher releases.">
        {history.length === 0 ? (
          <p className="py-3 text-[11px] text-[#6B707C]">No published releases were loaded.</p>
        ) : (
          <div className="divide-y divide-[#1C1F26]">
            {history.map((entry) => (
              <details key={entry.version} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-medium text-[#F4F5F7]">
                  <span>v{entry.version}</span>
                  <span className="text-[11px] font-normal text-[#8B909C]">{entry.date ? new Date(entry.date).toLocaleDateString() : ''}</span>
                </summary>
                {entry.notes ? (
                  <div
                    className="markdown-body mt-2 rounded-lg border border-[#242832] bg-[#0D0F13] p-3 text-[11.5px]"
                    dangerouslySetInnerHTML={{ __html: simpleMarkdown(entry.notes) }}
                  />
                ) : (
                  <p className="mt-2 text-[11px] text-[#8B909C]">No notes for this release.</p>
                )}
              </details>
            ))}
          </div>
        )}
      </Panel>

      <UpdateDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        update={update}
        checkedAt={checkedAt}
        speed={speed}
        onRetry={() => void check()}
        onDownload={download}
        onInstall={install}
      />
    </>
  )
}
