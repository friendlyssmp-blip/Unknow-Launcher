import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Boxes,
  History,
  PackageOpen,
  RefreshCw,
  Search,
  ShieldCheck,
  Undo2,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Field, Modal, ProgressBar, Select, Spinner, TextInput, Toggle } from './ui'
import { HealthBar } from './HealthBar'
import { cn, loaderLabel } from '../lib/utils'
import type {
  Instance,
  ModChange,
  ModPlan,
  ModScanSummary,
  ModToolHistoryEntry,
  ModToolProgress,
  ModToolReport,
  ModToolStatus,
  VersionSummary
} from '@shared/types'

/**
 * One dialog for both context-menu actions. Clean mods opens straight into the
 * review; Update modpack asks for a mode first. Nothing is applied here without
 * the review step, and every run can be undone from its report or the history.
 */

type DialogAction = 'clean' | 'update'
type ToolMode = 'clean' | 'update-pack' | 'migrate'
type Phase = 'choose' | 'setup' | 'working' | 'review' | 'report'

const ROW_HEIGHT = 66
const VISIBLE_ROWS = 12

const KIND_COLORS: Record<ModChange['kind'], 'neutral' | 'accent' | 'green' | 'blue' | 'purple' | 'red' | 'yellow'> = {
  add: 'green',
  remove: 'red',
  replace: 'blue',
  keep: 'neutral'
}

const KIND_LABELS: Record<ModChange['kind'], string> = {
  add: 'ADD',
  remove: 'REMOVE',
  replace: 'UPDATE',
  keep: 'KEEP'
}

function actionLabel(action: ToolMode | 'update'): string {
  if (action === 'clean') return 'Clean mods'
  if (action === 'migrate') return 'Migrate to another version'
  if (action === 'update') return 'Update mods'
  return 'Update modpack'
}

export function ModToolsDialog({
  open,
  onClose,
  instance,
  action
}: {
  open: boolean
  onClose: () => void
  instance: Instance
  action: DialogAction
}): React.JSX.Element {
  const { toast, refreshInstances } = useApp()
  const [status, setStatus] = useState<ModToolStatus | null>(null)
  const [mode, setMode] = useState<ToolMode | null>(action === 'clean' ? 'clean' : null)
  const [phase, setPhase] = useState<Phase>(action === 'clean' ? 'working' : 'choose')
  const [plan, setPlan] = useState<ModPlan | null>(null)
  const [report, setReport] = useState<ModToolReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<ModToolProgress | null>(null)
  const [history, setHistory] = useState<ModToolHistoryEntry[]>([])
  const [versions, setVersions] = useState<VersionSummary[]>([])
  const [scrollTop, setScrollTop] = useState(0)
  const [busy, setBusy] = useState(false)

  // Migration form
  const [targetMc, setTargetMc] = useState(instance.mcVersion)
  const [inPlace, setInPlace] = useState(false)
  const [copyWorlds, setCopyWorlds] = useState(true)
  const [copyConfig, setCopyConfig] = useState(true)
  const [copyResourcepacks, setCopyResourcepacks] = useState(true)
  const [copyShaders, setCopyShaders] = useState(true)

  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const off = window.api.modtools.onProgress((info) => {
      if (info.instanceId !== instance.id) return
      setProgress(info.done ? null : info)
    })
    return off
  }, [instance.id])

  const loadHistory = useCallback(async (): Promise<void> => {
    try {
      setHistory(await window.api.modtools.history(instance.id))
    } catch {
      setHistory([])
    }
  }, [instance.id])

  useEffect(() => {
    if (!open) return
    setError(null)
    setReport(null)
    setPlan(null)
    setQuery('')
    setSelected(new Set())
    setProgress(null)
    setMode(action === 'clean' ? 'clean' : null)
    setPhase(action === 'clean' ? 'working' : 'choose')
    setTargetMc(instance.mcVersion)
    setInPlace(false)
    void loadHistory()
    window.api.modtools
      .status(instance.id)
      .then(setStatus)
      .catch(() => setStatus(null))
    window.api.versions
      .list('release')
      .then((list) =>
        setVersions(
          [...list].sort((a, b) => new Date(b.releaseTime).getTime() - new Date(a.releaseTime).getTime()).slice(0, 60)
        )
      )
      .catch(() => setVersions([]))
  }, [action, instance.id, instance.mcVersion, loadHistory, open])

  /** Dry-run: the review list is built by the main process, never here. */
  const runPlan = useCallback(
    async (
      nextMode: ToolMode,
      options?: {
        packVersionId?: string
        mcVersion?: string
        mode?: 'copy' | 'in-place'
      }
    ): Promise<void> => {
      setMode(nextMode)
      setPhase('working')
      setError(null)
      setPlan(null)
      try {
        const result = await window.api.modtools.plan(instance.id, nextMode, {
          packVersionId: options?.packVersionId,
          mcVersion: options?.mcVersion,
          mode: options?.mode,
          loaderVersion: undefined,
          copyWorlds,
          copyConfig,
          copyResourcepacks,
          copyShaders
        })
        setPlan(result)
        setSelected(new Set(result.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id)))
        setPhase('review')
        if (!result.changes.length) toast('info', result.warnings[0] ?? 'Nothing to change.')
      } catch (failure) {
        const message = failure instanceof Error ? failure.message : 'The check failed'
        // The user pressed Cancel: a choice, not a failure to show in red.
        if (message === 'Cancelled') {
          setPhase(nextMode === 'migrate' ? 'setup' : 'choose')
          return
        }
        setError(message)
        setPhase(nextMode === 'migrate' ? 'setup' : 'choose')
      }
    },
    [copyConfig, copyResourcepacks, copyShaders, copyWorlds, instance.id, toast]
  )

  // Clean mods starts its dry-run as soon as the dialog opens, once.
  const started = useRef(false)
  useEffect(() => {
    if (!open) {
      started.current = false
      return
    }
    if (started.current) return
    started.current = true
    if (action === 'clean') void runPlan('clean')
  }, [action, open, runPlan])

  const applyPlan = async (): Promise<void> => {
    if (!plan) return
    setPhase('working')
    setError(null)
    try {
      const result = await window.api.modtools.apply(instance.id, plan.id, [...selected])
      setReport(result)
      setPhase('report')
      await refreshInstances()
      await loadHistory()
      const total = result.removed.length + result.updated.length + result.added.length
      toast(result.failed.length ? 'error' : 'success', total ? `${total} change(s) applied` : 'Nothing to change')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The changes could not be applied')
      setPhase('review')
    }
  }

  const undoReport = async (reportId: string): Promise<void> => {
    setBusy(true)
    try {
      await window.api.modtools.undo(instance.id, reportId)
      toast('success', 'The previous mod set was restored')
      await refreshInstances()
      await loadHistory()
      setReport(null)
      setPhase('choose')
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Undo failed')
    } finally {
      setBusy(false)
    }
  }

  const cancelTask = async (): Promise<void> => {
    const taskId = progress?.taskId ?? plan?.taskId
    if (!taskId) return
    await window.api.modtools.cancel(taskId).catch(() => undefined)
  }

  const visibleChanges = useMemo(() => {
    if (!plan) return []
    const term = query.trim().toLowerCase()
    return plan.changes.filter((change) =>
      term ? `${change.name} ${change.fileName ?? ''} ${change.reason} ${change.toVersion ?? ''}`.toLowerCase().includes(term) : true
    )
  }, [plan, query])

  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 3)
  const slice = visibleChanges.slice(start, start + VISIBLE_ROWS + 6)

  const toggle = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const summary: ModScanSummary | null = plan?.scan.summary ?? null
  const blocked = status ? status.vanilla || status.running : false
  const footer = renderFooter()

  function renderFooter(): React.ReactNode {
    if (phase === 'review' && plan) {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10.5px] text-neutral-500">
            {selected.size} of {plan.changes.filter((change) => !change.blocked).length} selected
          </span>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!selected.size}
            onClick={() => void applyPlan()}
          >
            <ShieldCheck size={12} /> Apply
          </Button>
        </div>
      )
    }
    if (phase === 'report' && report) {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10.5px] text-neutral-500">
            {report.snapshotPath ? 'Snapshot saved before the changes.' : 'No snapshot was taken.'}
          </span>
          <div className="flex-1" />
          {report.canUndo && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void undoReport(report.id)}>
              <Undo2 size={12} /> Undo
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      )
    }
    return (
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-neutral-600">Everything changes only after you confirm the review.</span>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={mode ? actionLabel(mode) : 'Update modpack'}
      subtitle={`${instance.name} · Minecraft ${instance.mcVersion} · ${loaderLabel(instance.loader)}`}
      footer={footer}
    >
      {blocked && status && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-100">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>{status.vanilla ? 'Vanilla does not use mods. Use Fabric, Forge, NeoForge or Quilt.' : 'Stop the game before changing mods.'}</span>
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-lg border border-red-500/25 bg-red-500/[0.05] px-3 py-2 text-[11px] leading-relaxed text-red-200">
          {error}
        </div>
      )}

      {phase === 'choose' && (
        <div className="space-y-2.5">
          <ModeCard
            icon={<PackageOpen size={16} />}
            title="Update to a new pack version"
            description={
              status?.origin
                ? `This instance came from ${status.origin.provider === 'curseforge' ? 'CurseForge' : 'Modrinth'}${status.origin.packVersion ? ` (${status.origin.packVersion})` : ''}. See the changelog and apply only the pack changes.`
                : 'Only available for instances imported from a CurseForge or Modrinth modpack.'
            }
            disabled={!status?.origin}
            onClick={() => void runPlan('update-pack')}
          />
          <ModeCard
            icon={<RefreshCw size={16} />}
            title="Migrate to another Minecraft version"
            description="Checks every mod for a build on the target version and creates a copy by default."
            onClick={() => {
              setMode('migrate')
              setPhase('setup')
            }}
          />
          {history.length > 0 && (
            <div className="mt-4 rounded-xl border border-white/5 bg-ink-800/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                <History size={11} /> Recent runs
              </p>
              <div className="space-y-1">
                {history.slice(0, 5).map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-[11px]">
                    <span className="text-neutral-300">{actionLabel(entry.action)}</span>
                    <span className="text-neutral-600">{entry.summary}</span>
                    <div className="flex-1" />
                    {entry.canUndo && (
                      <Button variant="ghost" size="xs" disabled={busy} onClick={() => void undoReport(entry.id)}>
                        <Undo2 size={11} /> Undo
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {phase === 'setup' && (
        <div className="space-y-3">
          <Field label="Target Minecraft version" hint="Only versions with a build for this loader are offered.">
            <Select value={targetMc} onChange={(event) => setTargetMc(event.target.value)}>
              {versions.length === 0 && <option value={instance.mcVersion}>{instance.mcVersion}</option>}
              {versions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.id}
                  {entry.type !== 'release' ? ` (${entry.type})` : ''}
                  {entry.id === instance.mcVersion ? ' — current' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <div className="space-y-2 rounded-xl border border-white/5 bg-ink-800/60 p-3">
            <ToggleRow
              label="Create a copy (recommended)"
              hint="The original instance is never modified."
              checked={!inPlace}
              onChange={(value) => setInPlace(!value)}
            />
            <ToggleRow label="Copy worlds" hint="A world backup is taken before copying." checked={copyWorlds} onChange={setCopyWorlds} />
            <ToggleRow label="Copy configs" checked={copyConfig} onChange={setCopyConfig} />
            <ToggleRow label="Copy resource packs" checked={copyResourcepacks} onChange={setCopyResourcepacks} />
            <ToggleRow label="Copy shaders" checked={copyShaders} onChange={setCopyShaders} />
          </div>
          <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-amber-200/70">
            <AlertTriangle size={11} className="mt-0.5 shrink-0" />
            Moving worlds between Minecraft versions can be irreversible.
          </p>
          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              disabled={blocked}
              onClick={() =>
                void runPlan('migrate', {
                  mcVersion: targetMc,
                  mode: inPlace ? 'in-place' : 'copy'
                })
              }
            >
              Check compatibility
            </Button>
          </div>
        </div>
      )}

      {phase === 'working' && (
        <div className="flex flex-col items-center justify-center gap-3 py-10">
          <Spinner size={20} className="text-accent" />
          <p className="text-[12px] text-neutral-300">{progress?.detail ?? (mode ? actionLabel(mode) : 'Working...')}</p>
          {progress && progress.total > 1 && (
            <ProgressBar className="w-64" value={progress.current} max={progress.total} />
          )}
          {progress?.canCancel && (
            <Button variant="ghost" size="xs" onClick={() => void cancelTask()}>
              <X size={11} /> Cancel
            </Button>
          )}
        </div>
      )}

      {phase === 'review' && plan && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color="neutral">{summary?.total ?? 0} mods</Badge>
            <Badge color="red">{summary?.duplicates ?? 0} duplicates</Badge>
            <Badge color="yellow">{summary?.outdated ?? 0} outdated</Badge>
            <Badge color="purple">{summary?.incompatible ?? 0} incompatible</Badge>
            <Badge color="neutral">{summary?.local ?? 0} local</Badge>
            <div className="flex-1" />
            <HealthBar summary={summary} compact showLegend={false} className="w-56" />
          </div>

          {plan.action === 'update-pack' && plan.packs && plan.packs.length > 1 && (
            <Field label="Pack version" hint={plan.changelog ? undefined : 'Pick a version to compare.'}>
              <Select
                value={plan.target?.packVersionId ?? plan.packs[0].id}
                onChange={(event) => void runPlan('update-pack', { packVersionId: event.target.value })}
              >
                {plan.packs.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.version} · {new Date(entry.date).toLocaleDateString()}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {plan.action === 'migrate' && plan.target && (
            <p className="rounded-lg border border-white/5 bg-ink-800/60 px-3 py-2 text-[11px] text-neutral-400">
              Target: Minecraft {plan.target.mcVersion} · {plan.target.mode === 'copy' ? 'new copy' : 'in place'}
            </p>
          )}

          {plan.unresolved.length > 0 && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-500/[0.04] px-3 py-2">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-200/80">Needs your attention</p>
              <ul className="mt-1 space-y-0.5 text-[10.5px] leading-relaxed text-amber-100/70">
                {plan.unresolved.slice(0, 6).map((entry) => (
                  <li key={entry}>· {entry}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Search size={13} className="text-neutral-500" />
            <TextInput
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setScrollTop(0)
              }}
              placeholder="Search this list..."
              className="h-8 flex-1 text-[11.5px]"
            />
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                setSelected(
                  new Set(plan.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
                )
              }
            >
              All
            </Button>
            <Button variant="ghost" size="xs" onClick={() => setSelected(new Set())}>
              None
            </Button>
          </div>

          <div
            ref={scroller}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
            className="relative max-h-[46vh] overflow-y-auto rounded-lg border border-white/5"
            style={{ height: Math.min(VISIBLE_ROWS, Math.max(1, visibleChanges.length)) * ROW_HEIGHT }}
          >
            {visibleChanges.length === 0 ? (
              <p className="py-10 text-center text-[11px] text-neutral-500">
                {plan.changes.length ? 'No results for this search.' : 'Nothing to change — this mod set is clean.'}
              </p>
            ) : (
              <div className="relative" style={{ height: visibleChanges.length * ROW_HEIGHT }}>
                {slice.map((change, index) => (
                  <div
                    key={change.id}
                    style={{ top: (start + index) * ROW_HEIGHT, height: ROW_HEIGHT }}
                    className={cn(
                      'absolute inset-x-0 flex items-center gap-2.5 border-b border-white/[0.04] px-2.5',
                      change.blocked ? 'opacity-55' : 'hover:bg-white/[0.02]'
                    )}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Include ${change.name}`}
                      checked={selected.has(change.id)}
                      disabled={Boolean(change.blocked)}
                      onChange={() => toggle(change.id)}
                      className="h-3.5 w-3.5 shrink-0 accent-[rgb(var(--accent))]"
                    />
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-ink-800">
                      {change.iconUrl ? (
                        <img src={change.iconUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Boxes size={13} className="text-neutral-600" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-[11.5px] font-medium text-neutral-200">
                        {change.name}
                        <Badge color={KIND_COLORS[change.kind]}>{KIND_LABELS[change.kind]}</Badge>
                        {change.category === 'duplicate' && <Badge color="red">×N</Badge>}
                        {change.category === 'override' && <Badge color="blue">PACK FILE</Badge>}
                      </p>
                      <p className="truncate text-[10px] text-neutral-500">{change.reason}</p>
                    </div>
                    <div className="hidden w-32 shrink-0 text-right text-[10px] text-neutral-500 sm:block">
                      <p className="truncate">{change.fromVersion ?? '—'}</p>
                      {change.toVersion && <p className="truncate text-accent">{change.toVersion}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-[10px] text-neutral-600">
            {plan.summary.remove} removed · {plan.summary.replace} updated · {plan.summary.add} added · pins and local
            files are never touched.
          </p>
        </div>
      )}

      {phase === 'report' && report && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Badge color="red">{report.removed.length} removed</Badge>
            <Badge color="blue">{report.updated.length} updated</Badge>
            <Badge color="green">{report.added.length} added</Badge>
            <Badge color="neutral">{report.skipped.length} skipped</Badge>
            {report.failed.length > 0 && <Badge color="red">{report.failed.length} failed</Badge>}
          </div>
          {report.targetInstanceId && (
            <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] px-3 py-2 text-[11px] text-emerald-200">
              A new instance was created; the original was left untouched.
            </p>
          )}
          <div className="space-y-2">
            <ReportList title="Removed" items={report.removed} />
            <ReportList title="Updated" items={report.updated} />
            <ReportList title="Added" items={report.added} />
            <ReportList title="Failed" items={report.failed} tone="error" />
            <ReportList title="Not applied" items={report.skipped} />
          </div>
          {report.unresolved.length > 0 && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-500/[0.04] px-3 py-2 text-[10.5px] leading-relaxed text-amber-100/70">
              {report.unresolved.slice(0, 5).map((entry) => (
                <p key={entry}>· {entry}</p>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function ModeCard({
  icon,
  title,
  description,
  onClick,
  disabled
}: {
  icon: React.ReactNode
  title: string
  description: string
  onClick: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-start gap-3 rounded-xl border border-white/5 bg-ink-800/70 px-3 py-3 text-left transition-colors',
        disabled ? 'cursor-not-allowed opacity-50' : 'hover:border-accent/30 hover:bg-ink-800'
      )}
    >
      <span className="mt-0.5 text-accent">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold text-neutral-100">{title}</span>
        <span className="mt-0.5 block text-[10.5px] leading-relaxed text-neutral-500">{description}</span>
      </span>
    </button>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (value: boolean) => void
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11.5px] text-neutral-200">{label}</p>
        {hint && <p className="text-[10px] text-neutral-600">{hint}</p>}
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </div>
  )
}

function ReportList({
  title,
  items,
  tone
}: {
  title: string
  items: { fileName: string; name?: string; detail?: string }[]
  tone?: 'error'
}): React.JSX.Element | null {
  if (!items.length) return null
  return (
    <div className="rounded-lg border border-white/5 bg-ink-800/50 px-3 py-2">
      <p className={cn('text-[10px] font-semibold uppercase tracking-wider', tone === 'error' ? 'text-red-300' : 'text-neutral-500')}>
        {title} ({items.length})
      </p>
      <ul className="mt-1 space-y-0.5">
        {items.slice(0, 30).map((item) => (
          <li key={`${title}-${item.fileName}-${item.detail ?? ''}`} className="truncate text-[10.5px] text-neutral-400">
            {item.name ?? item.fileName}
            {item.detail ? <span className="text-neutral-600"> — {item.detail}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Why the two mod actions are disabled for an instance, if they are. */
export function modToolsHint(loader: Instance['loader'], running: boolean): string | undefined {
  if (loader === 'vanilla') return 'Vanilla does not use mods'
  if (running) return 'Stop the game first'
  return undefined
}
