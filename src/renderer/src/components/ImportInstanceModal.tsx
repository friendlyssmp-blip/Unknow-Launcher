import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Circle,
  ClipboardPaste,
  Eraser,
  FileArchive,
  FolderOpen,
  KeyRound,
  Loader2,
  ShieldCheck
} from 'lucide-react'
import { Badge, Button, Modal, ProgressBar } from './ui'
import { useApp } from '../store'
import { cn, formatBytes } from '../lib/utils'
import {
  LONG_CODE_PREFIX,
  SHARE_CODE_LENGTH,
  SHARE_ID_LENGTH,
  normalizeShortCode
} from '@shared/instanceCode'
import type { ImportPreview, ImportProgress, ImportResult } from '@shared/types'

/**
 * Import flow: pick a file, a folder or type a code, review what it contains,
 * then create a new instance. Nothing is created before the review, and no
 * existing instance is ever overwritten: the importer always adds one.
 */
/** A long code is copied as it is; anything shorter may be a share code. */
function looksLikeLongCode(value: string): boolean {
  return value.trim().toUpperCase().startsWith(LONG_CODE_PREFIX)
}

/** One empty slot per character; a code is only read once every slot is filled. */
function emptySlots(): string[] {
  return Array.from({ length: SHARE_CODE_LENGTH }, () => '')
}

/**
 * The visible pipeline. The main process reports one of these stages at a time,
 * plus a final done/failed state; the list and the real work order match.
 */
const STEPS = [
  { key: 'reading', label: 'Reading pack' },
  { key: 'creating', label: 'Creating instance' },
  { key: 'loader', label: 'Installing loader' },
  { key: 'downloading', label: 'Downloading mods' },
  { key: 'verifying', label: 'Verifying files' }
] as const

const IMPORT_STEPS = STEPS.length

export function ImportInstanceModal({
  open,
  onClose,
  onImported
}: {
  open: boolean
  onClose: () => void
  onImported: (result: ImportResult) => void
}): React.JSX.Element | null {
  const [mode, setMode] = useState<'file' | 'code'>('file')
  const [sourcePath, setSourcePath] = useState<string | null>(null)
  /** Long code only: the boxes hold the nine-character code. */
  const [code, setCode] = useState('')
  const [slots, setSlots] = useState<string[]>(emptySlots)
  const [longMode, setLongMode] = useState(false)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<'form' | 'running' | 'done' | 'error'>('form')
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [cancelling, setCancelling] = useState(false)
  /** True when the dialog was sent to the background: no navigation on finish. */
  const background = useRef(false)
  const cancelled = useRef(false)
  const finished = useRef<ImportResult | null>(null)
  const toast = useApp((state) => state.toast)

  const refreshInstances = useApp((state) => state.refreshInstances)
  const boxes = useRef<Array<HTMLInputElement | null>>([])
  const longRef = useRef<HTMLTextAreaElement | null>(null)
  /** The code the preview was asked for, so typing does not ask twice. */
  const reviewed = useRef('')

  const shortCode = slots.join('')
  const filled = slots.filter(Boolean).length
  const complete = filled === SHARE_CODE_LENGTH
  const current = longMode ? code : shortCode

  useEffect(() => {
    if (!open) return
    setError(null)
  }, [open])

  // The main process owns the import; the dialog only mirrors its phases. The
  // same reports feed the Tasks panel, so closing this dialog loses nothing.
  useEffect(() => {
    if (!open) return
    return window.api.instances.onImportProgress((next) => {
      if (next.cancelled) cancelled.current = true
      setProgress(next)
    })
  }, [open])

  const reset = (): void => {
    setSourcePath(null)
    setCode('')
    setSlots(emptySlots())
    setLongMode(false)
    setPreview(null)
    setError(null)
    setBusy(false)
    setPhase('form')
    setProgress(null)
    setCancelling(false)
    background.current = false
    finished.current = null
    reviewed.current = ''
  }

  const close = (): void => {
    if (importing) return
    reset()
    onClose()
  }

  const reviewPath = async (path: string): Promise<void> => {
    setBusy(true)
    setError(null)
    setPreview(null)
    try {
      setPreview(await window.api.instances.previewImport(path))
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'This file could not be read')
    } finally {
      setBusy(false)
    }
  }

  const pickFile = async (): Promise<void> => {
    const chosen = await window.api.app.pickFile([
      { name: 'Modpacks', extensions: ['zip', 'mrpack'] },
      { name: 'All files', extensions: ['*'] }
    ])
    if (!chosen) return
    setSourcePath(chosen)
    await reviewPath(chosen)
  }

  const pickFolder = async (): Promise<void> => {
    const chosen = await window.api.app.pickDirectory()
    if (!chosen) return
    setSourcePath(chosen)
    await reviewPath(chosen)
  }

  async function reviewCode(value = current): Promise<void> {
    const trimmed = value.trim()
    if (!trimmed) return
    setBusy(true)
    setError(null)
    setPreview(null)
    try {
      setPreview(await window.api.instances.previewCode(trimmed))
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'This code could not be read')
    } finally {
      setBusy(false)
    }
  }

  /** Puts any text into the right control: nine characters go in the boxes. */
  const applyText = (text: string): void => {
    const value = text.trim()
    if (!value) return
    if (value.length > SHARE_CODE_LENGTH || looksLikeLongCode(value)) {
      setLongMode(true)
      setCode(value)
      setPreview(null)
      setError(null)
      window.setTimeout(() => longRef.current?.focus(), 0)
      return
    }
    const clean = normalizeShortCode(value).slice(0, SHARE_CODE_LENGTH)
    if (!clean) return
    const next = emptySlots()
    clean.split('').forEach((char, index) => {
      next[index] = char
    })
    setSlots(next)
    setPreview(null)
    setError(null)
    reviewed.current = ''
    boxes.current[Math.min(clean.length, SHARE_CODE_LENGTH - 1)]?.focus()
  }

  const pasteFromClipboard = async (): Promise<void> => {
    try {
      applyText(await navigator.clipboard.readText())
    } catch {
      setError('The clipboard could not be read. Paste with Ctrl+V in a box instead.')
    }
  }

  const typeAt = (index: number, raw: string): void => {
    let typed = raw.toUpperCase().replace(/[^0-9A-Z]/g, '')
    // Typing into a filled box without a selection arrives as the old character
    // plus the new one, so the old one is dropped instead of shifting the code.
    if (slots[index] && typed.length > 1 && typed.startsWith(slots[index])) {
      typed = typed.slice(1)
      if (!typed) {
        boxes.current[Math.min(SHARE_CODE_LENGTH - 1, index + 1)]?.focus()
        return
      }
    }
    if (!typed) {
      const next = [...slots]
      next[index] = ''
      setSlots(next)
      return
    }
    const next = [...slots]
    let cursor = index
    for (const char of typed) {
      if (cursor >= SHARE_CODE_LENGTH) break
      next[cursor] = char
      cursor += 1
    }
    setSlots(next)
    setError(null)
    setPreview(null)
    boxes.current[Math.min(cursor, SHARE_CODE_LENGTH - 1)]?.focus()
  }

  const keyAt = (index: number, event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Backspace') {
      event.preventDefault()
      const next = [...slots]
      if (next[index]) {
        next[index] = ''
      } else if (index > 0) {
        next[index - 1] = ''
        boxes.current[index - 1]?.focus()
      }
      setSlots(next)
      setPreview(null)
      setError(null)
      reviewed.current = ''
      return
    }
    if (event.key === 'Delete') {
      event.preventDefault()
      const next = [...slots]
      next[index] = ''
      setSlots(next)
      setPreview(null)
      reviewed.current = ''
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      boxes.current[Math.max(0, index - 1)]?.focus()
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      boxes.current[Math.min(SHARE_CODE_LENGTH - 1, index + 1)]?.focus()
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      boxes.current[0]?.focus()
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      boxes.current[SHARE_CODE_LENGTH - 1]?.focus()
      return
    }
    if (event.key === 'Enter' && current.trim()) {
      event.preventDefault()
      void reviewCode()
    }
  }

  // Nine characters are enough to ask: no button press needed for the common case.
  useEffect(() => {
    if (!open || longMode || mode !== 'code') return
    if (!complete) return
    if (reviewed.current === shortCode) return
    reviewed.current = shortCode
    const timer = window.setTimeout(() => void reviewCode(shortCode), 250)
    return () => window.clearTimeout(timer)
    // `reviewCode` reads the current state and is re-created every render; the
    // code itself is the real dependency here.
  }, [shortCode, complete, longMode, mode, open])

  // An incomplete code is not an answer: drop the previous one while typing.
  useEffect(() => {
    if (longMode || complete) return
    setPreview(null)
    setError(null)
  }, [complete, longMode])

  useEffect(() => {
    if (mode !== 'code' || longMode) return
    const timer = window.setTimeout(() => boxes.current[0]?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [mode, longMode])

  const run = async (): Promise<void> => {
    setImporting(true)
    setError(null)
    setPhase('running')
    setCancelling(false)
    cancelled.current = false
    setProgress({
      title: preview?.name ?? 'Import',
      stage: 'reading',
      step: 1,
      steps: IMPORT_STEPS,
      detail: 'Reading the pack'
    })
    try {
      const result =
        mode === 'file' && sourcePath
          ? await window.api.instances.importBundle(sourcePath)
          : await window.api.instances.importCode(current)
      setPhase('done')
      setProgress((current) => ({
        ...(current ?? {
          title: result.instances[0]?.name ?? 'Import',
          stage: 'finishing' as const,
          step: IMPORT_STEPS,
          steps: IMPORT_STEPS,
          detail: 'Done'
        }),
        detail: result.message,
        percent: 100,
        done: true
      }))
      finished.current = result
      if (background.current) {
        background.current = false
        toast('success', result.message)
        void refreshInstances()
        reset()
        return
      }
      // A short beat on "Done", then the caller refreshes and opens it.
      window.setTimeout(() => {
        const done = finished.current
        if (!done) return
        finished.current = null
        reset()
        onImported(done)
      }, 850)
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'The import could not be completed.'
      if (cancelled.current) {
        // Cancelling is a choice, not a failure: back to the form, with the
        // source still selected so Import can be pressed again.
        cancelled.current = false
        setPhase('form')
        setProgress(null)
        setError(null)
        toast('info', message)
        return
      }
      setPhase('error')
      setError(message)
      setProgress((current) =>
        current ? { ...current, detail: message, done: true, failed: true } : current
      )
      if (background.current) {
        background.current = false
        toast('error', message)
        void refreshInstances()
      }
    } finally {
      setImporting(false)
    }
  }

  /** Closes this dialog but keeps the import running in the Tasks panel. */
  const runInBackground = (): void => {
    background.current = true
    setPhase('form')
    setProgress(null)
    onClose()
  }

  const cancelRun = async (): Promise<void> => {
    setCancelling(true)
    try {
      await window.api.instances.cancelImport()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The import could not be cancelled.')
    } finally {
      setCancelling(false)
    }
  }

  const tab = (value: 'file' | 'code', label: string, icon: React.ReactNode): React.JSX.Element => (
    <button
      onClick={() => {
        setMode(value)
        setPreview(null)
        setError(null)
      }}
      className={cn(
        'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] transition-colors',
        mode === value ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-neutral-200'
      )}
      aria-pressed={mode === value}
    >
      {icon}
      {label}
    </button>
  )

  return (
    <Modal
      open={open}
      onClose={close}
      title="Import instance"
      subtitle="By code or by file: either becomes a new instance. Nothing is overwritten."
      size="md"
      footer={
        phase === 'running' ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] text-neutral-500">
              Keeps running in Tasks if you close this dialog.
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={runInBackground}>
                Run in background
              </Button>
              <Button variant="danger" size="sm" onClick={() => void cancelRun()} disabled={cancelling}>
                {cancelling ? <Loader2 size={13} className="animate-spin" /> : null}
                {cancelling ? 'Cancelling…' : 'Cancel'}
              </Button>
            </div>
          </div>
        ) : phase === 'error' ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] text-neutral-500">Nothing was kept from the failed import.</p>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPhase('form')}>
                Back
              </Button>
              <Button variant="primary" size="sm" onClick={() => void run()}>
                Retry
              </Button>
            </div>
          </div>
        ) : phase === 'done' ? (
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10.5px] text-emerald-300">
              <Check size={12} /> Import complete
            </p>
            <Button variant="primary" size="sm" onClick={close}>
              Close
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10.5px] text-neutral-500">
              <ShieldCheck size={12} /> Files are read-only until you press Import.
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={close} disabled={importing}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void run()}
                disabled={!preview || importing || busy}
              >
                {importing ? <Loader2 size={13} className="animate-spin" /> : null}
                {importing ? 'Importing…' : 'Import'}
              </Button>
            </div>
          </div>
        )
      }
    >
      {phase !== 'form' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-white/[0.06] bg-ink-800/60 p-3.5">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white">
                {progress?.title ?? preview?.name ?? 'Import'}
              </p>
              {phase === 'running' ? (
                <Loader2 size={13} className="shrink-0 animate-spin text-accent" />
              ) : phase === 'done' ? (
                <Check size={13} className="shrink-0 text-emerald-400" />
              ) : (
                <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-red-400">Failed</span>
              )}
            </div>
            <p className={cn('mt-0.5 truncate text-[10.5px]', phase === 'error' ? 'text-red-300' : 'text-neutral-400')}>
              {progress?.detail ?? 'Starting…'}
            </p>
            <div className="mt-2.5">
              {progress?.total && progress.total > 0 ? (
                <ProgressBar value={progress.current ?? 0} max={progress.total} />
              ) : (
                <ProgressBar value={0} max={100} indeterminate={phase === 'running'} />
              )}
            </div>
            <div className="mt-1 flex items-center justify-between text-[9.5px] text-neutral-500">
              <span>
                {progress?.stage === 'downloading' && progress.total
                  ? `${progress.current ?? 0} of ${progress.total}`
                  : phase === 'done'
                    ? 'Done'
                    : 'Working'}
              </span>
              <span>{progress?.speed ? `${formatBytes(progress.speed)}/s` : ''}</span>
            </div>
          </div>

          <ol className="space-y-1.5">
            {STEPS.map((step, index) => {
              const currentIndex = progress ? STEPS.findIndex((entry) => entry.key === progress.stage) : -1
              const complete = phase === 'done' || (currentIndex >= 0 && index < currentIndex)
              const active = phase === 'running' && index === currentIndex
              return (
                <li key={step.key} className="flex items-center gap-2 text-[11px]">
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                      complete
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                        : active
                          ? 'border-accent/50 bg-accent/10 text-accent'
                          : 'border-white/10 text-neutral-600'
                    )}
                  >
                    {complete ? <Check size={9} /> : active ? <Loader2 size={9} className="animate-spin" /> : <Circle size={6} />}
                  </span>
                  <span
                    className={cn(
                      complete ? 'text-neutral-400' : active ? 'font-medium text-white' : 'text-neutral-600'
                    )}
                  >
                    {step.label}
                    {index === 3 && progress?.stage === 'downloading' && progress.detail
                      ? ` · ${progress.detail}`
                      : ''}
                    {step.key === 'loader' && progress?.stage === 'loader' && progress.detail
                      ? ` · ${progress.detail}`
                      : ''}
                  </span>
                </li>
              )
            })}
          </ol>

          {phase === 'error' && (
            <p className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-red-400" role="alert">
              {error ?? progress?.detail ?? 'The import could not be completed.'}
            </p>
          )}
        </div>
      )}

      <div className={cn('space-y-4', phase !== 'form' && 'hidden')}>
        <div className="flex items-center gap-1 rounded-lg border border-white/5 bg-ink-800 p-1">
          {tab('file', 'By file', <FileArchive size={12} />)}
          {tab('code', 'By code', <KeyRound size={12} />)}
        </div>

        {mode === 'file' ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void pickFile()} disabled={busy}>
                <FileArchive size={13} /> Choose .zip or .mrpack
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void pickFolder()}
                disabled={busy}
              >
                <FolderOpen size={13} /> Choose instance folder
              </Button>
            </div>
            <p className="truncate text-[10.5px] text-neutral-500">
              {sourcePath ?? 'Exported .zip, .mrpack, CurseForge pack or an instance folder.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="rounded-xl border border-white/[0.06] bg-ink-800/40 p-3.5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.09em] text-neutral-500">
                  <KeyRound size={11} className="text-accent/80" />
                  {longMode ? 'Long code' : 'Share code'}
                </p>
                <div className="flex items-center gap-0.5">
                  {!longMode && (
                    <Button variant="ghost" size="xs" onClick={() => void pasteFromClipboard()}>
                      <ClipboardPaste size={11} /> Paste
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setCode('')
                      setSlots(emptySlots())
                      setPreview(null)
                      setError(null)
                      reviewed.current = ''
                      if (longMode) longRef.current?.focus()
                      else boxes.current[0]?.focus()
                    }}
                    disabled={longMode ? !code : filled === 0}
                  >
                    <Eraser size={11} /> Clear
                  </Button>
                </div>
              </div>

              {longMode ? (
                <div className="space-y-2">
                  <textarea
                    ref={longRef}
                    value={code}
                    onChange={(event) => {
                      setCode(event.target.value)
                      setPreview(null)
                      setError(null)
                    }}
                    placeholder="UNK1-… (the long code, works offline)"
                    spellCheck={false}
                    rows={5}
                    className="w-full resize-none rounded-lg border border-white/10 bg-ink-900 px-3 py-2 font-mono text-[11px] leading-relaxed text-neutral-200 placeholder:text-neutral-600 transition-colors focus:border-accent/50"
                  />
                  <button
                    onClick={() => {
                      setLongMode(false)
                      setCode('')
                      setPreview(null)
                      setError(null)
                    }}
                    className="text-[10px] text-neutral-500 transition-colors hover:text-neutral-300"
                  >
                    Use a nine-character share code instead
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-1.5">
                    {slots.map((char, index) => (
                      <input
                        key={index}
                        ref={(node) => {
                          boxes.current[index] = node
                        }}
                        value={char}
                        onChange={(event) => typeAt(index, event.target.value)}
                        onKeyDown={(event) => keyAt(index, event)}
                        onPaste={(event) => {
                          event.preventDefault()
                          applyText(event.clipboardData.getData('text'))
                        }}
                        onFocus={(event) => event.target.select()}
                        aria-label={`Character ${index + 1} of ${SHARE_CODE_LENGTH}`}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        maxLength={SHARE_CODE_LENGTH}
                        className={cn(
                          'h-11 w-[30px] rounded-md border bg-ink-900 text-center font-mono text-[14px] uppercase caret-accent outline-none transition-colors duration-150 motion-reduce:transition-none',
                          index === SHARE_ID_LENGTH && 'ml-2',
                          char
                            ? 'border-white/20 text-white'
                            : 'border-white/[0.08] text-neutral-300',
                          preview && 'border-emerald-500/45 text-emerald-100',
                          error && complete && !preview && 'border-red-500/45',
                          'focus:border-accent/70 focus:bg-ink-800 focus:ring-2 focus:ring-accent/15'
                        )}
                      />
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[10px] text-neutral-600">
                    <span>Nine characters, letters and numbers.</span>
                    <button
                      onClick={() => {
                        setLongMode(true)
                        setPreview(null)
                        setError(null)
                      }}
                      className="text-neutral-500 transition-colors hover:text-neutral-300"
                    >
                      Use a long code
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void reviewCode()}
                disabled={busy || !current.trim()}
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : null}
                Check code
              </Button>
              {!longMode && filled > 0 && !complete && (
                <p className="text-[10px] text-neutral-500">
                  {filled === SHARE_ID_LENGTH
                    ? 'Six characters? That code came from an older launcher. Press Check code.'
                    : `${filled} of ${SHARE_CODE_LENGTH} characters`}
                </p>
              )}
            </div>

            {!longMode && complete && !busy && !preview && !error && (
              <p className="text-[10px] text-neutral-500">Reading the code…</p>
            )}
          </div>
        )}

        {busy && (
          <p className="flex items-center gap-2 text-[11px] text-neutral-400">
            <Loader2 size={12} className="animate-spin" /> Reading the source…
          </p>
        )}

        {error && (
          <p
            className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-red-400"
            role="alert"
          >
            {error}
          </p>
        )}

        {preview && (
          <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="mr-auto min-w-0 truncate text-[13px] font-semibold text-white">
                {preview.name}
              </p>
              {preview.mcVersion && <Badge color="neutral">MC {preview.mcVersion}</Badge>}
              <Badge color="accent" className="capitalize">
                {preview.loader === 'legacyfabric' ? 'Fabric' : preview.loader}
              </Badge>
              {preview.loaderVersion && <Badge color="neutral">{preview.loaderVersion}</Badge>}
            </div>
            <p className="mt-1 truncate text-[10.5px] text-neutral-500">
              by <span className="text-neutral-400">{preview.author?.trim() || 'Unknown'}</span>
            </p>
            {preview.description && (
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-neutral-500">
                {preview.description}
              </p>
            )}
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {[
                ['Mods to download', preview.mods],
                ['Bundled mods', preview.localMods],
                ['Config files', preview.configs]
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg bg-ink-850 px-2 py-1.5">
                  <p className="text-[13px] font-semibold text-neutral-200">{value}</p>
                  <p className="text-[9.5px] text-neutral-500">{label}</p>
                </div>
              ))}
            </div>
            {preview.shortCode && (
              <p className="mt-2 truncate font-mono text-[10.5px] text-neutral-500">
                {preview.shortCode}
              </p>
            )}
            {preview.warnings.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-white/5 pt-2 text-[10.5px] leading-relaxed text-amber-300">
                {preview.warnings.map((warning) => (
                  <li key={warning}>· {warning}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 border-t border-white/5 pt-2 text-[10.5px] leading-relaxed text-neutral-500">
              Mods are downloaded again from Modrinth or CurseForge and checked by SHA-1. A file
              already on disk is never overwritten: this import creates its own folder.
            </p>
          </div>
        )}
      </div>
    </Modal>
  )
}
