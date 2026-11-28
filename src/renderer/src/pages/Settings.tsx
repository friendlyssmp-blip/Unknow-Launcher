import { useEffect, useState } from 'react'
import {
  Boxes,
  Cpu,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  Info,
  Lock,
  Monitor,
  Palette,
  RefreshCw,
  Server,
  Settings as SettingsIcon,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  User,
  Wrench
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Field, Modal, ProgressBar, Segmented, Select, Spinner, TextInput, Toggle } from '../components/ui'
import { MicrosoftSignInModal } from '../components/MicrosoftSignInModal'
import { SkinFace } from '../components/SkinFace'
import { cn, formatBytes, simpleMarkdown } from '../lib/utils'
import brandIcon from '../assets/brand/icon.png'
import type { AppInfo, DeviceCodeInfo, JavaInfo } from '@shared/types'

type Section =
  | 'general'
  | 'appearance'
  | 'java'
  | 'game'
  | 'downloads'
  | 'instances'
  | 'accounts'
  | 'network'
  | 'privacy'
  | 'advanced'
  | 'updates'
  | 'about'

const SECTIONS: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: 'general', label: 'General', icon: <SettingsIcon size={14} /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette size={14} /> },
  { id: 'java', label: 'Java & memory', icon: <Cpu size={14} /> },
  { id: 'game', label: 'Game defaults', icon: <Gauge size={14} /> },
  { id: 'downloads', label: 'Downloads', icon: <Download size={14} /> },
  { id: 'instances', label: 'Instances', icon: <Boxes size={14} /> },
  { id: 'accounts', label: 'Accounts', icon: <User size={14} /> },
  { id: 'network', label: 'Network', icon: <Globe size={14} /> },
  { id: 'privacy', label: 'Privacy', icon: <Shield size={14} /> },
  { id: 'advanced', label: 'Advanced', icon: <Wrench size={14} /> },
  { id: 'updates', label: 'Updates', icon: <RefreshCw size={14} /> },
  { id: 'about', label: 'About', icon: <Info size={14} /> }
]

function Row({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.04] py-3 last:border-0">
      <div className="min-w-[180px] flex-1">
        <p className="text-[12px] font-medium text-neutral-200">{title}</p>
        {description && <p className="mt-0.5 text-[10.5px] leading-relaxed text-neutral-500">{description}</p>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="mb-4 rounded-xl border border-white/5 bg-ink-800/70 p-4">
      <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-neutral-400">{title}</h3>
      {children}
    </section>
  )
}

export function SettingsPage(): React.JSX.Element {
  const { settings, setSettings, route, accounts, activeAccount, faces, refreshAccounts, toast, update } = useApp()
  const [section, setSection] = useState<Section>((route.section as Section) || 'general')
  const [javaList, setJavaList] = useState<JavaInfo[]>([])
  const [detecting, setDetecting] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [offlineName, setOfflineName] = useState('')
  const [offlineOpen, setOfflineOpen] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [msConfigured, setMsConfigured] = useState<boolean | null>(null)
  const [msSetupOpen, setMsSetupOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    if (route.section) setSection(route.section as Section)
  }, [route.section])

  useEffect(() => {
    window.api.app.info().then(setInfo)
    window.api.accounts
      .hasMicrosoftConfig()
      .then(setMsConfigured)
      .catch(() => setMsConfigured(false))
    const unsubscribe = window.api.accounts.onDeviceCode(setDeviceCode)
    return unsubscribe
  }, [])

  useEffect(() => {
    if (section === 'java' && javaList.length === 0) void detectJava()
  }, [section])

  if (!settings) {
    return <div className="p-6 text-xs text-neutral-500">Loading settings...</div>
  }

  // Cache-busted hourly so an updated YouTube avatar appears after a refresh or relaunch.
  const avatarUrl = `https://unavatar.io/youtube/@MoustachePetit?v=${new Date().toISOString().slice(0, 13)}`

  const patch = (value: Partial<typeof settings>): void => {
    void setSettings(value)
  }

  const detectJava = async (): Promise<void> => {
    setDetecting(true)
    try {
      setJavaList(await window.api.java.detect())
    } finally {
      setDetecting(false)
    }
  }

  const downloadJava = async (major: number): Promise<void> => {
    setDownloading(true)
    try {
      const java = await window.api.java.download(major)
      setJavaList((current) => [java, ...current])
      patch({ javaPath: java.path })
      toast('success', `Java ${java.version} downloaded`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Java download failed')
    } finally {
      setDownloading(false)
    }
  }

  const pickFolder = async (key: 'instancesDir' | 'cacheDir'): Promise<void> => {
    const dir = await window.api.app.pickDirectory()
    if (!dir) return
    patch({ [key]: dir } as never)
    toast('info', 'Restart the launcher to apply the new location.')
  }

  const addMicrosoft = async (): Promise<void> => {
    if (msConfigured === false) {
      setMsSetupOpen(true)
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
      toast('error', error instanceof Error ? error.message : 'Could not add account')
    }
  }

  return (
    <div className="flex min-h-full">
      <aside className="w-[196px] shrink-0 border-r border-white/5 px-2 py-5">
        <h1 className="mb-3 px-2 text-[15px] font-semibold text-white">Settings</h1>
        <nav className="space-y-0.5">
          {SECTIONS.map((entry) => (
            <button
              key={entry.id}
              onClick={() => setSection(entry.id)}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors',
                section === entry.id ? 'bg-white/[0.06] text-white' : 'text-neutral-500 hover:bg-white/[0.03] hover:text-neutral-200'
              )}
            >
              <span className={section === entry.id ? 'text-accent' : ''}>{entry.icon}</span>
              {entry.label}
              {entry.id === 'updates' && (update.status === 'available' || update.status === 'downloaded') && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" />
              )}
            </button>
          ))}
        </nav>
      </aside>

      <div className="min-w-0 flex-1 px-6 py-5">
        {section === 'general' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">General</h2>
            <p className="mb-4 text-xs text-neutral-500">Launcher behavior and startup options.</p>
            <Panel title="Launcher">
              <Row title="Language" description="English is the only supported language.">
                <Badge>English</Badge>
              </Row>
              <Row title="After launching the game" description="What should the launcher do once Minecraft starts?">
                <Select value={settings.afterLaunch} onChange={(event) => patch({ afterLaunch: event.target.value as typeof settings.afterLaunch })} className="h-8 w-[150px] text-[11px]">
                  <option value="keep">Keep open</option>
                  <option value="minimize">Minimize</option>
                  <option value="close">Close to tray</option>
                </Select>
              </Row>
              <Row title="Start with Windows" description="Open the launcher when you sign in.">
                <Toggle checked={settings.startWithWindows} onChange={(value) => patch({ startWithWindows: value })} />
              </Row>
              <Row title="Close to tray" description="Keep downloads running when the window closes.">
                <Toggle checked={settings.closeToTray} onChange={(value) => patch({ closeToTray: value })} />
              </Row>
            </Panel>
          </>
        )}

        {section === 'appearance' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Appearance</h2>
            <p className="mb-4 text-xs text-neutral-500">Make the launcher yours.</p>
            <Panel title="Accent color">
              <div className="flex flex-wrap gap-2 py-2">
                {['#f16436', '#ef4444', '#f59e0b', '#22c55e', '#0ea5e9', '#8b5cf6', '#ec4899'].map((color) => (
                  <button
                    key={color}
                    onClick={() => patch({ accent: color })}
                    className={cn('h-8 w-8 rounded-lg border-2 transition-transform hover:scale-105', settings.accent === color ? 'border-white' : 'border-transparent')}
                    style={{ background: color }}
                    aria-label={color}
                  />
                ))}
                <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 px-2 text-[10px] text-neutral-400">
                  Custom
                  <input
                    type="color"
                    value={settings.accent}
                    onChange={(event) => patch({ accent: event.target.value })}
                    className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </div>
            </Panel>
            <Panel title="Theme">
              <Row title="Theme variant" description="Dark is the default CurseForge-inspired palette.">
                <Select value={settings.theme} onChange={(event) => patch({ theme: event.target.value as typeof settings.theme })} className="h-8 w-[140px] text-[11px]">
                  <option value="dark">Dark</option>
                  <option value="midnight">Midnight</option>
                  <option value="graphite">Graphite</option>
                </Select>
              </Row>
              <Row title="Compact mode" description="Use smaller cards and denser tables.">
                <Toggle checked={settings.compact} onChange={(value) => patch({ compact: value })} />
              </Row>
              <Row title="Animations" description="Hover and page transitions.">
                <Toggle checked={settings.animations} onChange={(value) => patch({ animations: value })} />
              </Row>
            </Panel>
            <Panel title="Animated banners">
              <Row
                title="GIF and WebP images"
                description="Instance and group banners can animate. Paused shows the first frame and saves GPU time."
              >
                <Segmented
                  size="sm"
                  value={settings.animationMode}
                  onChange={(value) => patch({ animationMode: value })}
                  options={[
                    { value: 'full', label: 'Play' },
                    { value: 'reduced', label: 'On hover' },
                    { value: 'paused', label: 'Paused' }
                  ]}
                />
              </Row>
              <p className="pt-2 text-[10px] leading-relaxed text-neutral-600">
                Animated images also pause while the launcher window is in the background. Window, taskbar and
                installer icons are always static PNG/ICO files.
              </p>
            </Panel>
          </>
        )}

        {section === 'java' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Java & memory</h2>
            <p className="mb-4 text-xs text-neutral-500">
              The launcher picks the Java version each Minecraft version needs and installs Temurin automatically.
              Instances can override both the runtime and the memory from their own settings.
            </p>
            <Panel title="Memory">
              <Row
                title="Use RAM recommended by the launcher"
                description="Picks a safe heap from your system memory and this profile's mod count, without starving Windows."
              >
                <Toggle checked={settings.useRecommendedRam} onChange={(value) => patch({ useRecommendedRam: value })} />
              </Row>
              <div className={settings.useRecommendedRam ? 'pointer-events-none opacity-50' : ''}>
                <Row title="Minimum RAM" description={`${settings.ramMinMb} MB`}>
                  <input type="range" min={512} max={8192} step={512} value={settings.ramMinMb} onChange={(event) => patch({ ramMinMb: Number(event.target.value) })} className="w-56 accent-[rgb(var(--accent))]" />
                </Row>
                <Row title="Maximum RAM" description={`${settings.ramMaxMb} MB`}>
                  <input type="range" min={1024} max={32768} step={512} value={settings.ramMaxMb} onChange={(event) => patch({ ramMaxMb: Number(event.target.value) })} className="w-56 accent-[rgb(var(--accent))]" />
                </Row>
              </div>
              <p className="pt-2 text-[10px] text-neutral-600">
                Per-instance overrides live in Instance settings → Java & memory.
              </p>
            </Panel>
            <Panel title="Default runtime">
              <div className="flex flex-wrap items-center gap-2 py-3">
                <Button variant="secondary" size="sm" onClick={() => void detectJava()} disabled={detecting}>
                  {detecting ? <Spinner size={12} /> : <RefreshCw size={12} />} Detect Java
                </Button>
                {[8, 17, 21].map((major) => (
                  <Button key={major} variant="secondary" size="sm" onClick={() => void downloadJava(major)} disabled={downloading}>
                    {downloading ? <Spinner size={11} /> : <Download size={11} />} Java {major}
                  </Button>
                ))}
              </div>
              <div className="max-h-60 space-y-1 overflow-y-auto">
                {javaList.map((java) => (
                  <button
                    key={java.path}
                    onClick={() => patch({ javaPath: java.path })}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left',
                      settings.javaPath === java.path ? 'border-accent/40 bg-accent/[0.05]' : 'border-white/5 hover:bg-white/5'
                    )}
                  >
                    <Badge color="accent">Java {java.major}</Badge>
                    <span className="min-w-0 flex-1 truncate text-[10.5px] text-neutral-400">{java.path}</span>
                    <span className="text-[9px] uppercase text-neutral-600">{java.vendor?.slice(0, 26)}</span>
                  </button>
                ))}
                {!javaList.length && <p className="py-3 text-[11px] text-neutral-500">No Java runtimes detected yet.</p>}
              </div>
              <Row title="Custom Java path" description="Overrides detection for every instance without its own path.">
                <button
                  onClick={async () => {
                    const file = await window.api.app.pickFile([{ name: 'Java executable', extensions: ['exe'] }])
                    if (file) patch({ javaPath: file })
                  }}
                  className="max-w-[240px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white"
                >
                  {settings.javaPath ?? 'Automatic'}
                </button>
                {settings.javaPath && (
                  <Button variant="ghost" size="xs" onClick={() => patch({ javaPath: null })}>Clear</Button>
                )}
              </Row>
              <Row title="Default JVM arguments" description="Applied to instances that use the default arguments.">
                <TextInput value={settings.defaultJvmArgs} onChange={(event) => patch({ defaultJvmArgs: event.target.value })} className="h-8 w-[280px] text-[11px]" />
              </Row>
            </Panel>
          </>
        )}

        {section === 'game' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Game defaults</h2>
            <p className="mb-4 text-xs text-neutral-500">Applied to new instances. Existing instances keep their own settings.</p>
            <Panel title="Window">
              <div className="grid gap-3 py-3 sm:grid-cols-2">
                <Field label="Width"><TextInput type="number" value={settings.resolutionWidth} onChange={(event) => patch({ resolutionWidth: Number(event.target.value) || 854 })} /></Field>
                <Field label="Height"><TextInput type="number" value={settings.resolutionHeight} onChange={(event) => patch({ resolutionHeight: Number(event.target.value) || 480 })} /></Field>
              </div>
              <Row title="Fullscreen by default" description="Launch new instances in fullscreen.">
                <Toggle checked={settings.fullscreen} onChange={(value) => patch({ fullscreen: value })} />
              </Row>
            </Panel>
          </>
        )}

        {section === 'downloads' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Downloads</h2>
            <p className="mb-4 text-xs text-neutral-500">Tune transfer concurrency and manage the cache.</p>
            <Panel title="Transfers">
              <Row
                title="Parallel downloads"
                description="How many files can download at once. Higher values use more bandwidth."
              >
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={settings.parallelDownloads}
                  onChange={(event) => patch({ parallelDownloads: Number(event.target.value) })}
                  className="w-44 accent-[rgb(var(--accent))]"
                  aria-label="Parallel downloads"
                />
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={settings.parallelDownloads}
                  onChange={(event) =>
                    patch({ parallelDownloads: Math.min(10, Math.max(1, Math.round(Number(event.target.value)))) })
                  }
                  className="h-8 w-14 rounded-lg border border-ink-600 bg-ink-800 px-2 text-center text-[11.5px] text-neutral-200 focus:border-accent/60"
                  aria-label="Parallel downloads value"
                />
              </Row>
              <p className="pb-1 pt-2 text-[10px] leading-relaxed text-neutral-600">
                Mods, resource packs and modpack files share this queue. Game files, libraries and Java runtimes keep
                their own higher limit so first launches stay fast.
              </p>
              <Row title="Cache location" description="API responses, version manifests and temporary files.">
                <button onClick={() => void pickFolder('cacheDir')} className="max-w-[260px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white">
                  {settings.cacheDir ?? 'Default (AppData)'}
                </button>
              </Row>
              <Row title="Clear cache" description="Remove cached manifests, news and temporary downloads.">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.clearCache().then(() => toast('success', 'Cache cleared'))}>
                  <Trash2 size={12} /> Clear cache
                </Button>
              </Row>
            </Panel>
          </>
        )}

        {section === 'instances' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Instances</h2>
            <p className="mb-4 text-xs text-neutral-500">Where instance folders live on disk.</p>
            <Panel title="Storage">
              <Row title="Instances folder" description="New instances are created here. Existing folders are not moved.">
                <button onClick={() => void pickFolder('instancesDir')} className="max-w-[280px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white">
                  {settings.instancesDir ?? 'Default (AppData)'}
                </button>
                {settings.instancesDir && <Button variant="ghost" size="xs" onClick={() => patch({ instancesDir: null })}>Reset</Button>}
              </Row>
              <Row title="Open instance folder" description="Reveal the current instance directory.">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('instances')}>Open</Button>
              </Row>
            </Panel>
            {info && (
              <Panel title="Disk paths">
                <div className="space-y-1.5 py-2 text-[10.5px] text-neutral-500">
                  {Object.entries(info.paths).map(([key, value]) => (
                    <div key={key} className="flex items-center gap-2">
                      <span className="w-20 capitalize text-neutral-600">{key}</span>
                      <span className="truncate text-neutral-400">{value}</span>
                    </div>
                  ))}
                </div>
              </Panel>
            )}
          </>
        )}

        {section === 'accounts' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Accounts</h2>
            <p className="mb-4 text-xs text-neutral-500">Microsoft accounts unlock online play and skins. Offline accounts work on LAN and offline servers.</p>
            {msConfigured === false && (
              <div className="mb-4 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-4">
                <p className="flex items-center gap-2 text-[12px] font-semibold text-amber-200">
                  <Shield size={13} /> Microsoft login is not set up
                </p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-neutral-400">
                  This build has no embedded Azure client ID, so Microsoft sign-in is unavailable. Offline accounts keep
                  working. Maintainers can set{' '}
                  <span className="font-mono text-neutral-300">DEFAULT_MS_CLIENT_ID</span> in{' '}
                  <span className="font-mono text-neutral-300">src/shared/msClientId.ts</span>.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setMsSetupOpen(true)}>
                    <ExternalLink size={11} /> Setup guide
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void window.api.app.openPath('data')}>
                    Open data folder
                  </Button>
                </div>
              </div>
            )}
            <Panel title="Signed in">
              <div className="space-y-1.5 py-2">
                {accounts.length === 0 && <p className="text-[11px] text-neutral-500">No accounts yet.</p>}
                {accounts.map((account) => (
                  <div key={account.id} className="flex items-center gap-2 rounded-lg border border-white/5 bg-ink-750 px-3 py-2">
                    <SkinFace texture={faces[account.id]} size={28} label={account.username} className="rounded bg-ink-700" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] text-neutral-200">{account.username}</p>
                      <p className="text-[9.5px] text-neutral-600">{account.type === 'microsoft' ? 'Microsoft' : 'Offline'}</p>
                    </div>
                    {activeAccount?.id === account.id ? <Badge color="accent">Active</Badge> : (
                      <Button variant="ghost" size="xs" onClick={() => void window.api.accounts.setActive(account.id).then(() => refreshAccounts())}>Use</Button>
                    )}
                    <Button variant="ghost" size="xs" onClick={() => void window.api.accounts.remove(account.id).then(() => refreshAccounts())} className="text-red-400">
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button variant="primary" size="sm" onClick={() => void addMicrosoft()}><User size={12} /> Add Microsoft account</Button>
                {msConfigured === false && <Badge color="yellow">Not configured</Badge>}
                <Button variant="secondary" size="sm" onClick={() => setOfflineOpen(true)}>Add offline account</Button>
              </div>
            </Panel>
            <Panel title="How sign-in works">
              <p className="py-1 text-[10.5px] leading-relaxed text-neutral-500">
                Sign-in uses Microsoft's device code flow with a public client, so no client secret is shipped. Your
                password never reaches the launcher; only the resulting tokens are stored locally in accounts.json.
              </p>
            </Panel>
          </>
        )}

        {section === 'network' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Network</h2>
            <p className="mb-4 text-xs text-neutral-500">Proxy and connectivity options.</p>
            <Panel title="Proxy">
              <Field label="HTTP proxy" hint="Format: http://host:port. Leave empty for a direct connection.">
                <TextInput value={settings.proxy} onChange={(event) => patch({ proxy: event.target.value })} placeholder="Direct connection" />
              </Field>
              <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-neutral-600">
                <Server size={11} /> CurseForge runs through a community proxy only. No API key is stored or sent by the launcher.
              </p>
            </Panel>
          </>
        )}

        {section === 'privacy' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Privacy</h2>
            <p className="mb-4 text-xs text-neutral-500">The launcher has no ads, analytics or third-party trackers.</p>
            <Panel title="Data">
              <Row title="No telemetry" description="The launcher has no analytics, ads or crash uploads.">
                <Badge color="green">Off by design</Badge>
              </Row>
              <Row title="Stored data" description="Accounts, instances metadata, logs and caches stay on this PC.">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('data')}><Lock size={12} /> Open data folder</Button>
              </Row>
            </Panel>
          </>
        )}

        {section === 'advanced' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Advanced</h2>
            <p className="mb-4 text-xs text-neutral-500">Debugging and maintenance.</p>
            <Panel title="Diagnostics">
              <Row title="Debug logging" description="Writes verbose logs to launcher.log.">
                <Toggle checked={settings.debugLogging} onChange={(value) => patch({ debugLogging: value })} />
              </Row>
              <Row title="Open logs" description="Main process log file.">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('logs')}>Open logs</Button>
              </Row>
            </Panel>
            <Panel title="Reset">
              <Row title="Reset launcher" description="Restores default settings and clears caches. Instances and worlds are kept.">
                <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}><Trash2 size={12} /> Reset and restart</Button>
              </Row>
            </Panel>
          </>
        )}

        {section === 'updates' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Updates</h2>
            <p className="mb-4 text-xs text-neutral-500">
              The launcher looks for updates on startup, on the interval below, and whenever you ask.
            </p>
            <Panel title="Launcher update">
              <div className="space-y-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  {update.status === 'checking' && <Spinner size={13} className="text-accent" />}
                  <Badge
                    color={
                      update.status === 'error'
                        ? 'red'
                        : update.status === 'available' || update.status === 'downloaded'
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {update.status === 'checking' ? 'checking' : update.status.replace('-', ' ')}
                  </Badge>
                  <span className="text-[11px] text-neutral-400">
                    Installed v{info?.version ?? update.currentVersion ?? '0.0.0'}
                    {update.status === 'available' && update.version ? ` · Available v${update.version}` : ''}
                  </span>
                </div>
                {update.status === 'checking' && <p className="text-[11px] text-neutral-400">Looking for updates…</p>}
                {update.status === 'not-available' && <p className="text-[11px] text-neutral-400">You're on the latest version.</p>}
                {update.status === 'available' && (
                  <p className="text-[11px] font-medium text-accent">Update available — v{update.version}</p>
                )}
                {update.message && <p className="text-[10.5px] text-neutral-500">{update.message}</p>}
                {update.status === 'downloading' && (
                  <div className="space-y-1">
                    <ProgressBar value={update.percent ?? 0} />
                    <p className="text-[10px] text-neutral-500">
                      {update.percent ?? 0}%
                      {update.total ? ` · ${formatBytes(update.transferred ?? 0)} of ${formatBytes(update.total)}` : ''}
                    </p>
                  </div>
                )}
                {update.status === 'downloaded' && (
                  <div className="space-y-1">
                    <ProgressBar value={100} color="green" />
                    <p className="text-[10px] text-neutral-500">Installing the update and restarting the launcher…</p>
                  </div>
                )}
                {(update.status === 'available' || update.status === 'downloaded') &&
                  (update.notes ? (
                    <div
                      className="markdown-body max-h-56 overflow-y-auto rounded-lg border border-white/5 bg-ink-900/70 p-3"
                      dangerouslySetInnerHTML={{ __html: simpleMarkdown(update.notes) }}
                    />
                  ) : (
                    <p className="text-[10.5px] text-neutral-500">No release notes for this version.</p>
                  ))}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void window.api.updater
                        .check()
                        .then((state) => toast('info', state.message ?? `Updates: ${state.status}`))
                        .catch((error) => toast('error', error instanceof Error ? error.message : 'Update check failed'))
                    }
                  >
                    <RefreshCw size={12} /> Check for updates
                  </Button>
                  {update.status === 'available' && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        void window.api.updater
                          .download()
                          .catch((error) => toast('error', error instanceof Error ? error.message : 'Update download failed'))
                      }
                    >
                      <Download size={12} /> Download &amp; install
                    </Button>
                  )}
                  {update.status === 'error' && (
                    <Button variant="secondary" size="sm" onClick={() => void window.api.updater.check()}>
                      Retry
                    </Button>
                  )}
                </div>
              </div>
            </Panel>
            <Panel title="Automatic updates">
              <Row title="Check for updates every" description="Background checks stay quiet and only flag a new version.">
                <Select
                  value={String(settings.updateIntervalMinutes)}
                  onChange={(event) => patch({ updateIntervalMinutes: Number(event.target.value) })}
                  className="h-8 w-[150px] text-[11px]"
                >
                  <option value="15">15 minutes</option>
                  <option value="30">30 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="180">3 hours</option>
                  <option value="0">Manual only</option>
                </Select>
              </Row>
              <Row
                title="Automatically download and install updates"
                description="Skips the prompt and restarts the launcher as soon as an update is ready."
              >
                <Toggle
                  checked={settings.autoInstallUpdates}
                  onChange={(value) => patch({ autoInstallUpdates: value })}
                />
              </Row>
            </Panel>
            <Panel title="Release channel">
              <p className="py-1 text-[10.5px] text-neutral-500">
                Stable builds from GitHub Releases (friendlyssmp-blip/Unknow-Launcher). Release notes come from each release.
              </p>
            </Panel>
          </>
        )}

        {section === 'about' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">About</h2>
            <p className="mb-4 text-xs text-neutral-500">Version and system information.</p>
            <Panel title="Unknow Launcher">
              <div className="flex items-center gap-3 py-2">
                <img src={brandIcon} alt="Unknow Launcher" className="h-14 w-14 rounded-xl object-cover" draggable={false} />
                <div>
                  <p className="text-base font-semibold text-white">Unknow Launcher</p>
                  <p className="text-[10.5px] text-neutral-500">Version {info?.version ?? '0.1.0'} · MIT License</p>
                  <p className="text-[10px] text-neutral-600">{info?.platform} · {info?.system.arch}</p>
                </div>
              </div>
              <div className="mt-2 grid gap-1 text-[10.5px] text-neutral-500">
                <span>CPU: {info?.system.cpu}</span>
                <span>Memory: {info ? formatBytes(info.system.totalMemMb * 1024 * 1024) : '—'}</span>
              </div>
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher')}>
                  GitHub <ExternalLink size={11} />
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')}>
                  Releases
                </Button>
              </div>
            </Panel>
            <Panel title="Credits">
              <div className="flex items-center gap-3 py-2">
                {avatarFailed ? (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-accent/30 bg-accent/15 text-sm font-bold text-accent">
                    A
                  </div>
                ) : (
                  <img
                    src={avatarUrl}
                    alt="Ande"
                    onError={() => setAvatarFailed(true)}
                    className="h-11 w-11 shrink-0 rounded-full border border-white/10 bg-ink-700 object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-neutral-100">Creator</p>
                  <button
                    onClick={() => void window.api.app.openExternal('https://www.youtube.com/@MoustachePetit')}
                    className="truncate text-[10.5px] text-neutral-500 transition-colors hover:text-accent"
                  >
                    @MoustachePetit
                  </button>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void window.api.app.openExternal('https://www.youtube.com/@MoustachePetit')}
                >
                  YouTube <ExternalLink size={11} />
                </Button>
              </div>
              <p className="mt-1 border-t border-white/[0.04] pt-2 text-[10.5px] leading-relaxed text-neutral-500">
                Launcher design and development by Ande (@MoustachePetit). Data from Mojang, CurseForge (via community
                proxy) and Modrinth. Built with Electron, React, Vite, TailwindCSS and electron-updater.
              </p>
            </Panel>
          </>
        )}
      </div>

      <Modal open={msSetupOpen} onClose={() => setMsSetupOpen(false)} title="Microsoft login is not configured" size="sm">
        <div className="space-y-3 text-[11px] leading-relaxed text-neutral-400">
          <p>
            This build has no public Azure application (client) ID, so Microsoft sign-in is unavailable. Offline accounts
            keep working.
          </p>
          <p className="text-neutral-500">
            Maintainers only: paste the ID into{' '}
            <span className="font-mono text-neutral-300">src/shared/msClientId.ts</span> and rebuild. Development builds
            may use <span className="font-mono text-neutral-300">MS_CLIENT_ID</span> in{' '}
            <span className="font-mono text-neutral-300">.env</span> instead.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => setMsSetupOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                void window.api.app.openExternal(
                  'https://github.com/friendlyssmp-blip/Unknow-Launcher#microsoft-login'
                )
              }
            >
              Open README <ExternalLink size={11} />
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={offlineOpen} onClose={() => setOfflineOpen(false)} title="Add offline account" size="sm">
        <div className="space-y-3">
          <Field label="Username" hint="3-16 characters.">
            <TextInput value={offlineName} onChange={(event) => setOfflineName(event.target.value)} placeholder="Steve" autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOfflineOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void addOffline()} disabled={offlineName.trim().length < 3}>Add</Button>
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

      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title="Reset launcher" size="sm">
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-neutral-400">
            This resets settings and clears caches, then restarts. Instances, worlds and accounts are kept.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setResetOpen(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void window.api.app.resetLauncher()}>Reset and restart</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
