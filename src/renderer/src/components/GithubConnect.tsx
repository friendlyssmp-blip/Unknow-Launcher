import { useEffect, useState } from 'react'
import { ExternalLink, Github, Loader2, LogOut } from 'lucide-react'
import { Button } from './ui'
import type { GithubDeviceInfo, GithubStatus } from '@shared/types'

/**
 * Connects a GitHub account with the Device Flow. Only the `gist` scope is
 * requested: the token cannot read repositories or push code, and it stays
 * encrypted by the OS (never written by the renderer).
 */
export function GithubConnect({
  status,
  onChange,
  reason
}: {
  status: GithubStatus | null
  onChange: (status: GithubStatus) => void
  reason?: string
}): React.JSX.Element {
  const [device, setDevice] = useState<GithubDeviceInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => window.api.github.onDeviceCode((info) => setDevice(info)), [])

  const signIn = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onChange(await window.api.github.signIn())
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'GitHub sign-in failed')
    } finally {
      setDevice(null)
      setBusy(false)
    }
  }

  const cancel = async (): Promise<void> => {
    await window.api.github.cancel().catch(() => undefined)
    setDevice(null)
    setBusy(false)
  }

  const signOut = async (): Promise<void> => {
    try {
      onChange(await window.api.github.signOut())
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not disconnect GitHub')
    }
  }

  if (status?.connected) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2">
        <Github size={14} className="shrink-0 text-emerald-400" />
        <p className="min-w-0 flex-1 truncate text-[11.5px] text-neutral-300">
          Connected{status.login ? ` as ${status.login}` : ''} · gist access only
        </p>
        <Button variant="ghost" size="xs" onClick={() => void signOut()}>
          <LogOut size={11} /> Disconnect
        </Button>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-white/5 bg-ink-800 p-3">
      <div className="flex items-start gap-2">
        <Github size={15} className="mt-0.5 shrink-0 text-neutral-400" />
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] text-neutral-300">
            {reason ?? 'Short codes are stored as a private gist, so they need a GitHub account.'}
          </p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-neutral-500">
            Only files in your gists are read and written. No repository, no profile data, and the
            token never leaves this computer in clear text.
          </p>
        </div>
      </div>

      {status && !status.configured && (
        <p className="mt-2 rounded-md border border-amber-500/20 bg-amber-500/[0.06] px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-300">
          No GitHub client id is configured. Set GITHUB_CLIENT_ID (or github-client.json in the
          launcher data folder) and restart the launcher.
        </p>
      )}

      {device ? (
        <div className="mt-2.5 space-y-2 rounded-lg border border-accent/25 bg-accent/[0.05] px-3 py-2.5">
          <p className="text-[10.5px] text-neutral-400">
            Open the page and enter this code. It expires in {Math.round(device.expiresIn / 60)} min.
          </p>
          <p className="select-all font-mono text-lg tracking-[0.25em] text-white">{device.userCode}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void window.api.app.openExternal(device.verificationUri)}
            >
              <ExternalLink size={11} /> Open github.com/login/device
            </Button>
            <Button variant="ghost" size="xs" onClick={() => void cancel()}>
              Cancel
            </Button>
          </div>
          <p className="flex items-center gap-1.5 text-[10.5px] text-neutral-500">
            <Loader2 size={11} className="animate-spin" /> Waiting for approval…
          </p>
        </div>
      ) : (
        <Button
          variant="secondary"
          size="xs"
          className="mt-2"
          onClick={() => void signIn()}
          disabled={busy || (status ? !status.configured : false)}
        >
          {busy ? <Loader2 size={11} className="animate-spin" /> : <Github size={11} />}
          {busy ? 'Connecting…' : 'Connect GitHub'}
        </Button>
      )}

      {error && (
        <p className="mt-2 text-[10.5px] leading-relaxed text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
