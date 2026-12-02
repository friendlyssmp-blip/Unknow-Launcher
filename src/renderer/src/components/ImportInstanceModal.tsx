import { useEffect, useState } from 'react'
import { FileArchive, FolderOpen, KeyRound, Loader2, ShieldCheck } from 'lucide-react'
import { Badge, Button, Modal } from './ui'
import { GithubConnect } from './GithubConnect'
import { cn } from '../lib/utils'
import { formatShortCode } from '@shared/instanceCode'
import type { GithubStatus, ImportPreview, ImportResult } from '@shared/types'

/**
 * Import flow: pick a file, a folder or paste a code, review what it contains,
 * then create a new instance. Nothing is created before the review, and no
 * existing instance is ever overwritten: the importer always adds one.
 */
/**
 * Short codes are shown in groups of four; a long code is left as it is.
 * The `UNK-` prefix stays, so the hint under the field still reads correctly.
 */
function groupTyped(value: string): string {
  const trimmed = value.trim()
  if (!trimmed || /^UNK1-/i.test(trimmed)) return value
  if (!/^UNK-?/i.test(trimmed)) return value
  return `UNK-${formatShortCode(trimmed)}`
}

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
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [github, setGithub] = useState<GithubStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    window.api.github
      .status()
      .then(setGithub)
      .catch(() => setGithub(null))
  }, [open])

  useEffect(() => {
    if (mode !== 'code' || !preview?.requiresGithub || !github?.connected) return
    // The account was connected while the dialog was open: read it again.
    void reviewCode()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [github?.connected])

  const reset = (): void => {
    setSourcePath(null)
    setCode('')
    setPreview(null)
    setError(null)
    setBusy(false)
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

  async function reviewCode(): Promise<void> {
    setBusy(true)
    setError(null)
    setPreview(null)
    try {
      setPreview(await window.api.instances.previewCode(code))
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'This code could not be read')
    } finally {
      setBusy(false)
    }
  }

  const run = async (): Promise<void> => {
    setImporting(true)
    setError(null)
    try {
      const result =
        mode === 'file' && sourcePath
          ? await window.api.instances.importBundle(sourcePath)
          : await window.api.instances.importCode(code)
      reset()
      onImported(result)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Import failed')
    } finally {
      setImporting(false)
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
              disabled={!preview || preview.requiresGithub || importing || busy}
            >
              {importing ? <Loader2 size={13} className="animate-spin" /> : null}
              {importing ? 'Importing…' : 'Import'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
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
              <Button variant="secondary" size="sm" onClick={() => void pickFolder()} disabled={busy}>
                <FolderOpen size={13} /> Choose instance folder
              </Button>
            </div>
            <p className="truncate text-[10.5px] text-neutral-500">
              {sourcePath ?? 'Exported .zip, .mrpack, CurseForge pack or an instance folder.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <textarea
              value={code}
              onChange={(event) => setCode(event.target.value)}
              // Groups of four make a short code easy to read out loud.
              onBlur={() => setCode((value) => groupTyped(value))}
              placeholder="UNK1-… (long code) or UNK-… (short code)"
              spellCheck={false}
              rows={5}
              className="w-full resize-none rounded-lg border border-white/10 bg-ink-800 px-3 py-2 font-mono text-[11px] leading-relaxed text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void reviewCode()}
              disabled={busy || !code.trim()}
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : null}
              Check code
            </Button>
            {!/^UNK-/i.test(code.trim()) && code.trim() !== '' && (
              <p className="text-[10.5px] leading-relaxed text-amber-300">
                Long codes start with UNK1- and short codes with UNK-. Short codes are read-only gists.
              </p>
            )}
            <GithubConnect status={github} onChange={setGithub} />
          </div>
        )}

        {busy && (
          <p className="flex items-center gap-2 text-[11px] text-neutral-400">
            <Loader2 size={12} className="animate-spin" /> Reading the source…
          </p>
        )}

        {error && (
          <p className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-red-400" role="alert">
            {error}
          </p>
        )}

        {preview && !preview.requiresGithub && (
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
