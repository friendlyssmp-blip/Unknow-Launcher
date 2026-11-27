import { useEffect, useRef, useState } from 'react'
import {
  Boxes,
  Check,
  ChevronDown,
  Compass,
  ExternalLink,
  Info,
  LogOut,
  MoreVertical,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shirt,
  Sparkles,
  UserPlus,
  Users
} from 'lucide-react'
import { useApp, type Page } from '../store'
import { Badge, Button, Field, IconButton, Kbd, Modal, Spinner, TextInput } from './ui'
import { cn, skinHead, timeAgo } from '../lib/utils'
import type { DeviceCodeInfo } from '@shared/types'

const TABS: { page: Page; label: string; icon: React.ReactNode }[] = [
  { page: 'instances', label: 'My Instances', icon: <Boxes size={14} /> },
  { page: 'discover', label: 'Discover', icon: <Compass size={14} /> },
  { page: 'browse', label: 'Browse', icon: <Search size={14} /> },
  { page: 'servers', label: 'Servers', icon: <Server size={14} /> },
  { page: 'skins', label: 'Skins', icon: <Shirt size={14} /> }
]

export function TopBar({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const { route, navigate, activeAccount, accounts, refreshAccounts, update, toast } = useApp()
  const [search, setSearch] = useState('')
  const [accountOpen, setAccountOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [offlineName, setOfflineName] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [version, setVersion] = useState('0.1.0')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const unsubscribe = window.api.accounts.onDeviceCode((info) => setDeviceCode(info))
    void window.api.app.info().then((info) => setVersion(info.version))
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => {
      unsubscribe()
      window.removeEventListener('keydown', handler)
    }
  }, [])

  const submitSearch = (): void => {
    navigate({ page: 'browse', query: search.trim() })
    setSearch('')
  }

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

  return (
    <>
      <div className="z-30 shrink-0 border-b border-white/5 bg-ink-900">
        <div className="flex h-14 items-center gap-3 px-5">
          <div className="relative w-full max-w-[520px]">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitSearch()
              }}
              placeholder="Search for Minecraft projects..."
              className="h-9 w-full rounded-lg border border-white/5 bg-ink-800 pl-9 pr-16 text-[12.5px] text-neutral-200 placeholder:text-neutral-600 transition-colors focus:border-accent/50 focus:bg-ink-750"
            />
            <div className="pointer-events-none absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
              <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </div>
          </div>

          <div className="flex-1" />

          {update.status === 'available' && (
            <button
              onClick={() => navigate({ page: 'settings', section: 'updates' })}
              className="hidden items-center gap-1.5 rounded-lg border border-accent/25 bg-accent-soft px-3 py-1.5 text-[11px] font-medium text-accent md:flex"
            >
              <Sparkles size={12} /> v{update.version} available
            </button>
          )}

          <button
            onClick={() => navigate({ page: 'settings', section: 'updates' })}
            className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] text-neutral-400 transition-colors hover:bg-white/5 hover:text-white lg:flex"
          >
            <RefreshCw size={12} /> Updates
          </button>

          <div className="relative">
            <button
              onClick={() => setAccountOpen((value) => !value)}
              className="flex h-9 items-center gap-2 rounded-lg border border-white/5 bg-ink-800 pl-1 pr-2.5 transition-colors hover:border-white/10 hover:bg-ink-750"
            >
              {skinHead(activeAccount?.uuid, 32) ? (
                <img src={skinHead(activeAccount?.uuid, 32)} alt="" className="h-7 w-7 rounded-md bg-ink-700" />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-ink-700 text-[10px] font-bold text-neutral-400">
                  {activeAccount?.username?.slice(0, 2).toUpperCase() ?? '?'}
                </span>
              )}
              <span className="max-w-[110px] truncate text-[12px] font-medium text-neutral-200">
                {activeAccount?.username ?? 'Add account'}
              </span>
              <ChevronDown size={13} className="text-neutral-500" />
            </button>

            {accountOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                <div className="absolute right-0 top-11 z-50 w-[300px] overflow-hidden rounded-xl border border-white/10 bg-ink-800 shadow-2xl animate-slide-up">
                  <div className="border-b border-white/5 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Accounts</p>
                  </div>
                  <div className="max-h-64 overflow-y-auto py-1">
                    {accounts.length === 0 && (
                      <p className="px-3 py-4 text-center text-[11px] text-neutral-500">No accounts yet</p>
                    )}
                    {accounts.map((account) => (
                      <button
                        key={account.id}
                        onClick={() => void switchAccount(account.id)}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-white/5"
                      >
                        {skinHead(account.uuid, 28) ? (
                          <img src={skinHead(account.uuid, 28)} alt="" className="h-7 w-7 rounded-md bg-ink-700" />
                        ) : (
                          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-ink-700 text-[10px] font-bold">
                            {account.username.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[12px] font-medium text-neutral-200">
                            {account.username}
                            {account.type === 'offline' && <Badge color="yellow">Offline</Badge>}
                          </span>
                          <span className="text-[10px] text-neutral-500">
                            {account.type === 'microsoft' ? 'Microsoft account' : 'Offline account'}
                          </span>
                        </span>
                        {activeAccount?.id === account.id && <Check size={14} className="text-accent" />}
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-white/5 p-1">
                    <button
                      onClick={() => void startMicrosoft()}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                    >
                      <UserPlus size={14} className="text-accent" /> Add Microsoft account
                    </button>
                    <button
                      onClick={() => {
                        setAccountOpen(false)
                        setOfflineOpen(true)
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                    >
                      <Users size={14} /> Add offline account
                    </button>
                    <button
                      onClick={() => {
                        setAccountOpen(false)
                        navigate({ page: 'settings', section: 'accounts' })
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                    >
                      <Settings size={14} /> Manage accounts
                    </button>
                    {activeAccount && (
                      <button
                        onClick={() => void signOut()}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-red-400 hover:bg-red-500/5"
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
            <IconButton onClick={() => setMenuOpen((value) => !value)} aria-label="More options">
              <MoreVertical size={17} />
            </IconButton>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-10 z-50 w-56 overflow-hidden rounded-xl border border-white/10 bg-ink-800 p-1 shadow-2xl animate-slide-up">
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      onCreate()
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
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
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                  >
                    <ExternalLink size={14} /> Import instance
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      navigate({ page: 'settings' })
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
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
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                  >
                    <RefreshCw size={14} /> Check for updates
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      void window.api.app.openPath('data')
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                  >
                    <Boxes size={14} /> Open data folder
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false)
                      setAboutOpen(true)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-neutral-300 hover:bg-white/5"
                  >
                    <Info size={14} /> About
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex h-10 items-center gap-1 px-4">
          {TABS.map((tab) => {
            const active = route.page === tab.page || (route.page === 'instance' && tab.page === 'instances')
            return (
              <button
                key={tab.page}
                onClick={() => navigate({ page: tab.page })}
                className={cn(
                  'relative flex h-9 items-center gap-2 rounded-lg px-3 text-[12px] font-medium transition-colors',
                  active ? 'text-white' : 'text-neutral-500 hover:text-neutral-200'
                )}
              >
                <span className={active ? 'text-accent' : ''}>{tab.icon}</span>
                {tab.label}
                {active && <span className="absolute inset-x-2 -bottom-[1px] h-[2px] rounded-t bg-accent" />}
              </button>
            )
          })}
        </div>
      </div>

      <Modal
        open={signingIn}
        onClose={() => {
          if (!deviceCode) setSigningIn(false)
        }}
        title="Sign in with Microsoft"
        subtitle="A browser window will open. Enter the code below to continue."
        size="sm"
      >
        {deviceCode ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-accent/20 bg-accent-soft p-4 text-center">
              <p className="text-[10px] uppercase tracking-widest text-neutral-500">Your code</p>
              <p className="mt-1 font-mono text-2xl font-bold tracking-[0.15em] text-white">{deviceCode.userCode}</p>
              <p className="mt-1.5 text-[11px] text-neutral-500">Expires in about {Math.round(deviceCode.expiresIn / 60)} minutes</p>
            </div>
            <Button
              variant="primary"
              className="w-full"
              onClick={() =>
                void window.api.app
                  .openExternal(`${deviceCode.verificationUri}?otc=${encodeURIComponent(deviceCode.userCode)}`)
                  .then(() => toast('info', 'Opened the Microsoft login page with your code filled in.'))
              }
            >
              <ExternalLink size={14} /> Open login page
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() =>
                void navigator.clipboard.writeText(deviceCode.userCode).then(() => toast('success', 'Code copied'))
              }
            >
              Copy code
            </Button>
            <p className="flex items-center gap-2 text-[11px] text-neutral-500">
              <Spinner size={12} className="text-accent" /> Waiting for you to finish signing in...
            </p>
            <Button variant="ghost" className="w-full" onClick={() => void cancelSignIn()}>
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center py-8">
            <Spinner size={24} className="text-accent" />
            <p className="mt-3 text-xs text-neutral-400">Requesting a sign-in code from Microsoft...</p>
          </div>
        )}
      </Modal>

      <Modal open={offlineOpen} onClose={() => setOfflineOpen(false)} title="Add offline account" size="sm">
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-neutral-400">
            Offline mode launches the game without a Microsoft account. It only works on servers with
            <code className="mx-1 rounded bg-white/5 px-1 py-0.5">online-mode=false</code>.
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

      <Modal open={setupOpen} onClose={() => setSetupOpen(false)} title="Microsoft login is not set up yet" size="sm">
        <div className="space-y-4 text-xs leading-relaxed text-neutral-400">
          <p>
            Signing in needs a public Azure application ID in <span className="font-mono text-neutral-200">MS_CLIENT_ID</span>.
            Offline accounts keep working without it.
          </p>
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              onClick={() =>
                void window.api.app.openExternal(
                  'https://github.com/friendlyssmp-blip/Unknow-Launcher#microsoft-login-setup-ms_client_id'
                )
              }
            >
              <ExternalLink size={13} /> Open setup guide
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void window.api.app.openExternal(
                  'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade'
                )
              }
            >
              <ExternalLink size={13} /> Open Azure Portal
            </Button>
            <Button variant="ghost" onClick={() => setSetupOpen(false)}>
              Not now
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={aboutOpen} onClose={() => setAboutOpen(false)} title="About Unknow Launcher" size="sm">
        <div className="space-y-3 text-xs text-neutral-400">
          <div className="rounded-xl border border-white/5 bg-ink-800 p-4">
            <p className="text-lg font-bold text-white">Unknow Launcher</p>
            <p className="mt-0.5 text-[11px] text-neutral-500">Version {version} · Built with Electron + React</p>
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
