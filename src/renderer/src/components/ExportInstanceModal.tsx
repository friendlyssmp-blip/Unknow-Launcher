import { useEffect, useState } from 'react'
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
import { Button, Modal, Skeleton } from './ui'
import { GithubConnect } from './GithubConnect'
import { defaultContent, exportSelectionOf, ExportContentPicker } from './ExportContentPicker'
import type { ExportContentState, ExportFormat } from './ExportContentPicker'
import { cn, formatBytes } from '../lib/utils'
import { groupCode } from '@shared/instanceCode'
import type {
  ExportCodeResult,
  ExportFileResult,
  ExportPlan,
  GithubStatus,
  Instance
} from '@shared/types'

type Step = 'format' | 'content' | 'result'

const STEP_LABELS: { id: Step; label: string }[] = [
  { id: 'format', label: 'Format' },
  { id: 'content', label: 'Content' },
  { id: 'result', label: 'Result' }
]

const FORMATS: {
  id: ExportFormat
  title: string
  line: string
  icon: React.ReactNode
  note: string
}[] = [
  {
    id: 'code',
    title: 'Code',
    line: 'A code you can paste in a chat message.',
    icon: <Code2 size={20} />,
    note: 'Mods, packs, shaders and configs travel by id; the importer downloads them again.'
  },
  {
    id: 'zip',
    title: '.zip',
    line: 'A complete copy of the instance.',
    icon: <FileArchive size={20} />,
    note: 'The files themselves, so it also opens without an internet connection.'
  },
  {
    id: 'mrpack',
    title: '.mrpack',
    line: 'The Modrinth pack format.',
    icon: <Package size={20} />,
    note: 'modrinth.index.json with hashes and downloads, plus overrides for configs.'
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
  const [step, setStep] = useState<Step>('format')
  const [format, setFormat] = useState<ExportFormat>('code')
  const [plan, setPlan] = useState<ExportPlan | null>(null)
  const [content, setContent] = useState<ExportContentState | null>(null)
  const [loadingPlan, setLoadingPlan] = useState(false)
  const [github, setGithub] = useState<GithubStatus | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [expires, setExpires] = useState(0)
  const [code, setCode] = useState<ExportCodeResult | null>(null)
  const [file, setFile] = useState<ExportFileResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState(true)

  useEffect(() => {
    if (!open) return
    setStep('format')
    setFormat('code')
    setPlan(null)
    setContent(null)
    setCode(null)
    setFile(null)
    setError(null)
    setCopied(false)
    setExpires(0)
    setConnectOpen(false)
    setLoadingPlan(true)
    window.api.instances
      .exportPlan(instance.id)
      .then((next) => {
        setPlan(next)
        setContent(defaultContent(next, 'code'))
      })
      .catch(() => setError("Couldn't read the instance. Try again."))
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

  const chooseFormat = (next: ExportFormat): void => {
    setFormat(next)
    setError(null)
    setCode(null)
    setFile(null)
    if (plan) setContent(defaultContent(plan, next))
    setStep('content')
  }

  const back = (): void => {
    setError(null)
    if (step === 'result') {
      setCode(null)
      setFile(null)
      setStep('content')
      return
    }
    setStep('format')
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
    } catch {
      setError("Couldn't create the code. Try again.")
    } finally {
      setBusy(false)
      setStep('result')
    }
  }

  const writeFile = async (): Promise<void> => {
    if (!plan || !content || format === 'code') return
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
        await window.api.instances.exportFile(instance.id, format, {
          selection: exportSelectionOf(content),
          pack,
          includeLocalMods: content.localMods
        })
      )
      setStep('result')
    } catch {
      setError("Couldn't write the file. Try again.")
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

  const selected =
    content &&
    Object.values(content.keys).reduce((total, keys) => total + keys.length, 0) +
      (content.configs ? 1 : 0) +
      (content.options ? 1 : 0)

  const activeIndex = STEP_LABELS.findIndex((entry) => entry.id === step)
  const primary = (): React.JSX.Element => {
    if (step === 'result') {
      return (
        <Button variant="primary" size="sm" onClick={onClose}>
          Done
        </Button>
      )
    }
    if (step === 'format') {
      return (
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
      )
    }
    return (
      <Button
        variant="primary"
        size="sm"
        onClick={() => void (format === 'code' ? generate() : writeFile())}
        disabled={busy || !selected}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : null}
        {busy
          ? format === 'code'
            ? 'Creating the code…'
            : 'Writing the file…'
          : format === 'code'
            ? 'Generate code'
            : `Export ${format === 'zip' ? '.zip' : '.mrpack'}`}
      </Button>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Export ${instance.name}`}
      subtitle={
        step === 'format'
          ? 'Choose how the instance leaves this computer.'
          : step === 'content'
            ? 'Choose what travels inside it.'
            : format === 'code'
              ? 'Share this code; anyone can import it from the Import button.'
              : 'The file is written to your Downloads folder.'
      }
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {step !== 'format' && (
              <Button variant="ghost" size="sm" onClick={back} disabled={busy}>
                <ArrowLeft size={13} /> Back
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">{primary()}</div>
        </div>
      }
    >
      <div className="space-y-3">
        <ol className="flex items-center gap-1.5 text-[10.5px] text-neutral-500" aria-label="Steps">
          {STEP_LABELS.map((entry, index) => (
            <li key={entry.id} className="flex items-center gap-1.5">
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
                {index + 1} {entry.label}
              </span>
              {index < STEP_LABELS.length - 1 && <span aria-hidden>·</span>}
            </li>
          ))}
        </ol>

        <div>
          <div
            key={step}
            className={cn(
              'transition-[transform,opacity] duration-200 motion-reduce:transition-none',
              shown ? 'translate-x-0 opacity-100' : 'translate-x-2 opacity-0'
            )}
          >
            {step === 'format' && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {FORMATS.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      'group flex flex-col rounded-xl border border-white/5 bg-ink-800 p-3.5 transition-colors hover:border-accent/25',
                      entry.id === 'mrpack' && 'sm:col-span-2'
                    )}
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
                      onClick={() => chooseFormat(entry.id)}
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
              ) : plan && content ? (
                <ExportContentPicker
                  plan={plan}
                  format={format}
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

            {step === 'result' && (
              <div className="space-y-3">
                {busy && format === 'code' && (
                  <div className="space-y-2 rounded-xl border border-white/5 bg-ink-800 p-3">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-9 w-full" />
                    <p className="flex items-center gap-1.5 text-[10.5px] text-neutral-500">
                      <Loader2 size={11} className="animate-spin" /> Writing the code…
                    </p>
                  </div>
                )}

                {busy && format !== 'code' && (
                  <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
                    <p className="text-[11.5px] text-neutral-300">
                      Writing the {format === 'zip' ? '.zip' : '.mrpack'}…
                    </p>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-neutral-500">
                      Progress and Cancel are in the Tasks card at the bottom of the window.
                    </p>
                  </div>
                )}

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
                    <Button
                      variant="secondary"
                      size="xs"
                      className="mt-2"
                      onClick={() => void window.api.app.showItemInFolder(file.path)}
                    >
                      <FolderOpen size={11} /> Open folder
                    </Button>
                  </div>
                )}

                {step === 'result' && !busy && !code && !file && !error && (
                  <p className="text-[11.5px] text-neutral-500">
                    Nothing was written yet. Go back and try again.
                  </p>
                )}
              </div>
            )}
          </div>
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
