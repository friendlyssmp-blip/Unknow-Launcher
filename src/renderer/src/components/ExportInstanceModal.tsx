import { useEffect, useState } from 'react'
import { Check, Clipboard, Code2, FileArchive, Loader2, Package, ShieldAlert } from 'lucide-react'
import { Badge, Button, Modal } from './ui'
import { GithubConnect } from './GithubConnect'
import { cn } from '../lib/utils'
import type {
  ExportCodeResult,
  ExportFileFormat,
  GithubStatus,
  Instance
} from '@shared/types'

/**
 * Export flow: a code (long, or a short gist code once GitHub is connected)
 * or a file (.zip bundle or .mrpack). The code never carries accounts,
 * tokens, local paths or worlds.
 */
export function ExportInstanceModal({
  open,
  instance,
  onClose
}: {
  open: boolean
  instance: Instance
  onClose: () => void
}): React.JSX.Element | null {
  const [tab, setTab] = useState<'code' | 'file'>('code')
  const [short, setShort] = useState(false)
  const [result, setResult] = useState<ExportCodeResult | null>(null)
  const [format, setFormat] = useState<ExportFileFormat>('zip')
  const [includeLocalMods, setIncludeLocalMods] = useState(false)
  const [includeConfigs, setIncludeConfigs] = useState(true)
  const [github, setGithub] = useState<GithubStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    setError(null)
    setSaved(null)
    setResult(null)
    setCopied(false)
    window.api.github
      .status()
      .then(setGithub)
      .catch(() => setGithub(null))
  }, [open])

  const buildCode = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      setResult(await window.api.instances.exportCode(instance.id, { short }))
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not build the code')
    } finally {
      setBusy(false)
    }
  }

  const copy = async (): Promise<void> => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('The clipboard refused the code. Select it and copy it by hand.')
    }
  }

  const exportFile = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setSaved(null)
    try {
      const path = await window.api.instances.exportFile(instance.id, format, {
        includeConfigs,
        includeLocalMods
      })
      setSaved(path)
      void window.api.app.showItemInFolder(path)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  const tabButton = (value: 'code' | 'file', label: string, icon: React.ReactNode): React.JSX.Element => (
    <button
      onClick={() => {
        setTab(value)
        setError(null)
      }}
      className={cn(
        'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] transition-colors',
        tab === value ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-neutral-200'
      )}
      aria-pressed={tab === value}
    >
      {icon}
      {label}
    </button>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Export ${instance.name}`}
      subtitle="Share the mod list as a code, or the whole instance as a file."
      size="md"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-1 rounded-lg border border-white/5 bg-ink-800 p-1">
          {tabButton('code', 'Export code', <Code2 size={12} />)}
          {tabButton('file', 'Export file', <FileArchive size={12} />)}
        </div>

        {tab === 'code' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setShort(false)
                  setResult(null)
                }}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors',
                  short ? 'border-white/5 bg-ink-800 text-neutral-400' : 'border-accent/40 bg-accent-soft text-accent'
                )}
                aria-pressed={!short}
              >
                Long code · works offline
              </button>
              <button
                onClick={() => {
                  setShort(true)
                  setResult(null)
                }}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors',
                  short ? 'border-accent/40 bg-accent-soft text-accent' : 'border-white/5 bg-ink-800 text-neutral-400'
                )}
                aria-pressed={short}
              >
                Short code · GitHub
              </button>
              <Badge color="neutral">
                {includeConfigs ? 'includes config' : 'mods only'}
              </Badge>
            </div>

            {short && <GithubConnect status={github} onChange={setGithub} />}

            <Button
              variant="primary"
              size="sm"
              onClick={() => void buildCode()}
              disabled={busy || (short && !github?.connected)}
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Package size={13} />}
              {busy ? 'Building…' : result ? 'Build again' : 'Build code'}
            </Button>

            {result && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <p className="text-[11px] text-neutral-400">
                    {result.short ? 'Short code' : `Long code · ${result.length} characters`}
                  </p>
                  <Button variant="secondary" size="xs" className="ml-auto" onClick={() => void copy()}>
                    {copied ? <Check size={11} /> : <Clipboard size={11} />}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <textarea
                  readOnly
                  value={result.code}
                  rows={result.short ? 2 : 5}
                  onFocus={(event) => event.currentTarget.select()}
                  className="w-full resize-none rounded-lg border border-white/10 bg-ink-900 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-neutral-300"
                />
                {result.warning && (
                  <p className="text-[10.5px] leading-relaxed text-amber-300">{result.warning}</p>
                )}
                {result.short && (
                  <p className="text-[10.5px] leading-relaxed text-neutral-500">
                    The instance lives in a private gist. Whoever imports it needs a GitHub account.
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setFormat('zip')}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors',
                  format === 'zip' ? 'border-accent/40 bg-accent-soft text-accent' : 'border-white/5 bg-ink-800 text-neutral-400'
                )}
                aria-pressed={format === 'zip'}
              >
                .zip bundle
              </button>
              <button
                onClick={() => setFormat('mrpack')}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors',
                  format === 'mrpack' ? 'border-accent/40 bg-accent-soft text-accent' : 'border-white/5 bg-ink-800 text-neutral-400'
                )}
                aria-pressed={format === 'mrpack'}
              >
                .mrpack (Modrinth)
              </button>
            </div>

            <label className="flex items-start gap-2 text-[11px] text-neutral-300">
              <input
                type="checkbox"
                checked={includeConfigs}
                onChange={(event) => setIncludeConfigs(event.target.checked)}
                className="mt-0.5 accent-accent"
              />
              Include config and options.txt, so the instance keeps its settings.
            </label>
            <label className="flex items-start gap-2 text-[11px] text-neutral-300">
              <input
                type="checkbox"
                checked={includeLocalMods}
                onChange={(event) => setIncludeLocalMods(event.target.checked)}
                className="mt-0.5 accent-accent"
              />
              Include local mods (files with no Modrinth or CurseForge id).
            </label>
            {includeLocalMods && (
              <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-300">
                <ShieldAlert size={12} className="mt-0.5 shrink-0" />
                A local jar may not be redistributable. Check its licence before you share the file.
              </p>
            )}

            <Button variant="primary" size="sm" onClick={() => void exportFile()} disabled={busy}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <FileArchive size={13} />}
              {busy ? 'Exporting…' : `Export ${format === 'zip' ? '.zip' : '.mrpack'}`}
            </Button>

            {saved && (
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2">
                <p className="truncate text-[11px] text-neutral-300">{saved}</p>
                <button
                  onClick={() => void window.api.app.showItemInFolder(saved)}
                  className="mt-1 text-[10.5px] text-accent hover:underline"
                >
                  Show in folder
                </button>
              </div>
            )}
            <p className="text-[10.5px] leading-relaxed text-neutral-500">
              Written to your Downloads folder. Mods that came from Modrinth or CurseForge are listed
              by id, not copied.
            </p>
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-red-400" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
