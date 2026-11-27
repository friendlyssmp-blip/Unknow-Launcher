import { useState } from 'react'
import { ArrowDownToLine, CheckCircle2, Download, Pause, Trash2, X, XCircle } from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, IconButton, ProgressBar, Spinner } from './ui'
import { cn, formatBytes } from '../lib/utils'

export function DownloadsPanel(): React.JSX.Element | null {
  const { downloadsOpen, toggleDownloads, downloads, progress } = useApp()
  const [filter, setFilter] = useState<'active' | 'all'>('all')

  if (!downloadsOpen) return null
  const visible = filter === 'active' ? downloads.filter((task) => task.state === 'downloading' || task.state === 'queued') : downloads
  const active = downloads.filter((task) => task.state === 'downloading' || task.state === 'queued')

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/50 backdrop-blur-[2px]" onMouseDown={() => toggleDownloads(false)}>
      <aside
        className="flex h-full w-[420px] max-w-[92vw] flex-col border-l border-white/10 bg-ink-850 shadow-2xl animate-fade-in"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Download size={16} className="text-accent" /> Downloads
              {active.length > 0 && <Badge color="accent">{active.length} active</Badge>}
            </h2>
            <p className="mt-0.5 text-[11px] text-neutral-500">Game files, mods and Java runtimes</p>
          </div>
          <div className="flex items-center gap-1">
            <IconButton onClick={() => toggleDownloads(false)} aria-label="Close downloads">
              <X size={16} />
            </IconButton>
          </div>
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
          {(['all', 'active'] as const).map((value) => (
            <button
              key={value}
              onClick={() => setFilter(value)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors',
                filter === value ? 'bg-white/10 text-white' : 'text-neutral-500 hover:text-neutral-200'
              )}
            >
              {value}
            </button>
          ))}
          <div className="flex-1" />
          <Button variant="ghost" size="xs" onClick={() => void window.api.downloads.clear()}>
            <Trash2 size={12} /> Clear
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-8 py-20 text-center">
              <ArrowDownToLine size={28} className="mb-3 text-neutral-700" />
              <p className="text-sm text-neutral-300">No downloads yet</p>
              <p className="mt-1 text-[11px] text-neutral-600">
                Installs from Browse and Add Content appear here with live progress.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {visible.map((task) => {
                const percent = task.total ? (task.received / task.total) * 100 : 0
                return (
                  <div key={task.id} className="px-5 py-3">
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5">
                        {task.state === 'done' ? (
                          <CheckCircle2 size={15} className="text-emerald-400" />
                        ) : task.state === 'error' ? (
                          <XCircle size={15} className="text-red-400" />
                        ) : task.state === 'paused' || task.state === 'cancelled' ? (
                          <Pause size={15} className="text-neutral-500" />
                        ) : (
                          <Spinner size={14} className="text-accent" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-neutral-200">{task.label}</p>
                        <p className="mt-0.5 truncate text-[10.5px] text-neutral-500">
                          {task.state === 'error'
                            ? task.error
                            : task.state === 'done'
                              ? formatBytes(task.total || task.received)
                              : `${formatBytes(task.received)} / ${formatBytes(task.total)}${task.speed ? ` · ${formatBytes(task.speed)}/s` : ''}`}
                        </p>
                        {(task.state === 'downloading' || task.state === 'queued') && (
                          <ProgressBar className="mt-1.5" value={percent} />
                        )}
                      </div>
                      {(task.state === 'downloading' || task.state === 'queued') && (
                        <IconButton onClick={() => void window.api.downloads.cancel(task.id)} className="h-6 w-6" aria-label="Cancel">
                          <X size={12} />
                        </IconButton>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className="border-t border-white/5 px-5 py-3 text-[10.5px] text-neutral-600">
          Parallel downloads: {active.length > 0 ? `${active.length} in progress` : 'idle'}
        </div>
      </aside>
    </div>
  )
}
