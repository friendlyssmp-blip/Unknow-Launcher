import { useEffect, useState } from 'react'
import {
  Boxes,
  Check,
  ChevronDown,
  ExternalLink,
  Info,
  ListChecks,
  LogOut,
  MoreVertical,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  UserPlus,
  Users
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Field, IconButton, Kbd, Modal, TextInput } from './ui'
import { MicrosoftSignInModal } from './MicrosoftSignInModal'
import { SkinFace } from './SkinFace'
import type { DeviceCodeInfo } from '@shared/types'

export function TopBar({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const navigate = useApp((state) => state.navigate)

  const activeAccount = useApp((state) => state.activeAccount)

  const accounts = useApp((state) => state.accounts)

  const faces = useApp((state) => state.faces)

  const refreshAccounts = useApp((state) => state.refreshAccounts)

  const update = useApp((state) => state.update)

  const toast = useApp((state) => state.toast)

  const togglePalette = useApp((state) => state.togglePalette)
  const [accountOpen, setAccountOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [offlineName, setOfflineName] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [version, setVersion] = useState('0.1.0')
  const tasks = useApp((state) => state.tasks)
  const toggleTasks = useApp((state) => state.toggleTasks)
  const activeTasks = tasks.filter(
    (task) => task.state !== 'done' && task.state !== 'error' && task.state !== 'cancelled'
  ).length
  const taskPercent = tasks.length
    ? Math.round(
        tasks.reduce((sum, task) => sum + (task.percent ?? (task.state === 'done' ? 100 : 0)), 0) /
          tasks.length
      )
    : 0

  useEffect(() => {
    const unsubscribe = window.api.accounts.onDeviceCode((info) => setDeviceCode(info))
    void window.api.app.info().then((info) => setVersion(info.version))
    return unsubscribe
  }, [])

  const startMicrosoft = async (): Promise<void> => {
    // Fail fast with a short empty state instead of a long Azure essay.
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
    await window.api.accounts.setActive(id)
    await refreshAccounts()
    setAccountOpen(false)
    toast('info', 'Account switched')
  }

  const signOut = async (): Promise<void> => {
    if (!activeAccount) return
    await window.api.accounts.remove(activeAccount.id)
    await refreshAccounts()
    setAccountOpen(false)
    toast('info', 'Account removed')
  }

  const updateReady = update.status === 'available' || update.status === 'downloaded'

  const menuItemClass =
    'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[#A7ACB8] transition-colors hover:bg-white/[0.04] hover:text-[#F4F5F7]'

  return (
    <>
      <div className="z-30 shrink-0 border-b border-[#1C1F26] bg-ink-900/60">
        <div className="flex h-14 items-center gap-2 px-4">
          {/* Global search is a command palette: instances, settings and projects. */}
          <button
            onClick={() => togglePalette(true)}
            className="group flex h-9 w-full max-w-[380px] items-center gap-2.5 rounded-xl border border-[#242832] bg-[#12151B] px-3 text-left text-[13px] text-[#8B909C] transition-colors hover:border-[#323845] hover:text-[#F4F5F7]"
            aria-label="Open search and commands"
          >
            <Search size={15} className="shrink-0 text-[#8B909C] group-hover:text-accent" />
            <span className="min-w-0 flex-1 truncate">Search instances, settings and projects</span>
            <span className="hidden shrink-0 items-center gap-1 sm:flex">
              <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>

          <div className="flex-1" />

          {/* Tasks live here, not in a floating card: a badge with the active
              count and a hairline of real progress. */}
          {tasks.length > 0 && (
            <button
              onClick={() => toggleTasks()}
              title={`${activeTasks} task${activeTasks === 1 ? '' : 's'} running`}
              className="relative flex h-9 items-center gap-1.5 overflow-hidden rounded-xl px-3 text-[12px] font-medium text-[#A7ACB8] transition-colors hover:bg-white/[0.04] hover:text-[#F4F5F7]"
            >
              <ListChecks size={14} />
              Tasks
              {activeTasks > 0 && (
                <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold text-accent">
                  {activeTasks}
                </span>
              )}
              <span
                className="absolute inset-x-0 bottom-0 h-0.5 bg-accent/70 transition-[width] duration-300 motion-reduce:transition-none"
                style={{ width: `${taskPercent}%` }}
              />
            </button>
          )}

          {updateReady && (
            <button
              onClick={() => navigate({ page: 'settings', section: 'updates' })}
              className="hidden h-9 items-center gap-2 rounded-xl border border-accent/30 px-3 text-[12px] font-medium text-accent transition-colors hover:bg-accent/10 md:flex"
            >
              <Sparkles size={13} />
              {update.status === 'downloaded' ? 'Restart to install' : `v${update.version} available`}
            </button>
          )}

          <div className="relative">
            <button
              onClick={() => setAccountOpen((value) => !value)}
              className="flex h-9 items-center gap-2 rounded-xl px-1.5 pr-2.5 transition-colors hover:bg-white/[0.04]"
            >
              <SkinFace
                texture={activeAccount ? faces[activeAccount.id] : undefined}
                size={24}
                label={activeAccount?.username}
                className="rounded-lg border border-[#242832] bg-[#12151B]"
              />
              <span
                className="max-w-[140px] truncate text-[13px] font-medium text-[#F4F5F7]"
                title={activeAccount?.username ?? 'Add account'}
              >
                {activeAccount?.username ?? 'Add account'}
              </span>
              {activeAccount?.needsReauth && <span title="Sign in again" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
              <ChevronDown size={13} className="text-[#8B909C]" />
            </button>

            {accountOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                <div className="absolute right-0 top-11 z-50 w-[300px] overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B] animate-slide-up">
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
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]"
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
                        {activeAccount?.id === account.id && <Check size={14} className="text-accent" />}
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-[#1C1F26] p-1.5">
                    <button onClick={() => void startMicrosoft()} className={menuItemClass}>
                      <UserPlus size={14} className="text-accent" /> Add Microsoft account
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
                    {activeAccount && (
                      <button
                        onClick={() => void signOut()}
                        className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[#F87171] transition-colors hover:bg-[#F87171]/10"
                      >
                        <LogOut size={14} /> Sign out
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="relative">
            <IconButton onClick={() => setMenuOpen((value) => !value)} aria-label="More options" className="h-9 w-9 rounded-xl">
              <MoreVertical size={16} />
            </IconButton>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-11 z-50 w-56 overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B] p-1.5 animate-slide-up">
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      onCreate()
                    }}
                    className={menuItemClass}
                  >
                    <Plus size={14} /> Create instance
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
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
                      setMenuOpen(false)
                      navigate({ page: 'settings' })
                    }}
                    className={menuItemClass}
                  >
                    <Settings size={14} /> Settings
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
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
                      setMenuOpen(false)
                      void window.api.app.openPath('data')
                    }}
                    className={menuItemClass}
                  >
                    <Boxes size={14} /> Open data folder
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      setAboutOpen(true)
                    }}
                    className={menuItemClass}
                  >
                    <Info size={14} /> About
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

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
          <div className="rounded-xl border border-[#242832] bg-[#12151B] p-4">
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
