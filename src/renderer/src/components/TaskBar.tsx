import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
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
 * One bar for every background operation.
 *
 * Rules this panel follows:
 * - one operation = one card (the task service reuses the key per instance);
 * - finished cards leave after 5 s, pausing while the pointer is over them;
 * - errors and cancellations stay until the user clears them;
 * - the history is never deleted here: it stays on the Downloads page.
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

/** How long a successful card stays after it finished. */
const DISMISS_MS = 5000
const EXIT_MS = 220
const MAX_VISIBLE = 5

function eta(seconds?: number): string | undefined {
  if (!seconds || seconds < 1) return undefined
  if (seconds < 60) return `${seconds}s left`
  const minutes = Math.round(seconds / 60)
  return `${minutes} min left`
}

/** Steps like \"3 of 4 mods\" when the operation reports a counter. */
function stepLabel(task: TaskSnapshot): string | undefined {
  if (task.steps && task.step) return `Step ${task.step} of ${task.steps}`
  if (task.total && task.total > 1 && task.current !== undefined) {
    return `${Math.min(task.total, Math.round(task.current) + (task.state === 'running' ? 1 : 0))} of ${task.total}`
  }
  return undefined
}

function Detail({ task, compact }: { task: TaskSnapshot; compact: boolean }): React.JSX.Element {
  const percent = task.percent ?? 0
  const etaText = task.state === 'running' ? eta(task.etaSeconds) : undefined
  const steps = stepLabel(task)

  if (compact) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <p className="truncate text-[11.5px] font-medium text-neutral-200">{task.title}</p>
        <span
          className={cn(
            'truncate text-[10px]',
            task.state === 'error' ? 'text-red-300' : 'text-emerald-300/70'
          )}
        >
          · {task.state === 'error' ? task.error ?? task.detail : task.detail ?? 'Done'}
        </span>
      </div>
    )
  }

  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <p className="truncate text-[11.5px] font-medium text-neutral-100">{task.title}</p>
        {steps && <span className="shrink-0 text-[9.5px] text-neutral-500">{steps}</span>}
      </div>
      <div className="mt-0.5 flex items-center gap-1.5">
        <p
          className={cn(
            'truncate text-[10px]',
            task.state === 'error' ? 'text-red-300' : task.state === 'done' ? 'text-emerald-300/80' : 'text-neutral-500'
          )}
        >
          {task.state === 'error'
            ? task.error ?? task.detail
            : task.detail ?? (task.state === 'running' ? 'Working...' : 'Done')}
        </p>
        {task.size ? (
          <span className="shrink-0 text-[9.5px] text-neutral-600">
            {formatBytes(task.received ?? 0)} / {formatBytes(task.size)}
          </span>
        ) : null}
        {task.speed ? <span className="shrink-0 text-[9.5px] text-neutral-600">{formatBytes(task.speed)}/s</span> : null}
        {etaText && <span className="shrink-0 text-[9.5px] text-neutral-600">{etaText}</span>}
        {task.percent !== undefined && task.state === 'running' && (
          <span className="shrink-0 text-[9.5px] text-neutral-500">{Math.round(percent)}%</span>
        )}
      </div>
      {task.state === 'running' && (
        <div className="mt-1.5">
          {task.percent === undefined ? (
            <ProgressBar value={0} max={100} indeterminate />
          ) : (
            <ProgressBar value={percent} max={100} color={percent >= 100 ? 'green' : 'accent'} />
          )}
        </div>
      )}
    </div>
  )
}

function stateTone(state: TaskSnapshot['state']): string {
  if (state === 'done') return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-300'
  if (state === 'error') return 'border-red-400/20 bg-red-500/10 text-red-300'
  if (state === 'cancelled') return 'border-white/10 bg-white/[0.04] text-neutral-500'
  return 'border-accent/20 bg-accent/10 text-accent'
}

export function TaskBar(): React.JSX.Element | null {
  const { tasks, tasksOpen, toggleTasks, clearTasks, toast, settings } = useApp()
  const [log, setLog] = useState<{ title: string; text: string } | null>(null)
  const [hovering, setHovering] = useState(false)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [leaving, setLeaving] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState(false)
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const animate = settings?.animations ?? true

  const active = useMemo(
    () => tasks.filter((task) => task.state === 'running' || task.state === 'queued'),
    [tasks]
  )
  const failed = useMemo(
    () => tasks.filter((task) => task.state === 'error' || task.state === 'cancelled'),
    [tasks]
  )
  const done = useMemo(() => tasks.filter((task) => task.state === 'done'), [tasks])

  // Successful cards leave on their own; errors, cancellations and running
  // tasks are never removed by the timer.
  useEffect(() => {
    const live = new Set(tasks.map((task) => task.id))
    for (const [id, timer] of timers.current) {
      const task = tasks.find((entry) => entry.id === id)
      if (!task || task.state !== 'done' || !live.has(id)) {
        clearTimeout(timer)
        timers.current.delete(id)
      }
    }
    if (hovering) {
      // Pause: the countdown restarts when the pointer leaves the panel.
      for (const [id, timer] of timers.current) {
        clearTimeout(timer)
        timers.current.delete(id)
      }
      return
    }
    for (const task of done) {
      if (dismissed.has(task.id) || timers.current.has(task.id)) continue
      const wait = Math.max(0, DISMISS_MS - (Date.now() - (task.endedAt ?? Date.now())))
      timers.current.set(
        task.id,
        setTimeout(() => {
          timers.current.delete(task.id)
          setLeaving((current) => new Set(current).add(task.id))
          timers.current.set(
            task.id,
            setTimeout(() => {
              timers.current.delete(task.id)
              setDismissed((current) => new Set(current).add(task.id))
            }, animate ? EXIT_MS : 0)
          )
        }, wait)
      )
    }
  }, [tasks, done, hovering, dismissed, animate])

  useEffect(() => {
    const current = timers.current
    return () => {
      for (const timer of current.values()) clearTimeout(timer)
      current.clear()
    }
  }, [])

  // A dismissed id that comes back as a new run (same operation reopened) must
  // be visible again.
  useEffect(() => {
    const visible = new Set(tasks.map((task) => task.id))
    setDismissed((current) => {
      const next = new Set([...current].filter((id) => visible.has(id)))
      return next.size === current.size ? current : next
    })
  }, [tasks])

  const visibleOrdered = [...active, ...failed, ...done.filter((task) => !dismissed.has(task.id))]
    .filter((task) => !dismissed.has(task.id))
    .slice(0, expanded ? undefined : MAX_VISIBLE)
  const hiddenCount = active.length + failed.length + done.filter((task) => !dismissed.has(task.id)).length - visibleOrdered.length

  const primary = active[0] ?? failed[0] ?? done.find((task) => !dismissed.has(task.id))
  if (!tasks.length || (!primary && !tasksOpen)) return null

  const openLog = async (task: TaskSnapshot): Promise<void> => {
    try {
      setLog({ title: task.title, text: await window.api.tasks.log(task.id) })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the task log')
    }
  }

  const showLogForGroup = (task: TaskSnapshot): void => {
    void openLog(task)
  }

  return (
    <>
      <div
        className={cn('pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-end p-3', animate && 'animate-fade-in')}
      >
        <div
          className={cn(
            'pointer-events-auto w-[380px] max-w-[92vw] overflow-hidden rounded-xl border border-white/10 bg-ink-850/95 shadow-2xl backdrop-blur',
            animate && 'task-panel-in'
          )}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
        >
          {!tasksOpen && primary && (
            <div className="flex items-center gap-2.5 px-3 py-2">
              <div
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                  stateTone(primary.state)
                )}
              >
                {KIND_ICON[primary.kind]}
              </div>
              <Detail task={primary} compact={false} />
              {active.length > 1 && (
                <button
                  onClick={() => toggleTasks(true)}
                  className="shrink-0 rounded-md bg-white/5 px-1.5 py-1 text-[9.5px] font-medium text-neutral-300 transition-colors hover:bg-white/10"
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
                {active.length > 0 && (
                  <Badge color="accent">
                    {active.length} on the go
                  </Badge>
                )}
                {failed.length > 0 && <Badge color="red">{failed.length} failed</Badge>}
                <div className="flex-1" />
                <Button variant="ghost" size="xs" onClick={() => void clearTasks()} disabled={!done.length && !failed.length}>
                  Clear
                </Button>
                <IconButton className="h-6 w-6" onClick={() => toggleTasks(false)} title="Hide">
                  <X size={13} />
                </IconButton>
              </div>

              <div className="divide-y divide-white/[0.04]">
                {visibleOrdered.map((task) => {
                  const compact = task.state === 'done'
                  const isLeaving = leaving.has(task.id)
                  return (
                    <div
                      key={task.id}
                      className={cn(
                        'flex items-start gap-2.5 px-3 py-2.5',
                        animate && 'task-card-in',
                        animate && isLeaving && 'task-card-out'
                      )}
                    >
                      <div
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                          stateTone(task.state)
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
                      <Detail task={task} compact={compact} />
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {task.state === 'running' && task.cancelable && (
                          <Button variant="ghost" size="xs" onClick={() => void window.api.tasks.cancel(task.id)}>
                            Cancel
                          </Button>
                        )}
                        <Button variant="ghost" size="xs" onClick={() => showLogForGroup(task)}>
                          Log
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {hiddenCount > 0 && (
                <button
                  onClick={() => setExpanded(true)}
                  className="flex w-full items-center justify-center gap-1 border-t border-white/5 py-1.5 text-[10px] text-neutral-500 transition-colors hover:bg-white/[0.03] hover:text-neutral-200"
                >
                  <ChevronDown size={11} /> Show {hiddenCount} more
                </button>
              )}
              {expanded && visibleOrdered.length > MAX_VISIBLE && (
                <button
                  onClick={() => setExpanded(false)}
                  className="flex w-full items-center justify-center gap-1 border-t border-white/5 py-1.5 text-[10px] text-neutral-500 transition-colors hover:bg-white/[0.03] hover:text-neutral-200"
                >
                  <ChevronUp size={11} /> Show less
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal open={Boolean(log)} onClose={() => setLog(null)} title={log?.title ?? 'Task log'} size="lg">
        {log ? (
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-white/5 bg-[#080808] p-3 text-[10.5px] leading-relaxed text-neutral-400">
            {log.text}
          </pre>
        ) : null}
      </Modal>
    </>
  )
}
