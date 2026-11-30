import { useEffect, useState } from 'react'
import { ExternalLink, Shield, User } from 'lucide-react'
import { useApp } from '../../store'
import { Badge, Button, Field, Modal, TextInput } from '../../components/ui'
import { MicrosoftSignInModal } from '../../components/MicrosoftSignInModal'
import { SkinFace } from '../../components/SkinFace'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { DeviceCodeInfo } from '@shared/types'

export function AccountsSection(_props: SectionProps): React.JSX.Element {
  const { accounts, activeAccount, faces, refreshAccounts, toast } = useApp()
  const [msConfigured, setMsConfigured] = useState<boolean | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [offlineName, setOfflineName] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)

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

  const remove = async (id: string): Promise<void> => {
    try {
      await window.api.accounts.remove(id)
      await refreshAccounts()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That account could not be removed.')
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

      <Panel id="accounts-list" title="Signed in">
        <div className="space-y-1.5 py-2">
          {accounts.length === 0 && <p className="text-[11px] text-neutral-600">No accounts yet.</p>}
          {accounts.map((account) => (
            <div
              key={account.id}
              className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-ink-750/60 px-3 py-2"
            >
              <SkinFace texture={faces[account.id]} size={28} label={account.username} className="rounded bg-ink-700" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11.5px] text-neutral-200">{account.username}</p>
                <p className="text-[9.5px] text-neutral-600">
                  {account.type === 'microsoft' ? 'Microsoft' : 'Offline'}
                </p>
              </div>
              {activeAccount?.id === account.id ? (
                <Badge color="accent">Active</Badge>
              ) : (
                <Button variant="ghost" size="xs" onClick={() => void activate(account.id)}>
                  Use
                </Button>
              )}
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void remove(account.id)}
                className="text-red-400"
                aria-label={`Remove ${account.username}`}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Button variant="primary" size="sm" onClick={() => void addMicrosoft()} id="accounts-add-microsoft" data-setting-id="accounts-add-microsoft">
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
