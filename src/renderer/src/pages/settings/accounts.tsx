import { useEffect, useState } from 'react'
import { ExternalLink, RefreshCw, Shield, User } from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, Modal, RemoveButton } from '../../components/ui'
import { HoldButton } from '../../components/HoldButton'
import { MicrosoftSignInModal } from '../../components/MicrosoftSignInModal'
import { SkinFace } from '../../components/SkinFace'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'
import { cn, formatDate } from '../../lib/utils'
import type { Account, DeviceCodeInfo } from '@shared/types'

/**
 * Microsoft accounts only: a face, the UUID the server sees and the session
 * state. Removing an account is permanent, so it needs a 3 second hold.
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
  const [setupOpen, setSetupOpen] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<Account | null>(null)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)

  useEffect(() => {
    window.api.accounts
      .hasMicrosoftConfig()
      .then(setMsConfigured)
      .catch(() => setMsConfigured(false))
    return window.api.accounts.onDeviceCode(setDeviceCode)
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
    try {
      await window.api.accounts.remove(pendingRemove.id)
      await refreshAccounts()
      toast('info', `${pendingRemove.username} was removed from this PC`)
      setPendingRemove(null)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That account could not be removed.')
    }
  }

  return (
    <>
      <SectionHeader title="Accounts" subtitle="Sign in with Microsoft to play Minecraft, use online servers and change skins." />

      {msConfigured === false && (
        <div className="mb-4 rounded-[14px] border border-accent/25 bg-accent/[0.06] p-4">
          <p className="flex items-center gap-2 text-[12px] font-semibold text-accent">
            <Shield size={13} /> Microsoft login is not set up
          </p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-[#A7ACB8]">
            This build has no embedded Azure client ID, so Microsoft sign-in is unavailable. Maintainers can set{' '}
            <span className="font-mono text-[#F4F5F7]">DEFAULT_MS_CLIENT_ID</span> in{' '}
            <span className="font-mono text-[#F4F5F7]">src/shared/msClientId.ts</span>.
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
          <p className="py-3 text-[11px] text-[#6B707C]">No accounts yet. Sign in with Microsoft below.</p>
        ) : (
          <div className="grid gap-2 py-2 sm:grid-cols-2">
            {accounts.map((account) => {
              const active = activeAccount?.id === account.id
              return (
                <div
                  key={account.id}
                  className={cn(
                    'flex flex-col gap-2.5 rounded-[14px] border p-3 transition-colors',
                    active ? 'border-accent/40 bg-accent/[0.06]' : 'border-[#242832] bg-[#1C1F26]'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <SkinFace
                      texture={faces[account.id]}
                      size={44}
                      label={account.username}
                      className="rounded-lg bg-[#1C1F26]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[12.5px] font-medium text-[#F4F5F7]">{account.username}</p>
                        {active && <Badge color="accent">Active</Badge>}
                        {account.needsReauth && <Badge color="red">Sign in again</Badge>}
                      </div>
                      <p className="truncate text-[9.5px] uppercase tracking-wider text-[#6B707C]">Microsoft</p>
                      <p className="truncate font-mono text-[9.5px] text-[#6B707C]">{account.uuid || 'no UUID yet'}</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#6B707C]">
                    {account.expiresAt ? `Session valid until ${formatDate(account.expiresAt)}` : 'Microsoft session'}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!active && (
                      <Button size="xs" variant="secondary" onClick={() => void activate(account.id)}>
                        Use
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={refreshingId === account.id}
                      onClick={() => void refreshOne(account)}
                      title="Renew this account's session"
                    >
                      <RefreshCw size={10} className={refreshingId === account.id ? 'animate-spin' : ''} /> Refresh
                    </Button>
                    <div className="flex-1" />
                    <RemoveButton
                      onRetract={() => setPendingRemove(account)}
                      title={`Remove ${account.username}`}
                    />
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
        onClose={() => setPendingRemove(null)}
        title="Remove account"
        size="sm"
        footer={
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPendingRemove(null)}>
              Cancel
            </Button>
            <HoldButton label="Hold to remove" onConfirm={() => confirmRemove()} />
          </div>
        }
      >
        {pendingRemove && (
          <div className="space-y-2 text-[11.5px] leading-relaxed text-[#A7ACB8]">
            <p>
              Remove <span className="font-medium text-[#F4F5F7]">{pendingRemove.username}</span> from this PC?
            </p>
            <p className="text-[#8B909C]">
              The stored tokens are deleted and the account stops being available for Play. You can sign in again with
              Microsoft at any time.
            </p>
          </div>
        )}
      </Modal>

      <Modal open={setupOpen} onClose={() => setSetupOpen(false)} title="Microsoft login is not configured" size="sm">
        <div className="space-y-3 text-[11px] leading-relaxed text-[#A7ACB8]">
          <p>This build has no public Azure application (client) ID, so Microsoft sign-in is unavailable.</p>
          <p className="text-[#8B909C]">
            Maintainers only: paste the ID into <span className="font-mono text-[#F4F5F7]">src/shared/msClientId.ts</span>{' '}
            and rebuild. Development builds may use <span className="font-mono text-[#F4F5F7]">MS_CLIENT_ID</span> in{' '}
            <span className="font-mono text-[#F4F5F7]">.env</span> instead.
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
