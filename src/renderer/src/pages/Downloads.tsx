import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download as DownloadIcon,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Trash2,
  XCircle
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, IconButton, Modal, ProgressBar } from '../components/ui'
import { cn, formatBytes, formatDate } from '../lib/utils'
import { RemoteImage } from '../components/RemoteImage'
import type { TaskSnapshot } from '@shared/types'

/**
 * Downloads: the download manager rows plus every task the launcher ran, with
 * its log. The global bar is the quick view; this page is the full history.
 */

function statusTone(state: TaskSnapshot['state']): string {
  if (state === 'done') return 'text-[#4ADE80]'
  if (state === 'error') return 'text-[#F87171]'
  if (state === 'cancelled') return 'text-[#8B909C]'
  return 'text-accent'
}

export function DownloadsPage(): React.JSX.Element {
  const tasks = useApp((state) => state.tasks)

  const downloads = useApp((state) => state.downloads)

  const clearTasks = useApp((state) => state.clearTasks)

  const toast = useApp((state) => state.toast)

  const settings = useApp((state) => state.settings)
  const [log, setLog] = useState<{ title: string; text: string } | null>(null)

  const isActive = (task: TaskSnapshot): boolean =>
    task.state === 'running' || task.state === 'queued' || task.state === 'finalizing'
  const activeTasks = tasks.filter(isActive)
  const history = tasks.filter((task) => !isActive(task))
  const activeDownloads = downloads.filter((task) => task.state === 'downloading' || task.state === 'queued')

  const openLog = async (task: TaskSnapshot): Promise<void> => {
    try {
      setLog({ title: task.title, text: await window.api.tasks.log(task.id) })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the task log')
    }
  }

  return (
    <div className="p-6 pb-24">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-display text-lg font-semibold text-[#F4F5F7]">Downloads</h1>
        {activeTasks.length > 0 && <Badge color="accent">{activeTasks.length} running</Badge>}
        <div className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => void window.api.downloads.clearFinished()}>
          <Trash2 size={12} /> Clear finished downloads
        </Button>
        <Button variant="secondary" size="sm" disabled={!history.length} onClick={() => void clearTasks()}>
          <Trash2 size={12} /> Clear task history
        </Button>
      </div>
      <p className="mt-1 text-[11px] text-[#8B909C]">
        Game launches, Java runtimes, mod scans and content installs are tracked here. Progress also shows on the
        taskbar icon.
      </p>

      <section className="mt-5">
        <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#8B909C]">Running</h2>
        {activeTasks.length === 0 ? (
          <div className="rounded-[14px] border border-[#242832] bg-[#12151B] px-4 py-6 text-center text-[11.5px] text-[#8B909C]">
            Nothing is running right now.
          </div>
        ) : (
          <div className="divide-y divide-[#1C1F26] overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
            {activeTasks.map((task) => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-3">
                <RefreshCw size={14} className={cn('shrink-0', settings?.animations === false ? '' : 'animate-spin', 'text-accent')} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[12px] font-medium text-[#F4F5F7]">{task.title}</p>
                    {task.steps && task.step && (
                      <span className="text-[9.5px] text-[#8B909C]">
                        Step {task.step} of {task.steps}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-[#8B909C]">
                    {task.state === 'finalizing' ? task.detail ?? 'Finalizing…' : task.detail ?? 'Working...'}
                  </p>
                  <div className="mt-1.5">
                    {task.percent === undefined ? (
                      <ProgressBar value={0} max={100} indeterminate />
                    ) : (
                      <ProgressBar value={task.percent} max={100} />
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10.5px] text-[#A7ACB8]">
                    {task.percent !== undefined ? `${Math.round(task.percent)}%` : '—'}
                  </p>
                  {task.etaSeconds ? <p className="text-[9.5px] text-[#6B707C]">{task.etaSeconds}s left</p> : null}
                </div>
                <IconButton onClick={() => void openLog(task)} title="View log">
                  <ScrollText size={13} />
                </IconButton>
                {task.cancelable && (
                  <Button variant="ghost" size="xs" onClick={() => void window.api.tasks.cancel(task.id)}>
                    Cancel
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-5">
        <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#8B909C]">
          Transfers {activeDownloads.length ? `(${activeDownloads.length} active)` : ''}
        </h2>
        {downloads.length === 0 ? (
          <EmptyState
            icon={<DownloadIcon size={24} />}
            title="No transfers yet"
            description="Installs from Browse and Add Content appear here with live progress."
          />
        ) : (
          <div className="divide-y divide-[#1C1F26] overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
            {downloads.slice(0, 40).map((task) => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-2.5">
                {/* The provider logo, cached by the main process. A missing or
                    broken one falls back to the project initial, never to a
                    broken-image glyph, and the box is always 8x8 so the row
                    does not jump when the picture arrives. */}
                <RemoteImage
                  src={task.iconUrl}
                  seed={task.label}
                  letter
                  className="h-8 w-8 shrink-0"
                  rounded="rounded-md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-[#F4F5F7]">{task.label}</p>
                  <p className="truncate text-[9.5px] text-[#6B707C]">
                    {task.total ? `${formatBytes(task.received)} / ${formatBytes(task.total)}` : task.detail ?? ''}
                    {task.speed ? ` · ${formatBytes(task.speed)}/s` : ''}
                  </p>
                </div>
                <span className={cn('shrink-0 text-[10px]', task.state === 'error' ? 'text-[#F87171]' : 'text-[#8B909C]')}>
                  {task.state}
                </span>
                {task.state === 'error' && (
                  <IconButton onClick={() => void window.api.downloads.retry(task.id).catch(() => undefined)} title="Retry">
                    <RotateCcw size={12} />
                  </IconButton>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-5">
        <h2 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#8B909C]">History</h2>
        {history.length === 0 ? (
          <p className="rounded-[14px] border border-[#242832] bg-[#12151B] px-4 py-6 text-center text-[11.5px] text-[#8B909C]">
            Finished tasks will be listed here.
          </p>
        ) : (
          <div className="divide-y divide-[#1C1F26] overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
            {history.map((task) => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-2.5">
                {task.state === 'done' ? (
                  <CheckCircle2 size={13} className="shrink-0 text-[#4ADE80]" />
                ) : task.state === 'error' ? (
                  <XCircle size={13} className="shrink-0 text-[#F87171]" />
                ) : (
                  <AlertTriangle size={13} className="shrink-0 text-accent/80" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-[#F4F5F7]">{task.title}</p>
                  <p className={cn('truncate text-[9.5px]', task.state === 'error' ? 'text-[#F87171]/80' : 'text-[#6B707C]')}>
                    {task.error ?? task.detail ?? task.state}
                  </p>
                </div>
                <span className="shrink-0 text-[9.5px] text-[#6B707C]">
                  {task.state === 'stalled'
                    ? 'Taking longer'
                    : task.state === 'interrupted'
                      ? 'Interrupted'
                      : task.endedAt
                        ? formatDate(task.endedAt)
                        : ''}
                </span>
                {task.canRetry && (
                  <IconButton onClick={() => void window.api.tasks.retry(task.id)} title="Retry">
                    <RotateCcw size={12} />
                  </IconButton>
                )}
                <IconButton onClick={() => void openLog(task)} title="View log">
                  <ScrollText size={12} />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal open={Boolean(log)} onClose={() => setLog(null)} title={log?.title ?? 'Task log'} size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-[#242832] bg-[#0D0F13] p-3 text-[10.5px] leading-relaxed text-[#A7ACB8]">
          {log?.text ?? ''}
        </pre>
      </Modal>
    </div>
  )
}
