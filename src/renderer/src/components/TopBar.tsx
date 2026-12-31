import { useEffect, useState } from 'react'
import {
  Boxes,
  Check,
  ExternalLink,
  Info,
  ListChecks,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  UserPlus,
  Users
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Field, Modal, TextInput } from './ui'
import { MicrosoftSignInModal } from './MicrosoftSignInModal'
import { AccountSwitchOverlay } from './AccountSwitchOverlay'
import { SkinFace } from './SkinFace'
import type { DeviceCodeInfo } from '@shared/types'

/**
 * Common page header: the launcher name on the left and the account pill on
 * the right. The pill opens the account menu; extra launcher actions live in
 * the same menu.
 */
export function TopBar({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const navigate = useApp((state) => state.navigate)
  const activeAccount = useApp((state) => state.activeAccount)
  const accounts = useApp((state) => state.accounts)
  const faces = useApp((state) => state.faces)
  const refreshAccounts = useApp((state) => state.refreshAccounts)
  const toast = useApp((state) => state.toast)
  const tasks = useApp((state) => state.tasks)
  const toggleTasks = useApp((state) => state.toggleTasks)
  const [accountOpen, setAccountOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [offlineName, setOfflineName] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [version, setVersion] = useState('0.1.0')
  const [switching, setSwitching] = useState<{ account: typeof activeAccount; previousId: string | null } | null>(null)
  const activeTasks = tasks.filter(
    (task) => task.state !== 'done' && task.state !== 'error' && task.state !== 'cancelled'
  ).length

  useEffect(() => {
    const unsubscribe = window.api.accounts.onDeviceCode((info) => setDeviceCode(info))
    void window.api.app.info().then((info) => setVersion(info.version))
    return unsubscribe
  }, [])

  const startMicrosoft = async (): Promise<void> => {
    const configured = await window.api.accounts.hasMicrosoftConfig().catch(() => false)
    if (!configured) {
      setAccountOpen(false)
      setSetupOpen(true)
      return
    }
    setAccountOpen(false)
    setDeviceCode(null)
    setSigningIn(true)
    try {
      await window.api.accounts.signInMicrosoft()
      await refreshAccounts()
      toast('success', 'Signed in to Minecraft')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Microsoft sign-in failed'
      toast(message.toLowerCase().includes('cancel') ? 'info' : 'error', message)
    } finally {
      setSigningIn(false)
      setDeviceCode(null)
    }
  }

  const cancelSignIn = async (): Promise<void> => {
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
      toast('error', error instanceof Error ? error.message : 'Could not add offline account')
    }
  }

  const switchAccount = async (id: string): Promise<void> => {
    setAccountOpen(false)
    if (!id || id === activeAccount?.id) return
    const target = accounts.find((account) => account.id === id)
    if (!target) return
    // The overlay runs the real switch and rolls back on failure.
    setSwitching({ account: target, previousId: activeAccount?.id ?? null })
  }

  const signOut = async (): Promise<void> => {
    if (!activeAccount) return
    await window.api.accounts.remove(activeAccount.id)
    await refreshAccounts()
    setAccountOpen(false)
    toast('info', 'Account removed')
  }

  const menuItemClass =
    'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[#A7ACB8] transition-colors hover:bg-[#1C1F26] hover:text-[#F4F5F7]'

  return (
    <>
      <header className="relative z-30 flex shrink-0 items-center justify-between gap-4 border-b border-[#1C1F26] bg-[#0D0F13]/95 px-10 pb-4 pt-6">
        <span className="text-[13px] font-medium uppercase tracking-[0.18em] text-[#8B909C]">UNKNOW LAUNCHER</span>

        <div className="relative">
          <button
            type="button"
            onClick={() => setAccountOpen((value) => !value)}
            aria-label="Account menu"
            aria-expanded={accountOpen}
            className="flex h-11 items-center gap-2.5 rounded-[22px] border border-[#242832] bg-[#0D0F13] pl-3 pr-4 transition-colors hover:border-[#323845] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <SkinFace
              texture={activeAccount ? faces[activeAccount.id] : undefined}
              size={22}
              label={activeAccount?.username}
              className="rounded-md border border-[#242832] bg-[#12151B]"
            />
            <span
              className="max-w-[140px] truncate text-[14px] font-medium text-[#F4F5F7]"
              title={activeAccount?.username ?? 'Add account'}
            >
              {activeAccount?.username ?? 'Add account'}
            </span>
            {activeAccount?.needsReauth && <span title="Sign in again" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F2C14E]" />}
          </button>

          {accountOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
              <div className="absolute right-0 top-[52px] z-50 w-[300px] overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B] animate-slide-up">
                <div className="border-b border-[#1C1F26] px-4 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B909C]">Accounts</p>
                </div>
                <div className="max-h-64 overflow-y-auto p-1.5">
                  {accounts.length === 0 && (
                    <p className="px-2.5 py-4 text-center text-[12px] text-[#8B909C]">No accounts yet</p>
                  )}
                  {accounts.map((account) => (
                    <button
                      key={account.id}
                      onClick={() => void switchAccount(account.id)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[#1C1F26]"
                    >
                      <SkinFace
                        texture={faces[account.id]}
                        size={28}
                        label={account.username}
                        className="rounded-lg border border-[#242832] bg-[#12151B]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[13px] font-medium text-[#F4F5F7]">
                          {account.username}
                          {account.type === 'offline' && <Badge color="yellow">Offline</Badge>}
                          {account.needsReauth && <Badge color="red">Sign in again</Badge>}
                        </span>
                        <span className="text-[11px] text-[#8B909C]">
                          {account.type === 'microsoft'
                            ? account.needsReauth
                              ? 'Session expired — sign in again'
                              : 'Microsoft account'
                            : 'Offline account'}
                        </span>
                      </span>
                      {activeAccount?.id === account.id && <Check size={14} className="text-[#F2C14E]" />}
                    </button>
                  ))}
                </div>
                <div className="border-t border-[#1C1F26] p-1.5">
                  <button onClick={() => void startMicrosoft()} className={menuItemClass}>
                    <UserPlus size={14} className="text-[#F2C14E]" /> Add Microsoft account
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      setOfflineOpen(true)
                    }}
                    className={menuItemClass}
                  >
                    <Users size={14} /> Add offline account
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      navigate({ page: 'settings', section: 'accounts' })
                    }}
                    className={menuItemClass}
                  >
                    <Settings size={14} /> Manage accounts
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      toggleTasks()
                    }}
                    className={menuItemClass}
                  >
                    <ListChecks size={14} /> Tasks{activeTasks > 0 ? ` (${activeTasks})` : ''}
                  </button>
                  {activeAccount && (
                    <button
                      onClick={() => void signOut()}
                      className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[#F87171] transition-colors hover:bg-[#F87171]/10"
                    >
                      <LogOut size={14} /> Sign out
                    </button>
                  )}
                </div>
                <div className="border-t border-[#1C1F26] p-1.5">
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      onCreate()
                    }}
                    className={menuItemClass}
                  >
                    <Plus size={14} /> Create instance
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      void window.api.instances.importFromFile().then((result) => {
                        if (result.instances.length) {
                          void useApp.getState().refreshInstances()
                          useApp.getState().toast('success', result.message)
                        }
                      })
                    }}
                    className={menuItemClass}
                  >
                    <ExternalLink size={14} /> Import instance
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      navigate({ page: 'settings' })
                    }}
                    className={menuItemClass}
                  >
                    <Settings size={14} /> Settings
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      void window.api.updater.check().then((state) => {
                        toast(state.status === 'available' ? 'success' : 'info', state.message ?? `Updates: ${state.status}`)
                      })
                    }}
                    className={menuItemClass}
                  >
                    <RefreshCw size={14} /> Check for updates
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      void window.api.app.openPath('data')
                    }}
                    className={menuItemClass}
                  >
                    <Boxes size={14} /> Open data folder
                  </button>
                  <button
                    onClick={() => {
                      setAccountOpen(false)
                      setAboutOpen(true)
                    }}
                    className={menuItemClass}
                  >
                    <Info size={14} /> About
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </header>

      {switching?.account && (
        <AccountSwitchOverlay
          account={switching.account}
          previousId={switching.previousId}
          onDone={() => setSwitching(null)}
        />
      )}

      <MicrosoftSignInModal
        open={signingIn}
        deviceCode={deviceCode}
        onCancel={() => void cancelSignIn()}
        onCopyCode={() =>
          void navigator.clipboard.writeText(deviceCode?.userCode ?? '').then(() => toast('success', 'Code copied'))
        }
      />

      <Modal open={offlineOpen} onClose={() => setOfflineOpen(false)} title="Add offline account" size="sm">
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed text-[#A7ACB8]">
            Offline mode launches the game without a Microsoft account. It only works on servers with
            <code className="mx-1 rounded-md border border-[#242832] bg-[#1C1F26] px-1.5 py-0.5 text-[12px] text-[#F4F5F7]">online-mode=false</code>.
          </p>
          <Field label="Username" hint="3-16 characters. Letters, numbers and underscores only.">
            <TextInput
              value={offlineName}
              onChange={(event) => setOfflineName(event.target.value)}
              placeholder="Steve"
              maxLength={16}
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOfflineOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void addOffline()} disabled={offlineName.trim().length < 3}>
              Add account
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={setupOpen} onClose={() => setSetupOpen(false)} title="Microsoft login is not configured" size="sm">
        <div className="space-y-4 text-[13px] leading-relaxed text-[#A7ACB8]">
          <p>This build has no Azure application ID, so Microsoft sign-in is unavailable. Offline accounts still work.</p>
          <p className="text-[12px] text-[#8B909C]">
            Maintainers only: paste the public client ID into{' '}
            <span className="font-mono text-[#F4F5F7]">src/shared/msClientId.ts</span> and rebuild.
          </p>
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              onClick={() =>
                void window.api.app.openExternal(
                  'https://github.com/friendlyssmp-blip/Unknow-Launcher#microsoft-login'
                )
              }
            >
              <ExternalLink size={13} /> Maintainer setup guide
            </Button>
            <Button variant="ghost" onClick={() => setSetupOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={aboutOpen} onClose={() => setAboutOpen(false)} title="About Unknow Launcher" size="sm">
        <div className="space-y-3 text-[13px] text-[#A7ACB8]">
          <div className="rounded-[14px] border border-[#242832] bg-[#12151B] p-4">
            <p className="text-[16px] font-semibold text-[#F4F5F7]">Unknow Launcher</p>
            <p className="mt-1 text-[12px] text-[#8B909C]">Version {version} · Electron + React</p>
          </div>
          <p className="leading-relaxed">
            A free, ad-free Minecraft Java Edition launcher with mod management for CurseForge and Modrinth, modpacks,
            automatic Java management and instant updates.
          </p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher')}
            >
              GitHub <ExternalLink size={12} />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('logs')}>
              Open logs
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
