import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Boxes,
  Eraser,
  FileWarning,
  History,
  PackageOpen,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Undo2,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Field, Modal, ProgressBar, Select, Spinner, Toggle } from './ui'
import { HealthBar } from './HealthBar'
import { cn, formatDate, loaderLabel } from '../lib/utils'
import type {
  Instance,
  ModChange,
  ModDiagnosis,
  ModPlan,
  ModScanSummary,
  ModToolHistoryEntry,
  ModToolProgress,
  ModToolReport,
  ModToolStatus,
  ModUpdateReport,
  ModUpdateRow,
  VersionSummary
} from '@shared/types'

/**
 * One place for every mod operation. The same scan feeds the list, the
 * counters, the health bar and each tab, so a tab can never disagree with
 * another or with the folder.
 */

export type ModManagerTab = 'overview' | 'updates' | 'clean' | 'compatibility' | 'modpack'

const TABS: { id: ModManagerTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <ShieldCheck size={12} /> },
  { id: 'updates', label: 'Updates', icon: <RefreshCw size={12} /> },
  { id: 'clean', label: 'Clean', icon: <Eraser size={12} /> },
  { id: 'compatibility', label: 'Compatibility', icon: <Sparkles size={12} /> },
  { id: 'modpack', label: 'Modpack', icon: <PackageOpen size={12} /> }
]

const ROW_HEIGHT = 62

const CATEGORY_LABELS: Record<ModChange['category'], string> = {
  duplicate: 'DUPLICATE',
  outdated: 'UPDATE',
  incompatible: 'INCOMPATIBLE',
  broken: 'BROKEN',
  dependency: 'DEPENDENCY',
  conflict: 'CONFLICT',
  pack: 'PACK',
  override: 'PACK FILE'
}

const KIND_COLORS: Record<ModChange['kind'], 'neutral' | 'accent' | 'green' | 'blue' | 'purple' | 'red' | 'yellow'> =
  {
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

function actionLabel(tab: ModManagerTab): string {
  if (tab === 'clean') return 'Clean mods'
  if (tab === 'compatibility') return 'Solve incompatible mods'
  if (tab === 'updates') return 'Update mods'
  if (tab === 'modpack') return 'Update modpack'
  return 'Mod Manager'
}

export function ModManager({
  open,
  onClose,
  instance,
  initialTab = 'overview',
  onChanged
}: {
  open: boolean
  onClose: () => void
  instance: Instance
  initialTab?: ModManagerTab
  onChanged?: () => void
}): React.JSX.Element {
  const { toast, refreshInstances } = useApp()
  const [tab, setTab] = useState<ModManagerTab>(initialTab)
  const [status, setStatus] = useState<ModToolStatus | null>(null)
  const [updates, setUpdates] = useState<ModUpdateReport | null>(null)
  const [diagnosis, setDiagnosis] = useState<ModDiagnosis | null>(null)
  const [history, setHistory] = useState<ModToolHistoryEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(false)
  const [progress, setProgress] = useState<ModToolProgress | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The review for the tab the user is looking at; every tab reads the same
  // analysis and only the action differs.
  const [plan, setPlan] = useState<ModPlan | null>(null)
  const [planTab, setPlanTab] = useState<ModManagerTab | 'migrate' | null>(null)
  const [planBusy, setPlanBusy] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [report, setReport] = useState<ModToolReport | null>(null)
  const [applying, setApplying] = useState(false)
  const [updatingRow, setUpdatingRow] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  // Modpack tab
  const [versions, setVersions] = useState<VersionSummary[]>([])
  const [targetMc, setTargetMc] = useState(instance.mcVersion)
  const [inPlace, setInPlace] = useState(false)
  const [copyWorlds, setCopyWorlds] = useState(true)
  const [copyConfig, setCopyConfig] = useState(true)
  const [copyResourcepacks, setCopyResourcepacks] = useState(true)
  const [copyShaders, setCopyShaders] = useState(true)

  const mounted = useRef(true)
  const planSeq = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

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

  /** One check for the whole dialog: rows, health and the counters. */
  const loadAnalysis = useCallback(
    async (force = false): Promise<void> => {
      setChecking(true)
      setError(null)
      try {
        const [rows, detail] = await Promise.all([
          window.api.modtools.updates(instance.id, force),
          window.api.modtools.diagnose(instance.id).catch(() => null)
        ])
        if (!mounted.current) return
        if (rows.error) {
          setError(rows.error)
          toast('error', rows.error)
        }
        setUpdates(rows)
        if (detail) setDiagnosis(detail)
      } catch (failure) {
        if (!mounted.current) return
        const message = failure instanceof Error ? failure.message : 'Could not check the mods'
        setError(message)
        toast('error', message)
      } finally {
        if (mounted.current) setChecking(false)
      }
    },
    [instance.id, toast]
  )

  /** Builds the review of one tab; it is always a dry-run. */
  const buildPlan = useCallback(
    async (next: ModManagerTab): Promise<void> => {
      if (next === 'overview') return
      const requestId = ++planSeq.current
      setPlanBusy(true)
      setPlan(null)
      setPlanTab(next)
      setReport(null)
      setError(null)
      try {
        let result: ModPlan
        if (next === 'compatibility') result = await window.api.modtools.planIncompatible(instance.id)
        else if (next === 'updates') result = await window.api.modtools.plan(instance.id, 'update', {})
        else if (next === 'clean') result = await window.api.modtools.plan(instance.id, 'clean', {})
        else result = await window.api.modtools.plan(instance.id, 'update-pack', {})
        if (!mounted.current || requestId !== planSeq.current) return
        setPlan(result)
        setSelected(
          new Set(result.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
        )
      } catch (failure) {
        if (!mounted.current || requestId !== planSeq.current) return
        const message = failure instanceof Error ? failure.message : 'The check failed'
        if (message !== 'Cancelled') {
          setError(message)
          toast('error', message)
        }
      } finally {
        if (mounted.current && requestId === planSeq.current) setPlanBusy(false)
      }
    },
    [instance.id, toast]
  )

  /** Compares another pack version: the review replaces the previous one. */
  const choosePack = async (versionId: string): Promise<void> => {
    setPlanBusy(true)
    setPlan(null)
    setError(null)
    try {
      const result = await window.api.modtools.plan(instance.id, 'update-pack', { packVersionId: versionId })
      if (!mounted.current) return
      setPlan(result)
      setPlanTab('modpack')
      setSelected(
        new Set(result.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
      )
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The pack comparison failed'
      setError(message)
      toast('error', message)
    } finally {
      if (mounted.current) setPlanBusy(false)
    }
  }

  const openTab = useCallback(
    (next: ModManagerTab): void => {
      setTab(next)
      setQuery('')
      setPlan(null)
      setPlanTab(null)
      void buildPlan(next)
    },
    [buildPlan]
  )

  useEffect(() => {
    if (!open) return
    setTab(initialTab)
    setPlan(null)
    setPlanTab(null)
    setReport(null)
    setError(null)
    setQuery('')
    setUpdates(null)
    setDiagnosis(null)
    setProgress(null)
    setTargetMc(instance.mcVersion)
    setInPlace(false)
    void loadHistory()
    window.api.modtools
      .status(instance.id)
      .then((next) => {
        if (mounted.current) setStatus(next)
      })
      .catch(() => setStatus(null))
    void loadAnalysis(false)
    if (initialTab !== 'overview') void buildPlan(initialTab)
    window.api.versions
      .list('release')
      .then((list) =>
        setVersions(
          [...list]
            .sort((a, b) => new Date(b.releaseTime).getTime() - new Date(a.releaseTime).getTime())
            .slice(0, 60)
        )
      )
      .catch(() => setVersions([]))
  }, [buildPlan, initialTab, instance.id, instance.mcVersion, loadAnalysis, loadHistory, open])

  const apply = async (): Promise<void> => {
    if (!plan) return
    setApplying(true)
    setError(null)
    try {
      const result = await window.api.modtools.apply(instance.id, plan.id, [...selected])
      setReport(result)
      setPlan(null)
      setPlanTab(null)
      await loadAnalysis(true)
      await loadHistory()
      await refreshInstances()
      onChanged?.()
      const total = result.removed.length + result.updated.length + result.added.length
      toast(
        result.failed.length ? 'error' : 'success',
        total ? `${total} change(s) applied` : 'Nothing to change',
        result.canUndo
          ? { label: 'Undo', run: () => void undo(result.id) }
          : undefined,
        'Mods updated'
      )
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The changes could not be applied'
      setError(message)
      toast('error', message)
    } finally {
      setApplying(false)
    }
  }

  const undo = async (reportId: string): Promise<void> => {
    try {
      await window.api.modtools.undo(instance.id, reportId)
      toast('success', 'The previous mod set was restored')
      setReport(null)
      await loadAnalysis(true)
      await loadHistory()
      await refreshInstances()
      onChanged?.()
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Undo failed')
    }
  }

  const updateRow = async (row: ModUpdateRow): Promise<void> => {
    setUpdatingRow(row.relPath)
    try {
      const result = await window.api.modtools.updateOne(instance.id, row.relPath)
      setReport(result)
      await loadAnalysis(true)
      await loadHistory()
      await refreshInstances()
      onChanged?.()
      toast(
        result.failed.length ? 'error' : 'success',
        result.failed.length ? `${row.name} could not be updated` : `${row.name} updated`,
        result.canUndo ? { label: 'Undo', run: () => void undo(result.id) } : undefined
      )
    } catch (failure) {
      toast('error', failure instanceof Error ? failure.message : 'Could not update this mod')
    } finally {
      setUpdatingRow(null)
    }
  }

  /**
   * The guided flow: it only applies what the review already marked as safe
   * (never an approximate match, never a local file) and keeps every step
   * undoable from the history.
   */
  const fixEverythingSafe = async (): Promise<void> => {
    setApplying(true)
    setError(null)
    try {
      let applied = 0
      const updatePlan = await window.api.modtools.plan(instance.id, 'update', {})
      const safe = updatePlan.changes.filter((change) => change.checked && !change.blocked)
      if (safe.length) {
        const result = await window.api.modtools.apply(
          instance.id,
          updatePlan.id,
          safe.map((change) => change.id)
        )
        applied += result.updated.length + result.removed.length + result.added.length
      }
      const cleanPlan = await window.api.modtools.plan(instance.id, 'clean', {})
      const duplicates = cleanPlan.changes.filter(
        (change) => change.checked && !change.blocked && change.category === 'duplicate'
      )
      if (duplicates.length) {
        const result = await window.api.modtools.apply(
          instance.id,
          cleanPlan.id,
          duplicates.map((change) => change.id)
        )
        applied += result.removed.length
      }
      await loadAnalysis(true)
      await loadHistory()
      await refreshInstances()
      onChanged?.()
      toast(
        'success',
        applied
          ? `${applied} safe change(s) applied. Review the rest in each tab.`
          : 'Nothing safe to fix. Review the tabs for the rest.'
      )
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not apply the safe fixes'
      setError(message)
      toast('error', message)
    } finally {
      setApplying(false)
    }
  }

  const startMigration = async (): Promise<void> => {
    setPlanBusy(true)
    setPlan(null)
    setPlanTab('migrate')
    setError(null)
    try {
      const result = await window.api.modtools.plan(instance.id, 'migrate', {
        mcVersion: targetMc,
        mode: inPlace ? 'in-place' : 'copy',
        copyWorlds,
        copyConfig,
        copyResourcepacks,
        copyShaders
      })
      setPlan(result)
      setSelected(
        new Set(result.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
      )
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The migration check failed'
      if (message !== 'Cancelled') {
        setError(message)
        toast('error', message)
      }
    } finally {
      setPlanBusy(false)
    }
  }

  const cancelTask = async (): Promise<void> => {
    const taskId = progress?.taskId ?? plan?.taskId
    if (!taskId) return
    await window.api.modtools.cancel(taskId).catch(() => undefined)
  }

  const rows = updates?.rows ?? []
  const updateRows = rows.filter((row) => row.status === 'update')
  const incompatibleRows = rows.filter((row) => row.compatibility === 'incompatible')
  const attention = updateRows.length + incompatibleRows.length
  const summary: ModScanSummary | null = diagnosis?.summary ?? plan?.scan.summary ?? null

  const visibleChanges = useMemo(() => {
    if (!plan) return []
    const term = query.trim().toLowerCase()
    return plan.changes.filter((change) =>
      term
        ? `${change.name} ${change.fileName ?? ''} ${change.reason} ${change.toVersion ?? ''}`
            .toLowerCase()
            .includes(term)
        : true
    )
  }, [plan, query])

  const findings = useMemo(() => {
    if (!diagnosis) return []
    const term = query.trim().toLowerCase()
    return diagnosis.summary.issues.filter((issue) =>
      term ? `${issue.name} ${issue.fileName} ${issue.reason}`.toLowerCase().includes(term) : true
    )
  }, [diagnosis, query])

  const blocked = status ? status.vanilla || status.running : false
  const footer = (
    <div className="flex flex-wrap items-center gap-2">
      {planBusy || applying ? (
        <span className="flex items-center gap-1.5 text-[10.5px] text-neutral-500">
          <Spinner size={11} className="text-accent" />
          {applying ? 'Applying only the selected changes...' : 'Building the review...'}
        </span>
      ) : (
        <span className="text-[10.5px] text-neutral-500">
          {plan
            ? `${selected.size} of ${plan.changes.filter((change) => !change.blocked).length} selected`
            : 'Everything changes only after you confirm the review.'}
        </span>
      )}
      <div className="flex-1" />
      {planBusy && progress?.canCancel && (
        <Button variant="ghost" size="sm" onClick={() => void cancelTask()}>
          <X size={12} /> Cancel
        </Button>
      )}
      {report?.canUndo && (
        <Button variant="secondary" size="sm" onClick={() => void undo(report.id)}>
          <Undo2 size={12} /> Undo last run
        </Button>
      )}
      {plan && tab !== 'overview' && (
        <Button variant="primary" size="sm" disabled={applying || !selected.size || blocked} onClick={() => void apply()}>
          {applying ? <RefreshCw size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Apply
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onClose}>
        Close
      </Button>
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Mod Manager"
      subtitle={`${instance.name} · Minecraft ${instance.mcVersion} · ${loaderLabel(instance.loader)}`}
      footer={footer}
    >
      {blocked && status && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-100">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>
            {status.vanilla
              ? 'Vanilla does not use mods. Use Fabric, Forge, NeoForge or Quilt.'
              : 'Stop the game before changing mods. Reading the folder still works.'}
          </span>
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-lg border border-red-500/25 bg-red-500/[0.05] px-3 py-2 text-[11px] leading-relaxed text-red-200">
          {error}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-1 rounded-xl border border-white/5 bg-ink-800/60 p-1">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            onClick={() => openTab(entry.id)}
            className={cn(
              'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
              tab === entry.id ? 'bg-white/[0.08] text-white' : 'text-neutral-500 hover:text-neutral-200'
            )}
          >
            {entry.icon}
            {entry.label}
            {entry.id === 'updates' && updateRows.length > 0 && (
              <span className="rounded bg-amber-400/15 px-1 text-[9.5px] text-amber-300">{updateRows.length}</span>
            )}
            {entry.id === 'compatibility' && incompatibleRows.length > 0 && (
              <span className="rounded bg-red-400/15 px-1 text-[9.5px] text-red-300">{incompatibleRows.length}</span>
            )}
          </button>
        ))}
        <div className="flex-1" />
        <button
          onClick={() => void loadAnalysis(true)}
          disabled={checking}
          title="Scan the folder again and check the providers"
          className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10.5px] text-neutral-500 hover:text-neutral-200 disabled:opacity-40"
        >
          <RefreshCw size={11} className={checking ? 'animate-spin' : ''} />
          {checking ? 'Checking...' : 'Scan'}
        </button>
      </div>

      {progress && !progress.done && (
        <div className="mb-3 space-y-1">
          <p className="text-[10.5px] text-neutral-400">{progress.detail ?? 'Working...'}</p>
          {progress.total > 1 && <ProgressBar value={progress.current} max={progress.total} />}
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color="neutral">{summary?.total ?? rows.length} mods</Badge>
            <Badge color="yellow">{summary?.outdated ?? updateRows.length} updates</Badge>
            <Badge color="red">{summary?.duplicates ?? 0} duplicates</Badge>
            <Badge color="purple">{summary?.incompatible ?? incompatibleRows.length} incompatible</Badge>
            {summary && summary.categories.disabled > 0 && (
              <Badge color="neutral">{summary.categories.disabled} disabled copies</Badge>
            )}
            <Badge color="neutral">{summary?.local ?? 0} local</Badge>
            <div className="flex-1" />
            <HealthBar summary={summary} compact showLegend={false} className="w-56" />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => openTab('updates')}>
              <RefreshCw size={12} /> Review updates
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openTab('clean')}>
              <Eraser size={12} /> Review duplicates
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!incompatibleRows.length || blocked}
              onClick={() => openTab('compatibility')}
            >
              <Sparkles size={12} /> Fix incompatible
            </Button>
            <Button variant="primary" size="sm" disabled={applying || blocked} onClick={() => void fixEverythingSafe()}>
              <ShieldCheck size={12} /> Fix everything safe
            </Button>
          </div>

          <p className="text-[10.5px] text-neutral-600">
            “Fix everything safe” applies only compatible updates and exact duplicate removals. It never touches
            approximate matches, local files or anything marked incompatible, and every run can be undone.
          </p>

          <div className="relative">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter the findings..."
              className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-3 text-[11.5px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
            />
          </div>

          <div className="max-h-[42vh] space-y-1.5 overflow-y-auto pr-1">
            {findings.length === 0 ? (
              <p className="py-8 text-center text-[11.5px] text-neutral-500">
                {checking ? 'Reading the folder and checking the providers...' : 'No findings. Nothing to fix.'}
              </p>
            ) : (
              findings.map((issue) => (
                <div
                  key={`${issue.fileName}-${issue.category}`}
                  className="flex items-start gap-2 rounded-lg border border-white/5 bg-ink-800/50 px-3 py-2"
                >
                  <FileWarning
                    size={12}
                    className={cn(
                      'mt-0.5 shrink-0',
                      issue.category === 'duplicate'
                        ? 'text-amber-300'
                        : issue.category === 'incompatible'
                          ? 'text-red-400'
                          : 'text-neutral-500'
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium text-neutral-200">
                      {issue.name}
                      <Badge color={issue.category === 'duplicate' ? 'yellow' : 'red'}>
                        {issue.category.replace('_', ' ')}
                      </Badge>
                    </p>
                    <p className="text-[10px] leading-relaxed text-neutral-500">{issue.reason}</p>
                    <p className="truncate text-[9.5px] text-neutral-700">{issue.fileName}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          {history.length > 0 && (
            <div className="rounded-xl border border-white/5 bg-ink-800/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                <History size={11} /> Recent runs
              </p>
              <div className="space-y-1">
                {history.slice(0, 6).map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-[11px]">
                    <span className="text-neutral-300">{actionLabel(entry.action === 'update-pack' ? 'modpack' : entry.action === 'update' ? 'updates' : 'clean')}</span>
                    <span className="text-neutral-600">{entry.summary}</span>
                    <span className="text-neutral-700">{formatDate(entry.at)}</span>
                    <div className="flex-1" />
                    {entry.canUndo && (
                      <Button variant="ghost" size="xs" onClick={() => void undo(entry.id)}>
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

      {tab === 'updates' && (
        <div className="space-y-3">
          {!plan && !planBusy && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void buildPlan('updates')}>
                <RefreshCw size={12} /> Review updates
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void loadAnalysis(true)} disabled={checking}>
                <Search size={12} /> Check for newer builds
              </Button>
            </div>
          )}
          <div className="max-h-[46vh] divide-y divide-white/[0.04] overflow-y-auto rounded-lg border border-white/5">
            {rows.length === 0 ? (
              <p className="py-8 text-center text-[11.5px] text-neutral-500">
                {checking ? 'Checking the providers...' : 'No installed mods to check.'}
              </p>
            ) : (
              rows.map((row) => (
                <div key={row.relPath} className="flex items-center gap-2.5 px-3 py-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-ink-800">
                    {row.iconUrl ? (
                      <img src={row.iconUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Boxes size={13} className="text-neutral-600" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-[11.5px] font-medium text-neutral-200">
                      {row.name}
                      {row.compatibility === 'incompatible' && <Badge color="red">Incompatible</Badge>}
                      {row.compatibility === 'unknown' && <Badge color="neutral">Unverified</Badge>}
                    </p>
                    <p className="truncate text-[10px] text-neutral-600">
                      {row.currentVersion ?? 'installed'} → {row.latestVersion ?? row.detail}
                    </p>
                  </div>
                  {row.status === 'update' ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={updatingRow === row.relPath || blocked}
                      onClick={() => void updateRow(row)}
                    >
                      {updatingRow === row.relPath ? (
                        <RefreshCw size={11} className="animate-spin" />
                      ) : (
                        <RefreshCw size={11} />
                      )}
                      Update
                    </Button>
                  ) : (
                    <span className="shrink-0 text-[10px] text-neutral-600">
                      {row.status === 'up-to-date' ? 'Up to date' : row.status === 'local' ? 'Local' : 'Unknown'}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
          {plan && planTab === 'updates' && (
            <PlanReview
              plan={plan}
              selected={selected}
              toggle={(id) =>
                setSelected((current) => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }
              query={query}
              setQuery={setQuery}
              visible={visibleChanges}
              onAll={() =>
                setSelected(
                  new Set(plan.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
                )
              }
              onNone={() => setSelected(new Set())}
            />
          )}
        </div>
      )}

      {tab === 'clean' && (
        <div className="space-y-3">
          {!plan && !planBusy && (
            <p className="py-6 text-center text-[11.5px] text-neutral-500">
              Clean looks for duplicates and newer builds. It updates the older copy instead of removing a mod for
              any other reason.
            </p>
          )}
          {plan && planTab === 'clean' && (
            <PlanReview
              plan={plan}
              selected={selected}
              toggle={(id) =>
                setSelected((current) => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }
              query={query}
              setQuery={setQuery}
              visible={visibleChanges}
              onAll={() =>
                setSelected(
                  new Set(plan.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
                )
              }
              onNone={() => setSelected(new Set())}
            />
          )}
        </div>
      )}

      {tab === 'compatibility' && (
        <div className="space-y-3">
          <p className="text-[10.5px] leading-relaxed text-neutral-500">
            Only a mod with evidence against this Minecraft version or loader is listed. A mod with no information is
            “Unverified”, never incompatible.
          </p>
          {!plan && !planBusy && (
            <Button variant="secondary" size="sm" onClick={() => void buildPlan('compatibility')}>
              <Sparkles size={12} /> Check compatibility
            </Button>
          )}
          {plan && planTab === 'compatibility' && (
            <PlanReview
              plan={plan}
              selected={selected}
              toggle={(id) =>
                setSelected((current) => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }
              query={query}
              setQuery={setQuery}
              visible={visibleChanges}
              onAll={() =>
                setSelected(
                  new Set(plan.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
                )
              }
              onNone={() => setSelected(new Set())}
            />
          )}
        </div>
      )}

      {tab === 'modpack' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-white/5 bg-ink-800/60 px-3 py-2 text-[11px] leading-relaxed text-neutral-400">
            {status?.origin
              ? `This instance came from ${status.origin.provider === 'curseforge' ? 'CurseForge' : 'Modrinth'}${
                  status.origin.name ? ` (${status.origin.name})` : ''
                }${status.origin.packVersion ? ` · ${status.origin.packVersion}` : ''}.`
              : 'This instance was not imported from a modpack, so it has no newer pack versions.'}
          </div>

          {status?.origin && (
            <Button variant="secondary" size="sm" disabled={planBusy} onClick={() => void buildPlan('modpack')}>
              <PackageOpen size={12} /> Compare pack versions
            </Button>
          )}

          {plan && planTab === 'modpack' && (
            <>
              {plan.packs && plan.packs.length > 1 && (
                <Field label="Pack version" hint="Pick the version to compare against.">
                  <Select
                    value={plan.target?.packVersionId ?? plan.packs[0].id}
                    onChange={(event) => void choosePack(event.target.value)}
                    disabled={planBusy}
                  >
                    {plan.packs.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.version} · {new Date(entry.date).toLocaleDateString()}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <PlanReview
                plan={plan}
                selected={selected}
                toggle={(id) =>
                  setSelected((current) => {
                    const next = new Set(current)
                    if (next.has(id)) next.delete(id)
                    else next.add(id)
                    return next
                  })
                }
                query={query}
                setQuery={setQuery}
                visible={visibleChanges}
                onAll={() =>
                  setSelected(
                    new Set(plan.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
                  )
                }
                onNone={() => setSelected(new Set())}
              />
            </>
          )}

          <div className="rounded-xl border border-white/5 bg-ink-800/60 p-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              Migrate to another Minecraft version
            </p>
            <div className="space-y-2">
              <Field label="Target version" hint="Only versions with a build for this loader are offered.">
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
              <div className="space-y-2 rounded-lg border border-white/5 bg-ink-800/70 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11.5px] text-neutral-200">Create a copy (recommended)</p>
                    <p className="text-[10px] text-neutral-600">The original instance is never modified.</p>
                  </div>
                  <Toggle checked={!inPlace} onChange={(value) => setInPlace(!value)} />
                </div>
                {[
                  ['Copy worlds', copyWorlds, setCopyWorlds],
                  ['Copy configs', copyConfig, setCopyConfig],
                  ['Copy resource packs', copyResourcepacks, setCopyResourcepacks],
                  ['Copy shaders', copyShaders, setCopyShaders]
                ].map(([label, checked, set]) => (
                  <div key={label as string} className="flex items-center justify-between gap-3">
                    <p className="text-[11px] text-neutral-300">{label as string}</p>
                    <Toggle checked={checked as boolean} onChange={set as (value: boolean) => void} />
                  </div>
                ))}
              </div>
              <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-amber-200/70">
                <AlertTriangle size={11} className="mt-0.5 shrink-0" />
                Moving worlds between Minecraft versions can be irreversible.
              </p>
              <div className="flex justify-end">
                <Button variant="secondary" size="sm" disabled={planBusy || blocked} onClick={() => void startMigration()}>
                  {planBusy ? <RefreshCw size={12} className="animate-spin" /> : <Play size={12} />} Check compatibility
                </Button>
              </div>
            </div>
          </div>

          {plan && planTab === 'migrate' && (
            <PlanReview
              plan={plan}
              selected={selected}
              toggle={(id) =>
                setSelected((current) => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }
              query={query}
              setQuery={setQuery}
              visible={visibleChanges}
              onAll={() =>
                setSelected(
                  new Set(plan.changes.filter((change) => change.checked && !change.blocked).map((change) => change.id))
                )
              }
              onNone={() => setSelected(new Set())}
            />
          )}
        </div>
      )}

      {report && (
        <div className="mt-3 space-y-2 rounded-lg border border-white/5 bg-ink-800/50 px-3 py-2">
          <div className="flex flex-wrap gap-2">
            <Badge color="red">{report.removed.length} removed</Badge>
            <Badge color="blue">{report.updated.length} updated</Badge>
            <Badge color="green">{report.added.length} added</Badge>
            <Badge color="neutral">{report.skipped.length} skipped</Badge>
            {report.failed.length > 0 && <Badge color="red">{report.failed.length} failed</Badge>}
          </div>
          <p className="text-[10px] text-neutral-600">
            {report.snapshotPath ? 'A snapshot was saved before the changes. ' : ''}
            {report.canUndo ? 'Undo restores the exact previous set.' : ''}
          </p>
          {report.failed.length > 0 && (
            <ul className="space-y-0.5 text-[10.5px] text-red-300">
              {report.failed.slice(0, 6).map((entry) => (
                <li key={`${entry.fileName}-${entry.detail ?? ''}`}>· {entry.name ?? entry.fileName}: {entry.detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}

function PlanReview({
  plan,
  selected,
  toggle,
  query,
  setQuery,
  visible,
  onAll,
  onNone
}: {
  plan: ModPlan
  selected: Set<string>
  toggle: (id: string) => void
  query: string
  setQuery: (value: string) => void
  visible: ModChange[]
  onAll: () => void
  onNone: () => void
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search this review..."
            className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-3 text-[11.5px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
          />
        </div>
        <Button variant="ghost" size="xs" onClick={onAll}>
          All
        </Button>
        <Button variant="ghost" size="xs" onClick={onNone}>
          None
        </Button>
      </div>

      {plan.unresolved.length > 0 && (
        <div className="rounded-lg border border-amber-400/20 bg-amber-500/[0.04] px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/80">Left alone</p>
          <ul className="mt-1 space-y-0.5 text-[10.5px] leading-relaxed text-amber-100/70">
            {plan.unresolved.slice(0, 5).map((entry) => (
              <li key={entry}>· {entry}</li>
            ))}
          </ul>
        </div>
      )}

      <div
        className="overflow-y-auto rounded-lg border border-white/5"
        style={{ maxHeight: Math.min(10, Math.max(1, visible.length)) * ROW_HEIGHT }}
      >
        {visible.length === 0 ? (
          <p className="py-8 text-center text-[11px] text-neutral-500">
            {plan.changes.length ? 'No results for this search.' : 'Nothing to change here.'}
          </p>
        ) : (
          visible.map((change) => (
            <label
              key={change.id}
              className={cn(
                'flex items-center gap-2.5 border-b border-white/[0.04] px-2.5',
                change.blocked ? 'opacity-55' : 'hover:bg-white/[0.02]'
              )}
              style={{ height: ROW_HEIGHT }}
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
                <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium text-neutral-200">
                  <span className="truncate">{change.name}</span>
                  <Badge color={KIND_COLORS[change.kind]}>{KIND_LABELS[change.kind]}</Badge>
                  <span className="text-[9.5px] text-neutral-600">{CATEGORY_LABELS[change.category]}</span>
                </p>
                <p className="truncate text-[10px] text-neutral-500">{change.blocked ?? change.reason}</p>
              </div>
              <div className="hidden w-32 shrink-0 text-right text-[10px] text-neutral-500 sm:block">
                <p className="truncate">{change.fromVersion ?? '—'}</p>
                {change.toVersion && <p className="truncate text-accent">{change.toVersion}</p>}
              </div>
            </label>
          ))
        )}
      </div>

      <p className="text-[10px] text-neutral-600">
        {plan.summary.remove} removed · {plan.summary.replace} updated · {plan.summary.add} added · local files are
        never touched.
      </p>
    </div>
  )
}

/** Why the mod tools are unavailable for an instance, if they are. */
export function modToolsHint(loader: Instance['loader'], running: boolean): string | undefined {
  if (loader === 'vanilla') return 'Vanilla does not use mods'
  if (running) return 'Stop the game first'
  return undefined
}

/** Small badge used by the mods list for the number of findings. */
export function ModManagerBadge({ count }: { count: number }): React.JSX.Element | null {
  if (!count) return null
  return (
    <span className="ml-1 rounded bg-amber-400/15 px-1 text-[9.5px] font-semibold text-amber-300">{count}</span>
  )
}

