import { useState } from 'react'
import { RefreshCw, RotateCcw, ScrollText, Trash2 } from 'lucide-react'
import { useApp } from '../store'
import { Button, EmptyState, IconButton, Modal, ProgressBar } from '../components/ui'
import { cn, formatBytes, formatDate } from '../lib/utils'
import { RemoteImage } from '../components/RemoteImage'
import { formatSpeed } from '@shared/progress'
import type { DownloadTask, TaskSnapshot } from '@shared/types'

function isActiveTask(task: TaskSnapshot): boolean {
  return task.state === 'running' || task.state === 'queued' || task.state === 'finalizing'
}

function isActiveDownload(task: DownloadTask): boolean {
  return task.state === 'downloading' || task.state === 'queued' || task.state === 'paused'
}

export function DownloadsPage(): React.JSX.Element {
  const tasks = useApp((state) => state.tasks)
  const downloads = useApp((state) => state.downloads)
  const clearTasks = useApp((state) => state.clearTasks)
  const toast = useApp((state) => state.toast)
  const [log, setLog] = useState<{ title: string; text: string } | null>(null)

  const activeTasks = tasks.filter(isActiveTask)
  const history = tasks.filter((task) => !isActiveTask(task))
  const activeDownloads = downloads.filter(isActiveDownload)
  const finishedDownloads = downloads.filter((task) => !isActiveDownload(task))

  const completedCount = downloads.filter((task) => task.state === 'done').length
  const failedCount = downloads.filter((task) => task.state === 'error').length
  const downloadingCount = activeDownloads.length

  const openLog = async (task: TaskSnapshot): Promise<void> => {
    try {
      setLog({ title: task.title, text: await window.api.tasks.log(task.id) })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the task log')
    }
  }

  const nothing =
    activeTasks.length === 0 && history.length === 0 && downloads.length === 0

  const downloadCard = (task: DownloadTask): React.JSX.Element => {
    const done = task.state === 'done'
    const failed = task.state === 'error' || task.state === 'cancelled'
    const percent = task.total > 0 ? Math.round((task.received / task.total) * 100) : 0
    const color = failed ? '#F87171' : done ? '#4ADE80' : 'rgb(var(--accent))'
    return (
      <div key={task.id} className="flex items-center gap-4 rounded-[14px] border border-[#242832] bg-[#12151B] px-[18px] py-3.5">
        <RemoteImage
          src={task.iconUrl}
          seed={task.label}
          letter
          letterSize={20}
          className="h-11 w-11 shrink-0"
          rounded="rounded-[10px]"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-[#F4F5F7]" title={task.label}>
            {task.label}
          </p>
          <p className="mt-0.5 truncate text-[12px] text-[#8B909C]">
            {task.detail ? `${task.detail} · ` : ''}
            {formatBytes(task.received)}
            {task.total > 0 ? ` / ${formatBytes(task.total)}` : ''}
            {isActiveDownload(task) && task.speed > 0 ? ` · ${formatSpeed(task.speed)}` : ''}
          </p>
          <div className="mt-2">
            {isActiveDownload(task) && task.total <= 0 ? (
              <ProgressBar value={0} max={100} indeterminate />
            ) : (
              <div className="h-1.5 w-full overflow-hidden rounded-[3px] bg-[#242832]">
                <div
                  className="h-full w-full origin-left rounded-[3px] transition-transform duration-200 ease-out"
                  style={{
                    transform: `scaleX(${(failed ? Math.max(8, percent) : done ? 100 : percent) / 100})`,
                    backgroundColor: color
                  }}
                />
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-right text-[13px] font-medium sm:block" style={{ color }}>
            {isActiveDownload(task)
              ? task.total > 0
                ? `Downloading · ${percent}%`
                : 'Downloading…'
              : done
                ? '✓ Completed'
                : `✕ Failed${task.error ? ` · ${task.error}` : ''}`}
          </span>
          <Button
            variant="secondary"
           
            onClick={() => {
              if (isActiveDownload(task)) void window.api.downloads.cancel(task.id)
              else if (done) void window.api.app.openPath('data')
              else void window.api.downloads.retry(task.id)
            }}
          >
            {isActiveDownload(task) ? 'Cancel' : done ? 'Open folder' : 'Retry'}
          </Button>
        </div>
      </div>
    )
  }

  const taskCard = (task: TaskSnapshot): React.JSX.Element => {
    const active = isActiveTask(task)
    const failed = task.state === 'error'
    const done = task.state === 'done'
    const color = failed ? '#F87171' : done ? '#4ADE80' : 'rgb(var(--accent))'
    return (
      <div key={task.id} className="flex items-center gap-4 rounded-[14px] border border-[#242832] bg-[#12151B] px-[18px] py-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#1C1F26]">
          {active ? (
            <RefreshCw size={18} className="text-accent" />
          ) : (
            <ScrollText size={18} className={failed ? 'text-[#F87171]' : 'text-[#4ADE80]'} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-[#F4F5F7]">{task.title}</p>
          <p className="truncate text-[12px] text-[#8B909C]">
            {task.error ?? task.detail ?? (task.state === 'running' ? 'Working...' : task.state)}
            {task.steps && task.step ? ` · Step ${task.step} of ${task.steps}` : ''}
          </p>
          {active && (task.received !== undefined || task.size !== undefined) && (
            <p className="mt-0.5 truncate text-[11px] text-[#6B707C]">
              {formatBytes(task.received ?? 0)}
              {task.size && task.size > 0 ? ` / ${formatBytes(task.size)}` : ''}
              {task.speed && task.speed > 0 ? ` · ${formatSpeed(task.speed)}` : ''}
              {task.etaSeconds && task.etaSeconds > 0 ? ` · ${Math.round(task.etaSeconds)}s left` : ''}
            </p>
          )}
          {active && (
            <div className="mt-2">
              {task.percent === undefined ? (
                <ProgressBar value={0} max={100} indeterminate />
              ) : (
                <ProgressBar value={task.percent} max={100} />
              )}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-right text-[13px] font-medium sm:block" style={{ color }}>
            {active
              ? task.percent !== undefined
                ? `Downloading · ${Math.round(task.percent)}%`
                : 'Working...'
              : done
                ? '✓ Completed'
                : `✕ Failed${task.error ? ` · ${task.error}` : ''}`}
          </span>
          {!active && task.endedAt && (
            <span className="hidden text-[12px] text-[#6B707C] lg:block">{formatDate(task.endedAt)}</span>
          )}
          <IconButton onClick={() => void openLog(task)} title="View log" aria-label="View log">
            <ScrollText size={15} />
          </IconButton>
          {active && task.cancelable ? (
            <Button
              variant="secondary"
             
              onClick={() => void window.api.tasks.cancel(task.id)}
            >
              Cancel
            </Button>
          ) : task.canRetry ? (
            <Button
              variant="secondary"
             
              onClick={() => void window.api.tasks.retry(task.id)}
            >
              Retry
            </Button>
          ) : done ? (
            <Button
              variant="secondary"
             
              onClick={() => void window.api.app.openPath('data')}
            >
              Open folder
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className="px-10 pb-24">
      <div className="mb-5 mt-7 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-semibold leading-tight text-[#F4F5F7]">Downloads</h1>
          <p className="mt-1 text-[13px] text-[#8B909C]">See what is downloading, finished or failed</p>
        </div>
        <Button
          variant="secondary"
         
          onClick={() => void window.api.downloads.clearFinished()}
        >
          Clear finished
        </Button>
      </div>

      {nothing ? (
        <EmptyState title="No downloads yet" description="Installs, game launches, Java runtimes and mod scans appear here." />
      ) : (
        <>
          <div className="stagger-grid mb-6 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
            <div className="rounded-[14px] border border-[#242832] bg-[#12151B] p-[18px]">
              <p className="text-[13px] text-[#8B909C]">Downloading</p>
              <p className="mt-2 text-[30px] font-semibold leading-none" style={{ color: 'rgb(var(--accent))' }}>
                {downloadingCount}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#242832] bg-[#12151B] p-[18px]">
              <p className="text-[13px] text-[#8B909C]">Completed</p>
              <p className="mt-2 text-[30px] font-semibold leading-none" style={{ color: '#4ADE80' }}>
                {completedCount}
              </p>
            </div>
            <div className="rounded-[14px] border border-[#242832] bg-[#12151B] p-[18px]">
              <p className="text-[13px] text-[#8B909C]">Failed</p>
              <p className="mt-2 text-[30px] font-semibold leading-none" style={{ color: '#F87171' }}>
                {failedCount}
              </p>
            </div>
          </div>

          <section className="mb-6">
            <h2 className="mb-3 text-[12px] font-medium uppercase tracking-[0.1em] text-[#8B909C]">IN PROGRESS</h2>
            {activeDownloads.length === 0 && activeTasks.length === 0 ? (
              <p className="rounded-[14px] border border-[#242832] bg-[#12151B] px-4 py-5 text-center text-[13px] text-[#8B909C]">
                Nothing is downloading right now.
              </p>
            ) : (
              <div className="space-y-3">
                {activeDownloads.map(downloadCard)}
                {activeTasks.map(taskCard)}
              </div>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-[12px] font-medium uppercase tracking-[0.1em] text-[#8B909C]">FINISHED</h2>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearTasks()}
                  className="flex items-center gap-1.5 text-[12px] text-[#8B909C] hover:text-[#F4F5F7]"
                >
                  <Trash2 size={12} /> Clear history
                </button>
              )}
            </div>
            {finishedDownloads.length === 0 && history.length === 0 ? (
              <p className="rounded-[14px] border border-[#242832] bg-[#12151B] px-4 py-5 text-center text-[13px] text-[#8B909C]">
                Finished downloads will be listed here.
              </p>
            ) : (
              <div className="space-y-3">
                {finishedDownloads.slice(0, 40).map(downloadCard)}
                {history.map(taskCard)}
              </div>
            )}
          </section>
        </>
      )}

      <Modal open={Boolean(log)} onClose={() => setLog(null)} title={log?.title ?? 'Task log'} size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-[12px] border border-[#242832] bg-[#0D0F13] p-3 text-[11px] leading-relaxed text-[#A7ACB8]">
          {log?.text ?? ''}
        </pre>
      </Modal>
    </div>
  )
}
