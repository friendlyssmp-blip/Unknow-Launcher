import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  ScrollText,
  X
} from 'lucide-react'
import { useApp, type Toast } from '../store'
import { RemoteImage } from './RemoteImage'
import { Modal } from './ui'
import { cn, formatBytes, mediaUrl } from '../lib/utils'
import type { TaskSnapshot } from '@shared/types'

/**
 * The notification stack: the only place where a short notice and a running
 * operation are shown. It reads the same task list as the Tasks panel, so a
 * card can never disagree with the history.
 *
 * Rules:
 * - four rows are visible; the rest collapse into "+N more";
 * - notices of one operation share an expandable row instead of repeating;
 * - success leaves after four seconds, errors stay until dismissed, progress
 *   stays while the task runs;
 * - hovering or focusing the stack pauses every countdown;
 * - animation is transform/opacity only, reduced motion is honoured by CSS.
 */

const MAX_VISIBLE = 3
const SUCCESS_MS = 2500
const TOAST_MS: Record<Toast['kind'], number> = { info: SUCCESS_MS, success: SUCCESS_MS, error: 0 }

const KIND_LABEL: Record<TaskSnapshot['kind'], string> = {
  launch: 'Launching the game',
  java: 'Preparing Java',
  mods: 'Installing mods',
  clean: 'Cleaning files',
  update: 'Updating',
  modpack: 'Installing content',
  download: 'Downloading',
  other: 'Working'
}

/**
 * Countdown that survives pause/resume and never fires for a hidden row.
 * `delay` is the time left; the hook keeps what remains when paused.
 */
function useAutoDismiss(enabled: boolean, delay: number, paused: boolean, onDone: () => void): void {
  const remaining = useRef(Math.max(0, delay))
  const callback = useRef(onDone)
  callback.current = onDone

  useEffect(() => {
    if (!enabled || paused) return
    const startedAt = Date.now()
    const timer = window.setTimeout(() => callback.current(), Math.max(0, remaining.current))
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt))
    }
  }, [enabled, paused])
}

function ActionButton({
  children,
  onClick,
  tone = 'default'
}: {
  children: React.ReactNode
  onClick: () => void
  tone?: 'default' | 'danger'
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      className={cn(
        'shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors',
        tone === 'danger'
          ? 'text-[#F87171]/80 hover:bg-[#F87171]/10 hover:text-[#F87171]'
          : 'text-[#A7ACB8] hover:bg-[#1C1F26] hover:text-[#F4F5F7]'
      )}
    >
      {children}
    </button>
  )
}

function Detail({ task }: { task: TaskSnapshot }): string {
  if (task.state === 'error') return task.error ?? task.detail ?? 'Failed'
  if (task.state === 'cancelled') return 'Cancelled'
  if (task.state === 'interrupted') return task.error ?? 'Interrupted when the launcher closed'
  if (task.state === 'done') return task.detail ?? 'Done'
  if (task.state === 'stalled') return task.detail ?? 'Taking longer than usual'
  const parts: string[] = []
  if (task.total && task.total > 1 && task.current !== undefined) {
    parts.push(`${Math.min(task.total, Math.round(task.current))} of ${task.total}`)
  }
  if (task.detail) parts.push(task.detail)
  if (task.speed) parts.push(`${formatBytes(task.speed)}/s`)
  if (task.percent !== undefined) parts.push(`${Math.round(task.percent)}%`)
  return parts.join(' · ') || 'Working…'
}

/** States that still occupy a task slot and must not auto-dismiss. */
function isActive(state: TaskSnapshot['state']): boolean {
  return state === 'running' || state === 'queued' || state === 'finalizing'
}

function needsAttention(state: TaskSnapshot['state']): boolean {
  return state === 'stalled' || state === 'interrupted'
}

/** Thin line under a card: determinate when a total is known, pulsing when not. */
function ThinBar({ percent, indetermined }: { percent?: number; indetermined: boolean }): React.JSX.Element {
  return (
    <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[#1C1F26]">
      {indetermined ? (
        <span className="block h-full w-1/3 animate-pulse rounded-full bg-accent/60" />
      ) : (
        <span
          className="block h-full rounded-full bg-accent/60"
          style={{ width: `${Math.max(0, Math.min(100, percent ?? 0))}%` }}
        />
      )}
    </span>
  )
}

function TaskNotice({
  task,
  instance,
  paused,
  onHide,
  onLog
}: {
  task: TaskSnapshot
  instance?: { name: string; icon?: string }
  paused: boolean
  onHide: () => void
  onLog: () => void
}): React.JSX.Element {
  const done = task.state === 'done'
  useAutoDismiss(
    done,
    Math.max(0, SUCCESS_MS - (Date.now() - (task.endedAt ?? Date.now()))),
    paused,
    onHide
  )
  const failed = task.state === 'error' || task.state === 'cancelled'
  const active = isActive(task.state)
  const attention = needsAttention(task.state)
  const title = instance?.name ?? task.title

  return (
    <div
      role="status"
      className={cn(
        'toast-card pointer-events-auto relative overflow-hidden rounded-[14px] border bg-[#12151B]/95',
        failed
          ? 'border-[#F87171]/25'
          : attention
            ? 'border-accent/25'
            : active
              ? 'border-[#242832]'
              : 'border-[#4ADE80]/20'
      )}
    >
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <RemoteImage
          src={instance?.icon ? mediaUrl(instance.icon) : undefined}
          seed={instance?.name ?? task.title}
          letter
          letterSize={16}
          className="h-7 w-7 shrink-0"
          rounded="rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11.5px] font-medium text-[#F4F5F7]">{title}</p>
          <p
            className={cn(
              'truncate text-[10px]',
              failed ? 'text-[#F87171]/90' : attention ? 'text-accent/90' : 'text-[#8B909C]'
            )}
          >
            {Detail({ task })}
          </p>
        </div>
        {active && task.cancelable && (
          <ActionButton tone="danger" onClick={() => void window.api.tasks.cancel(task.id)}>
            Cancel
          </ActionButton>
        )}
        {(failed || attention) && task.canRetry && (
          <ActionButton onClick={() => void window.api.tasks.retry(task.id)}>Retry</ActionButton>
        )}
        <ActionButton onClick={onLog}>Log</ActionButton>
        {!active && (
          <button
            onClick={onHide}
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-0.5 text-[#6B707C] transition-colors hover:bg-[#1C1F26] hover:text-[#F4F5F7]"
          >
            <X size={11} />
          </button>
        )}
      </div>
      {active && (
        <ThinBar percent={task.percent} indetermined={task.percent === undefined} />
      )}
    </div>
  )
}

/** One row for every operation of the same instance (or the same kind). */
function TaskGroupRow({
  tasks,
  label,
  icon,
  paused,
  onHide,
  onLog
}: {
  tasks: TaskSnapshot[]
  label: string
  icon?: string
  paused: boolean
  onHide: (id: string) => void
  onLog: (task: TaskSnapshot) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const percents = tasks.map((task) => task.percent).filter((value): value is number => value !== undefined)
  const percent = percents.length ? percents.reduce((sum, value) => sum + value, 0) / percents.length : 0
  const failed = tasks.some(
    (task) => task.state === 'error' || task.state === 'cancelled' || needsAttention(task.state)
  )
  const detail = `${tasks.length} operations · ${Math.round(percent)}%`
  const done = tasks.every((task) => task.state === 'done')
  useAutoDismiss(done, SUCCESS_MS, paused, () => tasks.forEach((task) => onHide(task.id)))

  return (
    <div
      className={cn(
        'toast-card pointer-events-auto overflow-hidden rounded-[14px] border bg-[#12151B]/95',
        failed ? 'border-[#F87171]/25' : 'border-[#242832]'
      )}
    >
      <button
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left"
      >
        <RemoteImage
          src={icon ? mediaUrl(icon) : undefined}
          seed={label}
          letter
          letterSize={16}
          className="h-7 w-7 shrink-0"
          rounded="rounded-lg"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11.5px] font-medium text-[#F4F5F7]">{label}</span>
          <span className="block truncate text-[10px] text-[#8B909C]">{detail}</span>
        </span>
        {open ? <ChevronUp size={12} className="shrink-0 text-[#8B909C]" /> : <ChevronDown size={12} className="shrink-0 text-[#8B909C]" />}
      </button>
      {open && (
        <div className="space-y-1.5 border-t border-[#242832] px-2.5 py-2">
          {tasks.map((task) => (
            <div key={task.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[10.5px] text-[#F4F5F7]">{task.title}</span>
                <span className="block truncate text-[9.5px] text-[#8B909C]">{Detail({ task })}</span>
              </span>
              {isActive(task.state) && task.cancelable && (
                <ActionButton tone="danger" onClick={() => void window.api.tasks.cancel(task.id)}>
                  Cancel
                </ActionButton>
              )}
              <ActionButton onClick={() => onLog(task)}>Log</ActionButton>
            </div>
          ))}
        </div>
      )}
      <ThinBar percent={percent} indetermined={percents.length === 0} />
    </div>
  )
}

function ToastNotice({
  toast,
  paused,
  onDismiss
}: {
  toast: Toast
  paused: boolean
  onDismiss: () => void
}): React.JSX.Element {
  const life = TOAST_MS[toast.kind]
  const sticky = toast.sticky === true || life === 0
  useAutoDismiss(!sticky, life, paused, onDismiss)
  const danger = toast.kind === 'error'

  return (
    <div
      role="status"
      className={cn(
        // One line, 40 px tall, never wider than 320 px: a notice must not
        // cover the Play or Install button it is talking about.
        'toast-card pointer-events-auto flex h-10 w-[320px] max-w-[86vw] items-center gap-2 rounded-lg border bg-[#12151B]/95 px-2',
        danger ? 'border-[#F87171]/25' : toast.kind === 'success' ? 'border-[#4ADE80]/20' : 'border-[#242832]'
      )}
    >
      {toast.icon ? (
        <RemoteImage
          src={toast.icon}
          seed={toast.seed ?? toast.title ?? toast.message}
          letter
          letterSize={12}
          className="h-5 w-5 shrink-0"
          rounded="rounded-md"
        />
      ) : (
        <span
          className={cn(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
            danger
              ? 'border-[#F87171]/20 bg-[#F87171]/10 text-[#F87171]'
              : toast.kind === 'success'
                ? 'border-[#4ADE80]/20 bg-[#4ADE80]/10 text-[#4ADE80]'
                : 'border-accent/20 bg-accent/10 text-accent'
          )}
        >
          {danger ? <AlertTriangle size={11} /> : toast.kind === 'success' ? <CheckCircle2 size={11} /> : <Info size={11} />}
        </span>
      )}
      <p className="min-w-0 flex-1 truncate text-[10.5px] text-[#F4F5F7]" title={toast.message}>
        {toast.title && <span className="font-semibold text-[#F4F5F7]">{toast.title} · </span>}
        {toast.message}
      </p>
      {toast.action && (
        <ActionButton
          onClick={() => {
            toast.action?.run()
            onDismiss()
          }}
        >
          {toast.action.label}
        </ActionButton>
      )}
      {toast.actions?.map((entry) => (
        <ActionButton
          key={entry.label}
          tone={entry.tone ?? 'default'}
          onClick={() => {
            entry.run()
            onDismiss()
          }}
        >
          {entry.label}
        </ActionButton>
      ))}
      <button
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="shrink-0 rounded p-0.5 text-[#6B707C] transition-colors hover:bg-[#1C1F26] hover:text-[#F4F5F7]"
      >
        <X size={11} />
      </button>
    </div>
  )
}

export function Toasts(): React.JSX.Element | null {
  const toasts = useApp((state) => state.toasts)
  const tasks = useApp((state) => state.tasks)
  const instances = useApp((state) => state.instances)
  const tasksOpen = useApp((state) => state.tasksOpen)
  const downloadsOpen = useApp((state) => state.downloadsOpen)
  const settings = useApp((state) => state.settings)
  const dismissToast = useApp((state) => state.dismissToast)
  const dismissAllToasts = useApp((state) => state.dismissAllToasts)
  const toast = useApp((state) => state.toast)
  const logView = useApp((state) => state.logView)
  const setLogView = useApp((state) => state.setLogView)

  const [paused, setPaused] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [log, setLog] = useState<{ title: string; text: string } | null>(null)

  // A row dismissed once must come back if the same operation runs again.
  useEffect(() => {
    setHidden((current) => {
      if (!current.size) return current
      const keep = new Set<string>()
      for (const id of current) {
        const task = tasks.find((entry) => entry.id === id)
        if (task && (task.state === 'done' || task.state === 'error' || task.state === 'cancelled')) keep.add(id)
      }
      return keep.size === current.size ? current : keep
    })
  }, [tasks])

  const active = useMemo(() => tasks.filter((task) => isActive(task.state)), [tasks])
  const failed = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.state === 'error' ||
          task.state === 'cancelled' ||
          task.state === 'stalled' ||
          task.state === 'interrupted'
      ),
    [tasks]
  )
  const done = useMemo(() => tasks.filter((task) => task.state === 'done'), [tasks])

  const groups = useMemo(() => {
    const map = new Map<string, TaskSnapshot[]>()
    for (const task of active) {
      const key = task.instanceId ?? `kind:${task.kind}`
      const list = map.get(key) ?? []
      list.push(task)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [active])

  const instanceOf = (id?: string): { name: string; icon?: string } | undefined => {
    if (!id) return undefined
    const instance = instances.find((entry) => entry.id === id)
    return instance ? { name: instance.name, icon: instance.icon } : undefined
  }

  const hide = (id: string): void => setHidden((current) => new Set(current).add(id))

  const openLog = async (task: TaskSnapshot): Promise<void> => {
    try {
      setLog({ title: task.title, text: await window.api.tasks.log(task.id) })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the task log')
    }
  }

  const rows: { key: string; node: React.ReactNode }[] = []

  for (const [key, list] of groups) {
    if (list.length === 1) {
      const task = list[0]
      rows.push({
        key: `task:${task.id}`,
        node: (
          <TaskNotice
            key={task.id}
            task={task}
            instance={instanceOf(task.instanceId)}
            paused={paused}
            onHide={() => hide(task.id)}
            onLog={() => void openLog(task)}
          />
        )
      })
      continue
    }
    const instance = instanceOf(list[0].instanceId)
    rows.push({
      key: `group:${key}`,
      node: (
        <TaskGroupRow
          key={key}
          tasks={list}
          label={
            instance?.name ?? `${KIND_LABEL[list[0].kind] ?? 'Working'} · ${list.length}`
          }
          icon={instance?.icon}
          paused={paused}
          onHide={hide}
          onLog={(task) => void openLog(task)}
        />
      )
    })
  }

  for (const task of failed) {
    if (hidden.has(task.id)) continue
    rows.push({
      key: `task:${task.id}`,
      node: (
        <TaskNotice
          key={task.id}
          task={task}
          instance={instanceOf(task.instanceId)}
          paused={paused}
          onHide={() => hide(task.id)}
          onLog={() => void openLog(task)}
        />
      )
    })
  }

  for (const task of done) {
    if (hidden.has(task.id)) continue
    rows.push({
      key: `task:${task.id}`,
      node: (
        <TaskNotice
          key={task.id}
          task={task}
          instance={instanceOf(task.instanceId)}
          paused={paused}
          onHide={() => hide(task.id)}
          onLog={() => void openLog(task)}
        />
      )
    })
  }

  // "Only errors" and "Do not disturb while playing" hide the quiet notices;
  // errors always come through, because they are the ones that need a fix.
  const playing = instances.some(
    (instance) => instance.status === 'running' || instance.status === 'preparing'
  )
  const quiet = (notice: Toast): boolean =>
    notice.kind !== 'error' &&
    ((settings?.toastOnlyErrors ?? false) || ((settings?.toastDoNotDisturb ?? false) && playing))

  for (const notice of [...toasts].reverse()) {
    if (quiet(notice)) continue
    rows.push({
      key: `toast:${notice.id}`,
      node: <ToastNotice key={notice.id} toast={notice} paused={paused} onDismiss={() => dismissToast(notice.id)} />
    })
  }

  const visible = expanded ? rows.slice(0, 12) : rows.slice(0, MAX_VISIBLE)
  const overflow = rows.length - visible.length
  const busy = active.length > 0

  // The Tasks panel and the downloads drawer already cover this corner.
  const stack = tasksOpen || downloadsOpen ? null : (
    <div
      aria-live="polite"
      aria-relevant="additions text"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className={cn(
        'pointer-events-none fixed z-[70] flex w-[320px] max-w-[86vw] flex-col gap-1.5',
        settings?.toastPosition === 'bottom-left'
          ? 'bottom-3 left-3 items-start'
          : settings?.toastPosition === 'top-right'
            ? 'right-3 top-11 items-end'
            : settings?.toastPosition === 'top-left'
              ? 'left-3 top-11 items-start'
              : 'bottom-3 right-3 items-end'
      )}
    >
      {(rows.length > 0 || busy) && (
        <div className="pointer-events-auto flex items-center gap-1.5 px-1">
          <div className="flex-1" />
          {overflow > 0 && (
            <button
              onClick={() => setExpanded(true)}
              className="rounded-full bg-[#1C1F26] px-2 py-0.5 text-[9.5px] font-medium text-[#A7ACB8] transition-colors hover:bg-[#1C1F26] hover:text-[#F4F5F7]"
            >
              +{overflow} more
            </button>
          )}
          {expanded && (
            <button
              onClick={() => setExpanded(false)}
              className="rounded-full bg-[#1C1F26] px-2 py-0.5 text-[9.5px] font-medium text-[#A7ACB8] transition-colors hover:bg-[#1C1F26] hover:text-[#F4F5F7]"
            >
              Show less
            </button>
          )}
          {toasts.length > 1 && (
            <button
              onClick={dismissAllToasts}
              className="px-1 text-[9.5px] text-[#6B707C] transition-colors hover:text-[#F4F5F7]"
            >
              Clear
            </button>
          )}
        </div>
      )}
      {visible.map((row) => row.node)}
    </div>
  )

  return (
    <>
      {stack}
      <Modal open={Boolean(log)} onClose={() => setLog(null)} title={log?.title ?? 'Task log'} size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-[#242832] bg-[#0D0F13] p-3 text-[10.5px] leading-relaxed text-[#A7ACB8]">
          {log?.text ?? ''}
        </pre>
      </Modal>
      <Modal open={Boolean(logView)} onClose={() => setLogView(null)} title={logView?.title ?? 'Launch log'} size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-[#242832] bg-[#0D0F13] p-3 text-[10.5px] leading-relaxed text-[#A7ACB8]">
          {logView?.text ?? ''}
        </pre>
      </Modal>
    </>
  )
}
