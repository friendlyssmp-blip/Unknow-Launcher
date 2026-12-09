import { useState } from 'react'
import {
  ArrowDownToLine,
  Boxes,
  CheckCircle2,
  Cpu,
  Download,
  FileArchive,
  Gamepad2,
  Package,
  RotateCcw,
  Trash2,
  X,
  XCircle,
  type LucideIcon
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, IconButton, ProgressBar, Spinner } from './ui'
import { cn, formatBytes } from '../lib/utils'
import type { DownloadTask } from '@shared/types'

type Kind = NonNullable<DownloadTask['kind']>

const KINDS: Record<Kind, { label: string; icon: LucideIcon; tile: string }> = {
  game: { label: 'Game', icon: Gamepad2, tile: 'border-emerald-400/20 bg-emerald-500/10 text-emerald-300' },
  mod: { label: 'Mod', icon: Package, tile: 'border-accent/20 bg-accent/10 text-accent' },
  java: { label: 'Java', icon: Cpu, tile: 'border-amber-400/20 bg-amber-500/10 text-amber-300' },
  asset: { label: 'Assets', icon: Boxes, tile: 'border-sky-400/20 bg-sky-500/10 text-sky-300' },
  library: { label: 'Library', icon: FileArchive, tile: 'border-white/10 bg-white/[0.06] text-neutral-300' },
  other: { label: 'File', icon: FileArchive, tile: 'border-white/10 bg-white/[0.04] text-neutral-400' }
}

const STATE_LABEL: Record<DownloadTask['state'], string> = {
  queued: 'Queued',
  downloading: 'Downloading',
  paused: 'Paused',
  done: 'Completed',
  error: 'Failed',
  cancelled: 'Cancelled'
}

function isNoise(value: string | undefined): boolean {
  if (!value) return true
  const trimmed = value.trim()
  return /^https?:\/\//i.test(trimmed) || /^[0-9a-f]{32,}$/i.test(trimmed)
}

function TaskTile({ task }: { task: DownloadTask }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  const kind = KINDS[task.kind ?? 'other']
  const Icon = kind.icon
  const showImage = Boolean(task.iconUrl) && !failed

  return (
    <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border', kind.tile)}>
      {showImage ? (
        <img
          src={task.iconUrl}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full bg-ink-900 object-cover"
        />
      ) : task.state === 'done' ? (
        <CheckCircle2 size={16} />
      ) : task.state === 'error' ? (
        <XCircle size={16} className="text-red-400" />
      ) : (
        <Icon size={16} />
      )}
    </div>
  )
}

function friendlyName(task: DownloadTask): string {
  if (!isNoise(task.label)) return task.label
  const fromUrl = task.detail && /^https?:\/\//i.test(task.detail) ? task.detail.split('/').pop() : undefined
  if (fromUrl && !isNoise(fromUrl)) return decodeURIComponent(fromUrl)
  const kind = task.kind ?? 'other'
  return KINDS[kind].label === 'File' ? 'Download' : `${KINDS[kind].label} download`
}

export function DownloadsPanel(): React.JSX.Element | null {
  const downloadsOpen = useApp((state) => state.downloadsOpen)

  const toggleDownloads = useApp((state) => state.toggleDownloads)

  const downloads = useApp((state) => state.downloads)

  const progress = useApp((state) => state.progress)

  const toast = useApp((state) => state.toast)

  const settings = useApp((state) => state.settings)
  const [filter, setFilter] = useState<'all' | 'active' | 'done'>('all')

  if (!downloadsOpen) return null

  const isActive = (task: DownloadTask): boolean => task.state === 'downloading' || task.state === 'queued'
  const active = downloads.filter(isActive)
  const downloading = downloads.filter((task) => task.state === 'downloading').length
  const queued = downloads.filter((task) => task.state === 'queued').length
  const parallelLimit = settings?.parallelDownloads ?? 4
  const finished = downloads.filter((task) => !isActive(task))
  const visible = filter === 'active' ? active : filter === 'done' ? downloads.filter((task) => task.state === 'done') : downloads

  const retry = async (task: DownloadTask): Promise<void> => {
    try {
      await window.api.downloads.retry(task.id)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not retry this download')
    }
  }

  const filters: { value: typeof filter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: downloads.length },
    { value: 'active', label: 'Active', count: active.length },
    { value: 'done', label: 'Completed', count: downloads.filter((task) => task.state === 'done').length }
  ]

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/60" onMouseDown={() => toggleDownloads(false)}>
      <aside
        className="flex h-full w-[440px] max-w-[92vw] flex-col border-l border-white/10 bg-ink-850 shadow-2xl animate-fade-in"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Download size={16} className="text-accent" /> Downloads
              {downloading > 0 && <Badge color="accent">{downloading} active</Badge>}
              {queued > 0 && <Badge>{queued} queued</Badge>}
            </h2>
            <p className="mt-0.5 text-[11px] text-neutral-500">Game files, mods and Java runtimes</p>
          </div>
          <IconButton onClick={() => toggleDownloads(false)} aria-label="Close downloads">
            <X size={16} />
          </IconButton>
        </div>

        {progress && (
          <div className="border-b border-white/5 bg-accent/[0.04] px-5 py-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-2 text-neutral-300">
                <Spinner size={11} className="text-accent" /> {progress.detail ?? progress.stage}
              </span>
              <span className="text-neutral-500">
                {Math.round((progress.current / Math.max(1, progress.total)) * 100)}%
              </span>
            </div>
            <ProgressBar value={progress.current} max={progress.total} />
          </div>
        )}

        <div className="flex items-center gap-1 border-b border-white/5 px-5 py-2">
          {filters.map((entry) => (
            <button
              key={entry.value}
              onClick={() => setFilter(entry.value)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                filter === entry.value ? 'bg-white/10 text-white' : 'text-neutral-500 hover:text-neutral-200'
              )}
            >
              {entry.label}
              {entry.count > 0 && <span className="text-[9.5px] text-neutral-500">{entry.count}</span>}
            </button>
          ))}
          <div className="flex-1" />
          <Button
            variant="ghost"
            size="xs"
            onClick={() => void window.api.downloads.clearFinished()}
            disabled={finished.length === 0}
            title="Remove completed, failed and cancelled rows"
          >
            <Trash2 size={12} /> Clear completed
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-8 py-20 text-center">
              <ArrowDownToLine size={28} className="mb-3 text-neutral-700" />
              <p className="text-sm text-neutral-300">
                {filter === 'active' ? 'Nothing downloading' : filter === 'done' ? 'No completed downloads' : 'No downloads yet'}
              </p>
              <p className="mt-1 text-[11px] text-neutral-600">
                {filter === 'done'
                  ? 'Finished files will be listed here.'
                  : 'Installs from Browse and Add Content appear here with live progress.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {visible.map((task) => {
                const kind = KINDS[task.kind ?? 'other']
                const activeTask = isActive(task)
                const failed = task.state === 'error'
                const percent = task.total ? Math.min(100, (task.received / task.total) * 100) : 0
                const detail = isNoise(task.detail) ? undefined : task.detail
                return (
                  <div key={task.id} className="px-5 py-3 transition-colors hover:bg-white/[0.02]">
                    <div className="flex items-start gap-3">
                      <TaskTile task={task} />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-[12px] font-medium text-neutral-100" title={friendlyName(task)}>
                            {friendlyName(task)}
                          </p>
                          <span className={cn('shrink-0 rounded border px-1 py-px text-[8.5px] font-semibold uppercase tracking-wide', kind.tile)}>
                            {kind.label}
                          </span>
                          <span
                            className={cn(
                              'ml-auto shrink-0 rounded px-1.5 py-px text-[8.5px] font-semibold uppercase tracking-wide',
                              task.state === 'done'
                                ? 'bg-emerald-500/10 text-emerald-300'
                                : failed
                                  ? 'bg-red-500/10 text-red-300'
                                  : task.state === 'cancelled'
                                    ? 'bg-white/5 text-neutral-400'
                                    : 'bg-accent/10 text-accent'
                            )}
                          >
                            {STATE_LABEL[task.state]}
                          </span>
                        </div>

                        <p className={cn('mt-0.5 truncate text-[10.5px]', failed ? 'text-red-300/90' : 'text-neutral-500')}>
                          {failed
                            ? task.error ?? 'Download failed'
                            : task.state === 'done'
                              ? `${detail ? `${detail} · ` : ''}${formatBytes(task.total || task.received)}`
                              : task.state === 'cancelled'
                                ? `${detail ? `${detail} · ` : ''}Cancelled`
                                : task.state === 'queued'
                                  ? `${detail ? `${detail} · ` : ''}Waiting to start`
                                  : `${detail ? `${detail} · ` : ''}${formatBytes(task.received)} / ${formatBytes(task.total)}${task.speed ? ` · ${formatBytes(task.speed)}/s` : ''}`}
                        </p>

                        {activeTask && (
                          <div className="mt-1.5 flex items-center gap-2">
                            <ProgressBar className="flex-1" value={percent} />
                            <span className="w-8 shrink-0 text-right text-[9.5px] text-neutral-400">{Math.round(percent)}%</span>
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {activeTask && (
                          <IconButton onClick={() => void window.api.downloads.cancel(task.id)} className="h-6 w-6" aria-label="Cancel download">
                            <X size={12} />
                          </IconButton>
                        )}
                        {failed && (
                          <IconButton onClick={() => void retry(task)} className="h-6 w-6" aria-label="Retry download" title="Retry">
                            <RotateCcw size={12} />
                          </IconButton>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-white/5 px-5 py-3 text-[10.5px] text-neutral-600">
          <span>
            {downloading > 0 ? `${downloading} downloading · ${queued} queued` : queued > 0 ? `${queued} queued` : 'Idle'} ·{' '}
            {downloads.length} total
          </span>
          <span className="shrink-0">Parallel downloads: {parallelLimit}</span>
        </div>
      </aside>
    </div>
  )
}
