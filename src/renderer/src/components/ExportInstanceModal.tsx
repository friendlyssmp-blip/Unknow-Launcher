import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Clipboard,
  Code2,
  FileArchive,
  FolderOpen,
  Loader2,
  Package,
  RefreshCw
} from 'lucide-react'
import { Button, Modal, ProgressBar, Skeleton } from './ui'
import { GithubConnect } from './GithubConnect'
import { ExportContentPicker } from './ExportContentPicker'
import { countOf, defaultContent, exportSelectionOf, sizeOf } from '@shared/exportSelection'
import type { ExportContentState, ExportFormat } from '@shared/exportSelection'
import { cn, formatBytes } from '../lib/utils'
import { useApp } from '../store'
import { groupCode } from '@shared/instanceCode'
import type {
  ExportCodeResult,
  ExportFileResult,
  ExportPlan,
  GithubStatus,
  Instance
} from '@shared/types'

/** The two ways out: a code to paste, or a file to save. */
type Way = 'code' | 'file'
type Step = 'choose' | 'content' | 'format' | 'result'

/** A cancel or an expiry is already readable; anything else stays generic. */
function humanError(problem: unknown, fallback: string): string {
  const message = problem instanceof Error ? problem.message : ''
  return /cancell?ed|expired|too large|licence/i.test(message) ? message : fallback
}

const WAYS: { id: Way; title: string; line: string; note: string; icon: React.ReactNode }[] = [
  {
    id: 'code',
    title: 'Export with code',
    line: 'Share the instance as a code you can paste in a chat.',
    note: 'The importer downloads the online content again; local files stay out.',
    icon: <Code2 size={20} />
  },
  {
    id: 'file',
    title: 'Export as .zip or .mrpack',
    line: 'Save the instance as a file.',
    note: 'A .zip is a complete copy; a .mrpack is the lightweight Modrinth format.',
    icon: <FileArchive size={20} />
  }
]

const STEP_LABELS: Record<Way, string[]> = {
  code: ['Choose', 'Content', 'Code'],
  file: ['Choose', 'Content', 'Format', 'Download']
}

const FILE_FORMATS: { id: ExportFormat; title: string; line: string; note: string }[] = [
  {
    id: 'zip',
    title: '.zip',
    line: 'A complete copy with the files themselves.',
    note: 'Works without an internet connection. Local jars and worlds travel inside, so check the licence before you share it.'
  },
  {
    id: 'mrpack',
    title: '.mrpack',
    line: 'The Modrinth pack format, lightweight.',
    note: 'modrinth.index.json with hashes and downloads, plus overrides for configs. Local jars need the licence box on the previous step.'
  }
]

export function ExportInstanceModal({
  open,
  instance,
  onClose
}: {
  open: boolean
  instance: Instance
  onClose: () => void
}): React.JSX.Element | null {
  const { tasks } = useApp()
  const [way, setWay] = useState<Way | null>(null)
  const [step, setStep] = useState<Step>('choose')
  const [format, setFormat] = useState<ExportFormat>('zip')
  const [plan, setPlan] = useState<ExportPlan | null>(null)
  const [content, setContent] = useState<ExportContentState | null>(null)
  const [loadingPlan, setLoadingPlan] = useState(false)
  const [github, setGithub] = useState<GithubStatus | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [expires, setExpires] = useState(0)
  const [savePath, setSavePath] = useState<string | null>(null)
  const [code, setCode] = useState<ExportCodeResult | null>(null)
  const [file, setFile] = useState<ExportFileResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState(true)

  // The dialog renders once the plan arrives; nothing is written before that.
  useEffect(() => {
    if (!open) return
    setWay(null)
    setStep('choose')
    setFormat('zip')
    setPlan(null)
    setContent(null)
    setCode(null)
    setFile(null)
    setError(null)
    setCopied(false)
    setExpires(0)
    setSavePath(null)
    setConnectOpen(false)
    setLoadingPlan(true)
    window.api.instances
      .exportPlan(instance.id)
      .then(setPlan)
      .catch(() => setError("Couldn't read the instance. Close the dialog and try again."))
      .finally(() => setLoadingPlan(false))
    window.api.github
      .status()
      .then(setGithub)
      .catch(() => setGithub(null))
  }, [open, instance.id])

  // Slide and fade the new step in; reduce motion keeps the opacity only.
  useEffect(() => {
    setShown(false)
    const frame = window.requestAnimationFrame(() => setShown(true))
    return () => window.cancelAnimationFrame(frame)
  }, [step])

  // File exports and code builds report through the task service; the dialog
  // reads the same card the Tasks panel shows instead of faking a percentage.
  const task = useMemo(() => {
    const mine = tasks.filter(
      (entry) => entry.instanceId === instance.id && entry.kind === 'modpack'
    )
    return (
      mine.find((entry) => entry.state === 'running' || entry.state === 'queued') ?? null
    )
  }, [tasks, instance.id])

  const activeFormat: ExportFormat = way === 'code' ? 'code' : format
  const count = plan && content ? countOf(content, activeFormat) : 0
  const size = plan && content ? sizeOf(plan, content) : 0
  const labels = way ? STEP_LABELS[way] : ['Choose']
  const activeIndex =
    step === 'choose'
      ? 0
      : step === 'content'
        ? 1
        : step === 'format'
          ? 2
          : way === 'code'
            ? 2
            : 3

  const choose = (next: Way): void => {
    if (!plan) return
    const nextFormat: ExportFormat = next === 'code' ? 'code' : format === 'code' ? 'zip' : format
    setWay(next)
    setError(null)
    setCode(null)
    setFile(null)
    setFormat(nextFormat)
    // Coming back from the content step keeps the selection; a code can never
    // carry a world, so those keys are dropped instead of ignored silently.
    setContent((current) => {
      const base = current ?? defaultContent(plan, nextFormat)
      if (next === 'code') {
        return { ...base, keys: { ...base.keys, worlds: [] } }
      }
      return base
    })
    setStep('content')
  }

  const back = (): void => {
    setError(null)
    if (step === 'result') {
      setCode(null)
      setFile(null)
      setStep(way === 'code' ? 'content' : 'format')
      return
    }
    if (step === 'format') {
      setStep('content')
      return
    }
    if (step === 'content') {
      setStep('choose')
    }
  }

  const generate = async (days = expires, shortOverride?: boolean): Promise<void> => {
    if (!plan || !content) return
    setBusy(true)
    setError(null)
    setCode(null)
    try {
      const pack = {
        name: content.name.trim() || plan.name,
        version: content.version.trim() || '1.0.0',
        ramMb: content.ram ? plan.ramMb : undefined
      }
      setCode(
        await window.api.instances.exportCode(instance.id, {
          selection: exportSelectionOf(content),
          pack,
          expiresInDays: days || undefined,
          short: shortOverride ?? github?.connected === true
        })
      )
      setStep('result')
    } catch (problem) {
      setError(humanError(problem, "Couldn't create the code. Try again."))
    } finally {
      setBusy(false)
    }
  }

  const pickLocation = async (): Promise<void> => {
    if (!plan) return
    setError(null)
    try {
      const chosen = await window.api.instances.exportPath(
        format === 'mrpack' ? 'mrpack' : 'zip',
        content?.name.trim() || plan.name,
        content?.version.trim() || plan.packVersion
      )
      if (chosen) setSavePath(chosen)
    } catch (problem) {
      setError(humanError(problem, "Couldn't open the save dialog. Try again."))
    }
  }

  const writeFile = async (): Promise<void> => {
    if (!plan || !content || way !== 'file') return
    setBusy(true)
    setError(null)
    setFile(null)
    try {
      const pack = {
        name: content.name.trim() || plan.name,
        version: content.version.trim() || '1.0.0',
        ramMb: content.ram ? plan.ramMb : undefined
      }
      setFile(
        await window.api.instances.exportFile(instance.id, format === 'mrpack' ? 'mrpack' : 'zip', {
          selection: exportSelectionOf(content),
          pack,
          includeLocalMods: content.localMods,
          savePath: savePath ?? undefined
        })
      )
      setStep('result')
    } catch (problem) {
      setError(humanError(problem, "Couldn't write the file. Try again."))
    } finally {
      setBusy(false)
    }
  }

  const copy = async (): Promise<void> => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code.code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('The clipboard refused the code. Select it and copy it by hand.')
    }
  }

  const cancelTask = (): void => {
    if (!task) return
    void window.api.tasks.cancel(task.id)
  }

  const percent = task?.percent
  const progress = busy ? (
    <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
      <div className="flex items-center gap-2">
        <p className="text-[11.5px] text-neutral-300">
          {way === 'code' ? 'Building the code' : `Writing the ${format === 'mrpack' ? '.mrpack' : '.zip'}`}
        </p>
        <span className="ml-auto tabular text-[11px] text-neutral-400">
          {percent !== undefined ? `${Math.round(percent)}%` : ''}
        </span>
        <Button variant="ghost" size="xs" onClick={cancelTask} disabled={!task}>
          Cancel
        </Button>
      </div>
      <div className="mt-2">
        <ProgressBar
          value={percent ?? 0}
          max={100}
          indeterminate={percent === undefined}
          color={percent !== undefined && percent >= 100 ? 'green' : 'accent'}
        />
      </div>
      <p className="mt-1.5 truncate text-[10.5px] text-neutral-500">
        {task?.detail ?? (way === 'code' ? 'Reading the content…' : 'Packing the files…')}
      </p>
    </div>
  ) : null

  const summary =
    step === 'content' && content ? (
      <p className="text-[11px] text-neutral-400">
        <span className="tabular text-neutral-200">{count}</span> items selected
        <span className="mx-1.5 text-neutral-600">·</span>
        <span className="tabular">{formatBytes(size)}</span>
      </p>
    ) : null

  const primary = (): React.ReactNode => {
    if (step === 'choose') {
      return (
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
      )
    }
    if (step === 'content') {
      const blocked = busy || loadingPlan || !content || count === 0
      return (
        <div className="flex items-center gap-2">
          {count === 0 && (
            <span className="text-[10.5px] text-neutral-500">Select at least one item</span>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => void (way === 'code' ? generate() : Promise.resolve(setStep('format')))}
            disabled={blocked}
          >
            {way === 'code' ? 'Generate code' : 'Continue'}
          </Button>
        </div>
      )
    }
    if (step === 'format') {
      return (
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => void writeFile()}
            disabled={busy}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : null}
            {`Export ${format === 'mrpack' ? '.mrpack' : '.zip'}`}
          </Button>
        </div>
      )
    }
    return (
      <div className="flex items-center gap-2">
        {busy && <ProgressBar value={0} max={100} indeterminate className="w-16" />}
        <Button variant="primary" size="sm" onClick={onClose} disabled={busy}>
          Done
        </Button>
      </div>
    )
  }

  const subtitle = (): string => {
    if (step === 'choose') return 'Choose how the instance leaves this computer.'
    if (step === 'content') return 'Choose what travels inside it.'
    if (step === 'format') return 'Pick a file format and where to save it.'
    if (way === 'code') {
      return 'Share this code; anyone can import it from the Import button.'
    }
    return 'The file is written where you chose.'
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Export ${instance.name}`}
      subtitle={subtitle()}
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {step !== 'choose' && (
              <Button variant="ghost" size="sm" onClick={back} disabled={busy}>
                <ArrowLeft size={13} /> Back
              </Button>
            )}
            {summary}
          </div>
          <div className="flex shrink-0 items-center gap-2">{primary()}</div>
        </div>
      }
    >
      <div className="space-y-3">
        <ol className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-neutral-500" aria-label="Steps">
          {labels.map((label, index) => (
            <li key={label} className="flex items-center gap-1.5">
              <span
                className={cn(
                  'rounded px-1.5 py-0.5',
                  index === activeIndex
                    ? 'bg-accent-soft text-accent'
                    : index < activeIndex
                      ? 'text-neutral-400'
                      : 'text-neutral-600'
                )}
                aria-current={index === activeIndex ? 'step' : undefined}
              >
                {index + 1} {label}
              </span>
              {index < labels.length - 1 && <span aria-hidden>·</span>}
            </li>
          ))}
        </ol>

        <div
          key={step}
          className={cn(
            'transition-[transform,opacity] duration-200 motion-reduce:transition-none',
            shown ? 'translate-x-0 opacity-100' : 'translate-x-2 opacity-0'
          )}
        >
          {step === 'choose' && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {WAYS.map((entry) => (
                <div
                  key={entry.id}
                  className="group flex flex-col rounded-xl border border-white/5 bg-ink-800 p-3.5 transition-colors hover:border-accent/25"
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg border border-accent/15 bg-accent/[0.08] p-2 text-accent shadow-[0_0_18px_-8px_rgb(var(--accent)/0.9)]">
                      {entry.icon}
                    </span>
                    <p className="text-[13px] font-semibold text-white">{entry.title}</p>
                  </div>
                  <p className="mt-2 text-[11.5px] text-neutral-300">{entry.line}</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">{entry.note}</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-3 self-start"
                    onClick={() => choose(entry.id)}
                    disabled={loadingPlan || !plan}
                  >
                    Continue
                  </Button>
                </div>
              ))}
            </div>
          )}

          {step === 'content' &&
            (loadingPlan ? (
              <div className="space-y-2">
                <Skeleton className="h-20" />
                <Skeleton className="h-10" />
                <Skeleton className="h-32" />
              </div>
            ) : plan && content && way ? (
              <ExportContentPicker
                plan={plan}
                format={activeFormat}
                state={content}
                onChange={(next) => {
                  setContent(next)
                  setCode(null)
                  setFile(null)
                }}
              />
            ) : (
              <p className="text-[11.5px] text-neutral-500">
                This instance could not be read. Close the dialog and try again.
              </p>
            ))}

          {step === 'format' && plan && content && (
            <div className="space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                {FILE_FORMATS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      setFormat(entry.id)
                      setError(null)
                    }}
                    aria-pressed={format === entry.id}
                    className={cn(
                      'flex flex-col rounded-xl border p-3.5 text-left transition-colors',
                      format === entry.id
                        ? 'border-accent/40 bg-accent/[0.07]'
                        : 'border-white/5 bg-ink-800 hover:border-accent/25'
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg border border-accent/15 bg-accent/[0.08] p-2 text-accent">
                        {entry.id === 'zip' ? <FileArchive size={18} /> : <Package size={18} />}
                      </span>
                      <p className="text-[13px] font-semibold text-white">{entry.title}</p>
                      {format === entry.id && <Check size={13} className="ml-auto text-accent" />}
                    </div>
                    <p className="mt-2 text-[11.5px] text-neutral-300">{entry.line}</p>
                    <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
                      {entry.note}
                    </p>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
                <p className="text-[11px] text-neutral-400">Save to</p>
                <p className="mt-1 truncate text-[11.5px] text-neutral-200">
                  {savePath ?? 'Downloads folder'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="xs" onClick={() => void pickLocation()}>
                    <FolderOpen size={11} /> Choose location
                  </Button>
                  <span className="text-[10px] text-neutral-500">
                    {count} items · {formatBytes(size)}
                  </span>
                </div>
                <p className="mt-2 border-t border-white/5 pt-2 text-[10px] leading-relaxed text-neutral-500">
                  Written under a temporary name and renamed when it is complete, so a failed
                  export never leaves a half file behind.
                </p>
              </div>
            </div>
          )}

          {step === 'result' && (
            <div className="space-y-3">
              {progress}

              {code && (
                <div className="rounded-xl border border-accent/25 bg-accent/[0.06] p-3">
                  <div className="flex items-center gap-2">
                    <p className="text-[11px] text-neutral-300">
                      {code.short ? 'Short code' : `${code.length} characters`}
                    </p>
                    <Button
                      variant="secondary"
                      size="xs"
                      className="ml-auto"
                      onClick={() => void copy()}
                    >
                      {copied ? <Check size={11} /> : <Clipboard size={11} />}
                      {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  {code.short ? (
                    <p className="mt-2 select-all break-all font-mono text-lg leading-relaxed tracking-[0.08em] text-white">
                      {groupCode(code.code)}
                    </p>
                  ) : (
                    <pre className="mt-2 max-h-40 select-all overflow-y-auto break-all rounded-lg border border-white/10 bg-ink-900 p-2.5 font-mono text-[10.5px] leading-relaxed text-neutral-300">
                      {code.code}
                    </pre>
                  )}
                  <p className="mt-2 text-[10.5px] text-neutral-500">
                    {code.mods} items · {code.configs} config files
                    {code.short ? ' · in a private gist' : ' · works offline'}
                  </p>
                  {code.warning && (
                    <p className="mt-1.5 text-[10.5px] leading-relaxed text-amber-300">
                      {code.warning}
                    </p>
                  )}
                  {code.short && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/5 pt-2">
                      <label className="text-[10.5px] text-neutral-400" htmlFor="code-expiry">
                        Expires
                      </label>
                      <select
                        id="code-expiry"
                        value={expires}
                        onChange={(event) => {
                          const days = Number(event.target.value)
                          setExpires(days)
                          void generate(days)
                        }}
                        className="h-7 rounded-lg border border-white/5 bg-ink-800 px-2 text-[10.5px] text-neutral-300"
                      >
                        <option value={0}>Never expires</option>
                        <option value={7}>7 days</option>
                      </select>
                      <span className="text-[10px] text-neutral-500">
                        A 7-day code is deleted once the date passes.
                      </span>
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void generate()}
                      disabled={busy}
                    >
                      <RefreshCw size={11} /> Regenerate
                    </Button>
                    {!code.short && (
                      <button
                        type="button"
                        onClick={() => setConnectOpen((value) => !value)}
                        className="text-[10.5px] text-accent hover:underline"
                      >
                        Want a shorter code? Connect GitHub
                      </button>
                    )}
                  </div>
                  {connectOpen && !github?.connected && (
                    <div className="mt-2">
                      <GithubConnect
                        status={github}
                        onChange={(next) => {
                          setGithub(next)
                          // The state update is async, so the flag is passed along.
                          if (next.connected) void generate(expires, true)
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {file && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3">
                  <p className="truncate text-[11.5px] text-neutral-200">{file.path}</p>
                  <p className="mt-1 text-[10.5px] text-neutral-500">
                    Exported {file.exported} items · {formatBytes(file.bytes)}
                    {file.skipped.length
                      ? ` · ${file.skipped.length} skipped: ${file.skipped.slice(0, 3).join(', ')}${file.skipped.length > 3 ? '…' : ''}`
                      : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => void window.api.app.showItemInFolder(file.path)}
                    >
                      <FolderOpen size={11} /> Show in Explorer
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setFile(null)
                        setStep('format')
                        setFormat(format === 'mrpack' ? 'zip' : 'mrpack')
                      }}
                    >
                      Export another format
                    </Button>
                  </div>
                </div>
              )}

              {!busy && !code && !file && !error && (
                <p className="text-[11.5px] text-neutral-500">
                  Nothing was written yet. Go back and try again.
                </p>
              )}
            </div>
          )}
        </div>

        {error && (
          <p
            className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-red-400"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
