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

  return (
    <>
      <div className="z-30 shrink-0 border-b border-white/[0.06] bg-ink-900/70 backdrop-blur-md">
        <div className="flex h-11 items-center gap-2 px-3">
          {/* Global search is a command palette: instances, settings and projects. */}
          <button
            onClick={() => togglePalette(true)}
            className="group flex h-7 w-full max-w-[360px] items-center gap-2 rounded-md border border-white/[0.07] bg-ink-850 px-2.5 text-left text-[11.5px] text-neutral-500 transition-colors hover:border-white/15 hover:text-neutral-300"
            aria-label="Open search and commands"
          >
            <Search size={12} className="shrink-0 text-neutral-600 group-hover:text-accent" />
            <span className="min-w-0 flex-1 truncate">Search instances, settings and projects</span>
            <span className="hidden shrink-0 items-center gap-0.5 sm:flex">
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
              className="relative flex h-7 items-center gap-1.5 overflow-hidden rounded-md px-2 text-[10.5px] font-medium text-neutral-400 transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              <ListChecks size={12} />
              Tasks
              {activeTasks > 0 && (
                <span className="rounded bg-accent/20 px-1 text-[9.5px] font-semibold text-accent">
                  {activeTasks}
                </span>
              )}
              <span
                className="absolute inset-x-0 bottom-0 h-0.5 bg-accent/70 transition-[width] duration-300"
                style={{ width: `${taskPercent}%` }}
              />
            </button>
          )}

          {updateReady && (
            <button
              onClick={() => navigate({ page: 'settings', section: 'updates' })}
              className="hidden h-7 items-center gap-1.5 rounded-md px-2 text-[10.5px] font-medium text-accent transition-colors hover:bg-accent/10 md:flex"
            >
              <Sparkles size={11} />
              {update.status === 'downloaded' ? 'Restart to install' : `v${update.version} available`}
            </button>
          )}

          <div className="relative">
            <button
              onClick={() => setAccountOpen((value) => !value)}
              className="flex h-7 items-center gap-1.5 rounded-md px-1 pr-2 transition-colors hover:bg-white/[0.05]"
            >
              <SkinFace
                texture={activeAccount ? faces[activeAccount.id] : undefined}
                size={22}
                label={activeAccount?.username}
                className="rounded bg-ink-800"
              />
              <span
                className="max-w-[140px] truncate text-[11px] font-medium text-neutral-300"
                title={activeAccount?.username ?? 'Add account'}
              >
                {activeAccount?.username ?? 'Add account'}
              </span>
              {activeAccount?.needsReauth && <span title="Sign in again" className="h-1 w-1 shrink-0 rounded-full bg-amber-400" />}
              <ChevronDown size={11} className="text-neutral-600" />
            </button>

            {accountOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                <div className="absolute right-0 top-9 z-50 w-[280px] overflow-hidden rounded-lg border border-white/10 bg-ink-850 shadow-2xl animate-slide-up">
                  <div className="border-b border-white/[0.06] px-3 py-2">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-neutral-600">Accounts</p>
                  </div>
                  <div className="max-h-64 overflow-y-auto py-1">
                    {accounts.length === 0 && (
                      <p className="px-3 py-4 text-center text-[10.5px] text-neutral-500">No accounts yet</p>
                    )}
                    {accounts.map((account) => (
                      <button
                        key={account.id}
                        onClick={() => void switchAccount(account.id)}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
                      >
                        <SkinFace
                          texture={faces[account.id]}
                          size={24}
                          label={account.username}
                          className="rounded bg-ink-800"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-neutral-200">
                            {account.username}
                            {account.type === 'offline' && <Badge color="yellow">Offline</Badge>}
                            {account.needsReauth && <Badge color="red">Sign in again</Badge>}
                          </span>
                          <span className="text-[9.5px] text-neutral-600">
                            {account.type === 'microsoft'
                              ? account.needsReauth
                                ? 'Session expired — sign in again'
                                : 'Microsoft account'
                              : 'Offline account'}
                          </span>
                        </span>
                        {activeAccount?.id === account.id && <Check size={12} className="text-accent" />}
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-white/[0.06] p-1">
                    <button
                      onClick={() => void startMicrosoft()}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                    >
                      <UserPlus size={13} className="text-accent" /> Add Microsoft account
                    </button>
                    <button
                      onClick={() => {
                        setAccountOpen(false)
                        setOfflineOpen(true)
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                    >
                      <Users size={13} /> Add offline account
                    </button>
                    <button
                      onClick={() => {
                        setAccountOpen(false)
                        navigate({ page: 'settings', section: 'accounts' })
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                    >
                      <Settings size={13} /> Manage accounts
                    </button>
                    {activeAccount && (
                      <button
                        onClick={() => void signOut()}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-red-400 hover:bg-red-500/5"
                      >
                        <LogOut size={13} /> Sign out
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="relative">
            <IconButton onClick={() => setMenuOpen((value) => !value)} aria-label="More options" className="h-7 w-7">
              <MoreVertical size={15} />
            </IconButton>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-8 z-50 w-52 overflow-hidden rounded-lg border border-white/10 bg-ink-850 p-1 shadow-2xl animate-slide-up">
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      onCreate()
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <Plus size={13} /> Create instance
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
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <ExternalLink size={13} /> Import instance
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      navigate({ page: 'settings' })
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <Settings size={13} /> Settings
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      void window.api.updater.check().then((state) => {
                        toast(state.status === 'available' ? 'success' : 'info', state.message ?? `Updates: ${state.status}`)
                      })
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <RefreshCw size={13} /> Check for updates
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      void window.api.app.openPath('data')
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <Boxes size={13} /> Open data folder
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      setAboutOpen(true)
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <Info size={13} /> About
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
          <p className="text-[11.5px] leading-relaxed text-neutral-400">
            Offline mode launches the game without a Microsoft account. It only works on servers with
            <code className="mx-1 rounded bg-white/[0.06] px-1 py-0.5">online-mode=false</code>.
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
        <div className="space-y-4 text-[11.5px] leading-relaxed text-neutral-400">
          <p>This build has no Azure application ID, so Microsoft sign-in is unavailable. Offline accounts still work.</p>
          <p className="text-[10.5px] text-neutral-500">
            Maintainers only: paste the public client ID into{' '}
            <span className="font-mono text-neutral-300">src/shared/msClientId.ts</span> and rebuild.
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
              <ExternalLink size={12} /> Maintainer setup guide
            </Button>
            <Button variant="ghost" onClick={() => setSetupOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={aboutOpen} onClose={() => setAboutOpen(false)} title="About Unknow Launcher" size="sm">
        <div className="space-y-3 text-[11.5px] text-neutral-400">
          <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
            <p className="text-[14px] font-semibold text-white">Unknow Launcher</p>
            <p className="mt-0.5 text-[10.5px] text-neutral-500">Version {version} · Electron + React</p>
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
              GitHub <ExternalLink size={11} />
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
