import { useEffect, useState } from 'react'
import { ExternalLink, RefreshCw, Shield, Trash2, User } from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, Field, Modal, TextInput } from '../../components/ui'
import { MicrosoftSignInModal } from '../../components/MicrosoftSignInModal'
import { SkinFace } from '../../components/SkinFace'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'
import { cn, formatDate } from '../../lib/utils'
import type { Account, DeviceCodeInfo } from '@shared/types'

/**
 * Accounts as cards: a face, the provider, the UUID the server sees and the
 * session state, with one button per action. Removing an account is permanent,
 * so it always asks first.
 */
export function AccountsSection(_props: SectionProps): React.JSX.Element {
  const accounts = useApp((state) => state.accounts)

  const activeAccount = useApp((state) => state.activeAccount)

  const faces = useApp((state) => state.faces)

  const refreshAccounts = useApp((state) => state.refreshAccounts)

  const toast = useApp((state) => state.toast)
  const [msConfigured, setMsConfigured] = useState<boolean | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [offlineName, setOfflineName] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<Account | null>(null)
  const [removing, setRemoving] = useState(false)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)

  useEffect(() => {
    window.api.accounts
      .hasMicrosoftConfig()
      .then(setMsConfigured)
      .catch(() => setMsConfigured(false))
    const unsubscribe = window.api.accounts.onDeviceCode(setDeviceCode)
    return unsubscribe
  }, [])

  const addMicrosoft = async (): Promise<void> => {
    if (msConfigured === false) {
      setSetupOpen(true)
      return
    }
    setDeviceCode(null)
    setSigningIn(true)
    try {
      await window.api.accounts.signInMicrosoft()
      await refreshAccounts()
      toast('success', 'Signed in')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sign-in failed'
      toast(message.toLowerCase().includes('cancel') ? 'info' : 'error', message)
    } finally {
      setSigningIn(false)
      setDeviceCode(null)
    }
  }

  const cancelMicrosoft = async (): Promise<void> => {
    await window.api.accounts.cancelSignIn().catch(() => undefined)
    setSigningIn(false)
    setDeviceCode(null)
  }

  const addOffline = async (): Promise<void> => {
    try {
      await window.api.accounts.addOffline(offlineName)
      await refreshAccounts()
      setOfflineOpen(false)
      setOfflineName('')
      toast('success', 'Offline account added')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That account could not be added.')
    }
  }

  const activate = async (id: string): Promise<void> => {
    try {
      await window.api.accounts.setActive(id)
      await refreshAccounts()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That account could not be selected.')
    }
  }

  const refreshOne = async (account: Account): Promise<void> => {
    setRefreshingId(account.id)
    try {
      await window.api.accounts.refreshAccount(account.id)
      await refreshAccounts()
      toast('success', `${account.username}'s session is up to date`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The session could not be renewed.')
    } finally {
      setRefreshingId(null)
    }
  }

  const confirmRemove = async (): Promise<void> => {
    if (!pendingRemove) return
    setRemoving(true)
    try {
      await window.api.accounts.remove(pendingRemove.id)
      await refreshAccounts()
      toast('info', `${pendingRemove.username} was removed from this PC`)
      setPendingRemove(null)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That account could not be removed.')
    } finally {
      setRemoving(false)
    }
  }

  return (
    <>
      <SectionHeader
        title="Accounts"
        subtitle="Microsoft accounts unlock online play and skins. Offline accounts work on LAN and offline servers."
      />

      {msConfigured === false && (
        <div className="mb-4 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-4">
          <p className="flex items-center gap-2 text-[12px] font-semibold text-amber-200">
            <Shield size={13} /> Microsoft login is not set up
          </p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-neutral-400">
            This build has no embedded Azure client ID, so Microsoft sign-in is unavailable. Offline accounts keep
            working. Maintainers can set <span className="font-mono text-neutral-300">DEFAULT_MS_CLIENT_ID</span> in{' '}
            <span className="font-mono text-neutral-300">src/shared/msClientId.ts</span>.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => setSetupOpen(true)}>
              <ExternalLink size={11} /> Setup guide
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void window.api.app.openPath('data')}>
              Open data folder
            </Button>
          </div>
        </div>
      )}

      <Panel id="accounts-list" title="Signed in" description={`${accounts.length} account${accounts.length === 1 ? '' : 's'} on this PC`}>
        {accounts.length === 0 ? (
          <p className="py-3 text-[11px] text-neutral-600">No accounts yet. Add one below to play online.</p>
        ) : (
          <div className="grid gap-2 py-2 sm:grid-cols-2">
            {accounts.map((account) => {
              const active = activeAccount?.id === account.id
              return (
                <div
                  key={account.id}
                  className={cn(
                    'flex flex-col gap-2.5 rounded-xl border p-3 transition-colors',
                    active ? 'border-accent/40 bg-accent/[0.06]' : 'border-white/[0.06] bg-ink-750/50 hover:border-white/10'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <SkinFace
                      texture={faces[account.id]}
                      size={44}
                      label={account.username}
                      className="rounded-lg bg-ink-700"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[12.5px] font-medium text-neutral-100">{account.username}</p>
                        {active && <Badge color="accent">Active</Badge>}
                        {account.needsReauth && <Badge color="red">Sign in again</Badge>}
                      </div>
                      <p className="truncate text-[9.5px] uppercase tracking-wider text-neutral-600">
                        {account.type === 'microsoft' ? 'Microsoft' : 'Offline'}
                      </p>
                      <p className="truncate font-mono text-[9.5px] text-neutral-700">{account.uuid || 'no UUID yet'}</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-neutral-600">
                    {account.type === 'microsoft'
                      ? account.expiresAt
                        ? `Session valid until ${formatDate(account.expiresAt)}`
                        : 'Microsoft session'
                      : 'Offline profile — no Microsoft services'}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!active && (
                      <Button size="xs" variant="secondary" onClick={() => void activate(account.id)}>
                        Use
                      </Button>
                    )}
                    {account.type === 'microsoft' && (
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={refreshingId === account.id}
                        onClick={() => void refreshOne(account)}
                        title="Renew this account's session"
                      >
                        <RefreshCw size={10} className={refreshingId === account.id ? 'animate-spin' : ''} /> Refresh
                      </Button>
                    )}
                    <div className="flex-1" />
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-red-400/80 hover:text-red-300"
                      onClick={() => setPendingRemove(account)}
                      aria-label={`Remove ${account.username}`}
                    >
                      <Trash2 size={10} /> Remove
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => void addMicrosoft()}
            id="accounts-add-microsoft"
            data-setting-id="accounts-add-microsoft"
          >
            <User size={12} /> Add Microsoft account
          </Button>
          {msConfigured === false && <Badge color="yellow">Not configured</Badge>}
          <Button variant="secondary" size="sm" onClick={() => setOfflineOpen(true)} data-setting-id="accounts-add-offline">
            Add offline account
          </Button>
        </div>
      </Panel>

      <Panel title="How sign-in works">
        <Row
          id="privacy-accounts"
          title="Your password never reaches the launcher"
          description="Sign-in uses Microsoft's device code flow with a public client. Only the resulting tokens are stored, locally, in accounts.json."
        >
          <Badge color="green">Device code</Badge>
        </Row>
      </Panel>

      <Modal
        open={Boolean(pendingRemove)}
        onClose={() => (removing ? undefined : setPendingRemove(null))}
        title="Remove account"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPendingRemove(null)} disabled={removing}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void confirmRemove()} disabled={removing}>
              {removing ? <RefreshCw size={12} className="animate-spin" /> : <Trash2 size={12} />} Remove account
            </Button>
          </div>
        }
      >
        {pendingRemove && (
          <div className="space-y-2 text-[11.5px] leading-relaxed text-neutral-400">
            <p>
              Remove <span className="font-medium text-neutral-100">{pendingRemove.username}</span> from this PC?
            </p>
            <p className="text-neutral-500">
              The stored tokens are deleted and the account stops being available for Play. You can sign in again with
              Microsoft at any time.
            </p>
          </div>
        )}
      </Modal>

      <Modal open={setupOpen} onClose={() => setSetupOpen(false)} title="Microsoft login is not configured" size="sm">
        <div className="space-y-3 text-[11px] leading-relaxed text-neutral-400">
          <p>
            This build has no public Azure application (client) ID, so Microsoft sign-in is unavailable. Offline accounts
            keep working.
          </p>
          <p className="text-neutral-500">
            Maintainers only: paste the ID into <span className="font-mono text-neutral-300">src/shared/msClientId.ts</span>{' '}
            and rebuild. Development builds may use <span className="font-mono text-neutral-300">MS_CLIENT_ID</span> in{' '}
            <span className="font-mono text-neutral-300">.env</span> instead.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => setSetupOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher#microsoft-login')
              }
            >
              Open README <ExternalLink size={11} />
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={offlineOpen} onClose={() => setOfflineOpen(false)} title="Add offline account" size="sm">
        <div className="space-y-3">
          <Field label="Username" hint="3–16 characters. Used only on servers with online-mode=false.">
            <TextInput
              value={offlineName}
              onChange={(event) => setOfflineName(event.target.value)}
              placeholder="Steve"
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOfflineOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void addOffline()} disabled={offlineName.trim().length < 3}>
              Add
            </Button>
          </div>
        </div>
      </Modal>

      <MicrosoftSignInModal
        open={signingIn}
        deviceCode={deviceCode}
        onCancel={() => void cancelMicrosoft()}
        onCopyCode={() =>
          void navigator.clipboard.writeText(deviceCode?.userCode ?? '').then(() => toast('success', 'Code copied'))
        }
      />
    </>
  )
}
