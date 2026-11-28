import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronUp,
  Cpu,
  Download,
  Eraser,
  FileArchive,
  Gamepad2,
  Loader2,
  Package,
  RefreshCw,
  ScrollText,
  X,
  XCircle
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, IconButton, Modal, ProgressBar } from './ui'
import { cn, formatBytes } from '../lib/utils'
import type { TaskSnapshot } from '@shared/types'

/**
 * One bar for every background operation. It stays compact until there is more
 * than one task, and the panel keeps finished tasks with their log so a failure
 * can be read after the fact.
 */

const KIND_ICON: Record<TaskSnapshot['kind'], React.ReactNode> = {
  launch: <Gamepad2 size={13} />,
  java: <Cpu size={13} />,
  mods: <Package size={13} />,
  clean: <Eraser size={13} />,
  update: <RefreshCw size={13} />,
  modpack: <FileArchive size={13} />,
  download: <Download size={13} />,
  other: <Loader2 size={13} />
}

function eta(seconds?: number): string | undefined {
  if (!seconds || seconds < 1) return undefined
  if (seconds < 60) return `${seconds}s left`
  const minutes = Math.round(seconds / 60)
  return `${minutes} min left`
}

function Detail({ task }: { task: TaskSnapshot }): React.JSX.Element {
  const percent = task.percent ?? 0
  const etaText = task.state === 'running' ? eta(task.etaSeconds) : undefined
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <p className="truncate text-[11.5px] font-medium text-neutral-100">{task.title}</p>
        {task.steps && task.step && (
          <span className="shrink-0 text-[9.5px] text-neutral-500">
            Step {task.step} of {task.steps}
          </span>
        )}
      </div>
      <div className="mt-0.5 flex items-center gap-1.5">
        <p
          className={cn(
            'truncate text-[10px]',
            task.state === 'error' ? 'text-red-300' : task.state === 'done' ? 'text-emerald-300/80' : 'text-neutral-500'
          )}
        >
          {task.state === 'error' ? task.error ?? task.detail : task.detail ?? (task.state === 'running' ? 'Working...' : 'Done')}
        </p>
        {task.size ? (
          <span className="shrink-0 text-[9.5px] text-neutral-600">
            {formatBytes(task.received ?? 0)} / {formatBytes(task.size)}
          </span>
        ) : null}
        {task.speed ? <span className="shrink-0 text-[9.5px] text-neutral-600">{formatBytes(task.speed)}/s</span> : null}
        {etaText && <span className="shrink-0 text-[9.5px] text-neutral-600">{etaText}</span>}
      </div>
      {task.state === 'running' && (
        <div className="mt-1.5">
          {task.percent === undefined ? (
            <ProgressBar value={0} max={100} indeterminate />
          ) : (
            <ProgressBar
              value={percent}
              max={100}
              color={percent >= 100 ? 'green' : 'accent'}
            />
          )}
        </div>
      )}
    </div>
  )
}

export function TaskBar(): React.JSX.Element | null {
  const { tasks, tasksOpen, toggleTasks, clearTasks, toast, settings } = useApp()
  const [log, setLog] = useState<{ title: string; text: string } | null>(null)

  const active = tasks.filter((task) => task.state === 'running' || task.state === 'queued')
  const finished = tasks.filter((task) => task.state !== 'running' && task.state !== 'queued')
  if (!tasks.length) return null

  const primary = active[0] ?? finished[0]
  const overall = active.length && active.some((task) => task.percent !== undefined)
    ? active.filter((task) => task.percent !== undefined).reduce((total, task) => total + (task.percent ?? 0), 0) /
      active.filter((task) => task.percent !== undefined).length
    : undefined
  const animate = settings?.animations ?? true

  const openLog = async (task: TaskSnapshot): Promise<void> => {
    try {
      setLog({ title: task.title, text: await window.api.tasks.log(task.id) })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the task log')
    }
  }

  return (
    <>
      <div className={cn('pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-end p-3', animate && 'animate-fade-in')}>
        <div className="pointer-events-auto w-[380px] max-w-[92vw] overflow-hidden rounded-xl border border-white/10 bg-ink-850/95 shadow-2xl backdrop-blur">
          {!tasksOpen && primary && (
            <div className="flex items-center gap-2.5 px-3 py-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent">
                {KIND_ICON[primary.kind]}
              </div>
              <Detail task={primary} />
              {active.length > 1 && (
                <button
                  onClick={() => toggleTasks(true)}
                  className="shrink-0 rounded-md bg-white/5 px-1.5 py-1 text-[9.5px] font-medium text-neutral-300 hover:bg-white/10"
                >
                  +{active.length - 1} tasks
                </button>
              )}
              <IconButton className="h-6 w-6" onClick={() => toggleTasks(true)} title="Show all tasks">
                <ChevronUp size={13} />
              </IconButton>
              {active.length === 0 && (
                <IconButton className="h-6 w-6" onClick={() => toggleTasks(true)} title="Task history">
                  <ScrollText size={13} />
                </IconButton>
              )}
            </div>
          )}

          {tasksOpen && (
            <div className={cn('max-h-[52vh] overflow-y-auto', animate && 'animate-slide-up')}>
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-white/5 bg-ink-850/95 px-3 py-2 backdrop-blur">
                <p className="text-[11px] font-semibold text-white">Tasks</p>
                {active.length > 0 && <Badge color="accent">{active.length} running</Badge>}
                {finished.length > 0 && <span className="text-[9.5px] text-neutral-500">{finished.length} finished</span>}
                <div className="flex-1" />
                <Button variant="ghost" size="xs" onClick={() => void clearTasks()} disabled={!finished.length}>
                  Clear
                </Button>
                <IconButton className="h-6 w-6" onClick={() => toggleTasks(false)} title="Hide">
                  <X size={13} />
                </IconButton>
              </div>
              {overall !== undefined && active.length > 1 && (
                <div className="border-b border-white/5 px-3 py-2">
                  <div className="mb-1 flex items-center justify-between text-[9.5px] text-neutral-500">
                    <span>Overall progress</span>
                    <span>{Math.round(overall)}%</span>
                  </div>
                  <ProgressBar value={overall} max={100} />
                </div>
              )}
              <div className="divide-y divide-white/[0.04]">
                {tasks.map((task) => (
                  <div key={task.id} className="flex items-start gap-2.5 px-3 py-2.5">
                    <div
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                        task.state === 'done'
                          ? 'border-emerald-400/20 bg-emerald-500/10 text-emerald-300'
                          : task.state === 'error'
                            ? 'border-red-400/20 bg-red-500/10 text-red-300'
                            : task.state === 'cancelled'
                              ? 'border-white/10 bg-white/[0.04] text-neutral-500'
                              : 'border-accent/20 bg-accent/10 text-accent'
                      )}
                    >
                      {task.state === 'done' ? (
                        <CheckCircle2 size={13} />
                      ) : task.state === 'error' ? (
                        <XCircle size={13} />
                      ) : task.state === 'cancelled' ? (
                        <AlertTriangle size={13} />
                      ) : (
                        KIND_ICON[task.kind]
                      )}
                    </div>
                    <Detail task={task} />
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {task.state === 'running' && task.cancelable && (
                        <Button variant="ghost" size="xs" onClick={() => void window.api.tasks.cancel(task.id)}>
                          Cancel
                        </Button>
                      )}
                      <Button variant="ghost" size="xs" onClick={() => void openLog(task)}>
                        Log
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal open={Boolean(log)} onClose={() => setLog(null)} title={log?.title ?? 'Task log'} size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-white/5 bg-[#080808] p-3 text-[10.5px] leading-relaxed text-neutral-400">
          {log?.text ?? ''}
        </pre>
      </Modal>
    </>
  )
}
