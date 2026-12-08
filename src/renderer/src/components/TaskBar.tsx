import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ScrollText,
  Trash2,
  X,
  XCircle
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, IconButton, Modal, ProgressBar } from './ui'
import { RemoteImage } from './RemoteImage'
import { cn, formatBytes, mediaUrl } from '../lib/utils'
import type { TaskSnapshot } from '@shared/types'

/**
 * The full task history. The compact stack in Toasts is the quick view; this
 * panel is what opens from its "Tasks" button and from Downloads.
 *
 * One operation is one row. Rows are never removed by a timer here: Clear is
 * the only thing that empties the list, and it stays available for every task
 * that is not running.
 */

function eta(seconds?: number): string | undefined {
  if (!seconds || seconds < 1) return undefined
  if (seconds < 60) return `${seconds}s left`
  return `${Math.round(seconds / 60)} min left`
}

function stepLabel(task: TaskSnapshot): string | undefined {
  if (task.steps && task.step) return `Step ${task.step} of ${task.steps}`
  if (task.total && task.total > 1 && task.current !== undefined) {
    return `${Math.min(task.total, Math.round(task.current))} of ${task.total}`
  }
  return undefined
}

function stateTone(state: TaskSnapshot['state']): string {
  if (state === 'done') return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-300'
  if (state === 'error') return 'border-red-400/20 bg-red-500/10 text-red-300'
  if (state === 'stalled') return 'border-amber-400/25 bg-amber-500/10 text-amber-300'
  if (state === 'interrupted') return 'border-amber-400/20 bg-amber-500/[0.06] text-amber-200/80'
  if (state === 'cancelled') return 'border-white/10 bg-white/[0.04] text-neutral-500'
  return 'border-accent/20 bg-accent/10 text-accent'
}

function isActive(state: TaskSnapshot['state']): boolean {
  return state === 'running' || state === 'queued' || state === 'finalizing'
}

export function TaskBar(): React.JSX.Element | null {
  const tasks = useApp((state) => state.tasks)
  const tasksOpen = useApp((state) => state.tasksOpen)
  const toggleTasks = useApp((state) => state.toggleTasks)
  const clearTasks = useApp((state) => state.clearTasks)
  const instances = useApp((state) => state.instances)
  const toast = useApp((state) => state.toast)
  const [log, setLog] = useState<{ title: string; text: string } | null>(null)

  if (!tasksOpen) return null

  const active = tasks.filter((task) => isActive(task.state))
  const failed = tasks.filter(
    (task) =>
      task.state === 'error' ||
      task.state === 'cancelled' ||
      task.state === 'stalled' ||
      task.state === 'interrupted'
  )
  const finished = tasks.filter((task) => task.state === 'done')
  const ordered = [...active, ...failed, ...finished]

  const openLog = async (task: TaskSnapshot): Promise<void> => {
    try {
      setLog({ title: task.title, text: await window.api.tasks.log(task.id) })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the task log')
    }
  }

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-end p-3">
        <div className="task-panel-in pointer-events-auto w-[372px] max-w-[92vw] overflow-hidden rounded-xl border border-white/10 bg-ink-850 shadow-xl">
          <div className="flex items-center gap-2 border-b border-white/5 px-3 py-2">
            <p className="text-[11px] font-semibold text-white">Tasks</p>
            {active.length > 0 && <Badge color="accent">{active.length} running</Badge>}
            {failed.length > 0 && <Badge color="red">{failed.length} failed</Badge>}
            <div className="flex-1" />
            <Button
              variant="ghost"
              size="xs"
              onClick={() => void clearTasks()}
              disabled={!failed.length && !finished.length}
              title="Remove finished, failed, stalled and interrupted tasks"
            >
              <Trash2 size={11} /> Clear
            </Button>
            <IconButton className="h-6 w-6" onClick={() => toggleTasks(false)} aria-label="Hide tasks">
              <X size={13} />
            </IconButton>
          </div>

          <div className="max-h-[52vh] overflow-y-auto">
            {ordered.length === 0 ? (
              <p className="px-3 py-6 text-center text-[11px] text-neutral-500">Nothing has run yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.04]">
                {ordered.map((task) => {
                  const instance = task.instanceId
                    ? instances.find((entry) => entry.id === task.instanceId)
                    : undefined
                  const activeRow = isActive(task.state)
                  const steps = stepLabel(task)
                  return (
                    <div key={task.id} className="flex items-start gap-2.5 px-3 py-2">
                      <span
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border',
                          stateTone(task.state)
                        )}
                      >
                                                    {instance ? (
                          <RemoteImage
                            src={instance.icon ? mediaUrl(instance.icon) : undefined}
                            seed={instance.name}
                            letter
                            className="h-full w-full"
                          />
                        ) : task.state === 'done' ? (
                          <CheckCircle2 size={13} />
                        ) : task.state === 'error' ? (
                          <XCircle size={13} />
                        ) : task.state === 'cancelled' || task.state === 'stalled' || task.state === 'interrupted' ? (
                          <AlertTriangle size={13} />
                        ) : (
                          <Loader2 size={13} className="animate-spin" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[11.5px] font-medium text-neutral-100">{task.title}</p>
                          {steps && <span className="shrink-0 text-[9px] text-neutral-500">{steps}</span>}
                        </div>
                        <p
                          className={cn(
                            'truncate text-[10px]',
                            task.state === 'error'
                              ? 'text-red-300'
                              : task.state === 'stalled' || task.state === 'interrupted'
                                ? 'text-amber-300/90'
                                : task.state === 'done'
                                  ? 'text-emerald-300/80'
                                  : 'text-neutral-500'
                          )}
                        >
                          {task.state === 'error'
                            ? task.error ?? task.detail
                            : task.state === 'stalled'
                              ? task.detail ?? 'Taking longer than usual'
                              : task.state === 'interrupted'
                                ? task.error ?? 'Interrupted when the launcher closed'
                                : task.detail ?? (activeRow ? 'Working…' : 'Done')}
                        </p>
                        {activeRow && (
                          <div className="mt-1">
                            {task.percent === undefined ? (
                              <ProgressBar value={0} max={100} indeterminate />
                            ) : (
                              <ProgressBar value={task.percent} max={100} />
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {task.size ? (
                          <span className="text-[9px] text-neutral-600">
                            {formatBytes(task.received ?? 0)} / {formatBytes(task.size)}
                          </span>
                        ) : null}
                        {activeRow && task.etaSeconds ? (
                          <span className="text-[9px] text-neutral-600">{eta(task.etaSeconds)}</span>
                        ) : null}
                        {activeRow && task.cancelable && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => void window.api.tasks.cancel(task.id)}
                            className="text-red-300/80 hover:text-red-200"
                          >
                            Cancel
                          </Button>
                        )}
                        {!activeRow && task.canRetry && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => void window.api.tasks.retry(task.id)}
                          >
                            Retry
                          </Button>
                        )}
                        <IconButton className="h-6 w-6" onClick={() => void openLog(task)} title="View log">
                          <ScrollText size={12} />
                        </IconButton>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal open={Boolean(log)} onClose={() => setLog(null)} title={log?.title ?? 'Task log'} size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-white/5 bg-ink-950 p-3 text-[10.5px] leading-relaxed text-neutral-400">
          {log?.text ?? ''}
        </pre>
      </Modal>
    </>
  )
}
