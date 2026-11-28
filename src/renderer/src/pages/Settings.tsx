import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Boxes,
  Cpu,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  Info,
  Keyboard,
  Lock,
  Palette,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Settings as SettingsIcon,
  Shield,
  Trash2,
  User,
  Wrench,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Field, Kbd, Modal, ProgressBar, Segmented, Select, Spinner, TextInput, Toggle } from '../components/ui'
import { MicrosoftSignInModal } from '../components/MicrosoftSignInModal'
import { SkinFace } from '../components/SkinFace'
import { cn, formatBytes, simpleMarkdown } from '../lib/utils'
import { THEME_ORDER, THEME_PRESETS } from '../lib/theme'
import {
  SETTINGS_SECTIONS,
  groupSettingsMatches,
  searchSettings,
  type SettingsSectionId
} from '../lib/settingsIndex'
import brandIcon from '../assets/brand/icon.png'
import type { AppInfo, AppSettings, DeviceCodeInfo, JavaInfo } from '@shared/types'

type Section = SettingsSectionId

const SECTION_ICONS: Record<Section, React.ReactNode> = {
  general: <SettingsIcon size={14} />,
  appearance: <Palette size={14} />,
  java: <Cpu size={14} />,
  game: <Gauge size={14} />,
  downloads: <Download size={14} />,
  instances: <Boxes size={14} />,
  modtools: <Puzzle size={14} />,
  accounts: <User size={14} />,
  network: <Globe size={14} />,
  privacy: <Shield size={14} />,
  advanced: <Wrench size={14} />,
  updates: <RefreshCw size={14} />,
  about: <Info size={14} />,
  keybinds: <Keyboard size={14} />
}

const SHORTCUTS: { keys: string; label: string; id: string }[] = [
  { id: 'keybinds-palette', keys: 'Ctrl K', label: 'Open the command palette (instances, projects and actions)' },
  { id: 'keybinds-settings-search', keys: 'Ctrl F', label: 'Focus this search bar' },
  { id: 'keybinds-navigation', keys: 'Alt ←', label: 'Go back one page' },
  { id: 'keybinds-navigation', keys: 'Alt →', label: 'Go forward one page' },
  { id: 'keybinds-refresh', keys: 'F5', label: 'Refresh instances and page data' },
  { id: 'keybinds-refresh', keys: 'Esc', label: 'Close the open dialog or menu' },
  { id: 'keybinds-refresh', keys: '↑ ↓ Enter', label: 'Move through lists and confirm' }
]

function Row({
  id,
  title,
  description,
  children
}: {
  /** Ties this row to SETTINGS_OPTIONS so a search result can jump to it. */
  id?: string
  title: string
  description?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      data-setting-id={id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-b border-white/[0.04] py-3 last:border-0"
    >
      <div className="min-w-[180px] flex-1">
        <p className="text-[12px] font-medium text-neutral-200">{title}</p>
        {description && <p className="mt-0.5 text-[10.5px] leading-relaxed text-neutral-500">{description}</p>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

function Panel({ id, title, children }: { id?: string; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section data-setting-id={id} className="mb-4 rounded-xl border border-white/5 bg-ink-800/70 p-4">
      <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-neutral-400">{title}</h3>
      {children}
    </section>
  )
}

/** Highlights the typed term inside a result title or description. */
function Highlight({ text, query }: { text: string; query: string }): React.JSX.Element {
  const term = query.trim()
  if (!term) return <>{text}</>
  const index = text.toLowerCase().indexOf(term.toLowerCase())
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded bg-accent/20 px-0.5 text-accent">{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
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
  const [search, setSearch] = useState('')
  const [focusId, setFocusId] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const matches = useMemo(() => searchSettings(search), [search])
  const resultGroups = useMemo(() => groupSettingsMatches(matches), [matches])
  const searching = search.trim().length > 0

  useEffect(() => {
    if (route.section) setSection(route.section as Section)
    // A palette or search result carries the exact option to highlight.
    if (route.focus) setFocusId(route.focus)
  }, [route.section, route.focus])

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

  // Ctrl+F focuses the settings search, the same way Ctrl+K opens the palette.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // Scroll to and briefly highlight the option behind a search result.
  useEffect(() => {
    if (!focusId) return
    const timer = window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(`[data-setting-id="${focusId}"]`)
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' })
        target.classList.add('setting-flash')
        window.setTimeout(() => target.classList.remove('setting-flash'), 1900)
      }
      setFocusId(null)
    }, 90)
    return () => window.clearTimeout(timer)
  }, [focusId, section])

  const openOption = (target: Section, id?: string): void => {
    setSection(target)
    setSearch('')
    setFocusId(id ?? null)
  }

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
      <aside className="w-[220px] shrink-0 border-r border-white/5 px-2 py-5">
        <h1 className="mb-2 px-2 text-[15px] font-semibold text-white">Settings</h1>
        <div className="relative mb-3 px-1">
          <Search size={12} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setSearch('')
                searchRef.current?.blur()
              }
              if (event.key === 'Enter') {
                const first = matches[0]
                if (first) {
                  event.preventDefault()
                  openOption(first.option.section, first.option.id)
                }
              }
            }}
            placeholder="Search settings..."
            aria-label="Search settings"
            className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-7 text-[11.5px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
          />
          {searching ? (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white"
              aria-label="Clear settings search"
            >
              <X size={11} />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] text-neutral-600">
              Ctrl F
            </span>
          )}
        </div>
        <nav className="space-y-0.5">
          {SETTINGS_SECTIONS.map((entry) => (
            <button
              key={entry.id}
              onClick={() => {
                setSearch('')
                setSection(entry.id)
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors',
                !searching && section === entry.id
                  ? 'bg-white/[0.06] text-white'
                  : 'text-neutral-500 hover:bg-white/[0.03] hover:text-neutral-200'
              )}
            >
              <span className={!searching && section === entry.id ? 'text-accent' : ''}>{SECTION_ICONS[entry.id]}</span>
              {entry.label}
              {entry.id === 'updates' && (update.status === 'available' || update.status === 'downloaded') && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" />
              )}
            </button>
          ))}
        </nav>
      </aside>

      {searching && (
        <div className="min-w-0 flex-1 px-6 py-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-white">Search results</h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                {matches.length} option{matches.length === 1 ? '' : 's'} for “{search.trim()}”
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
              <X size={12} /> Clear
            </Button>
          </div>
          {matches.length === 0 ? (
            <div className="rounded-xl border border-white/5 bg-ink-800/70 p-6 text-center">
              <Search size={22} className="mx-auto text-neutral-700" />
              <p className="mt-2 text-[12.5px] font-medium text-neutral-300">No settings match “{search.trim()}”</p>
              <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">
                Try a simpler word, or jump to a category: RAM lives in Java &amp; memory, colors in Appearance, accounts
                in Accounts and shortcuts in Keybinds.
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {([
                  { label: 'Java & memory', section: 'java' },
                  { label: 'Appearance', section: 'appearance' },
                  { label: 'Accounts', section: 'accounts' },
                  { label: 'Keybinds', section: 'keybinds' }
                ] as { label: string; section: Section }[]).map((suggestion) => (
                  <button
                    key={suggestion.label}
                    onClick={() => openOption(suggestion.section)}
                    className="rounded-md border border-white/10 px-2 py-1 text-[10.5px] text-neutral-400 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    {suggestion.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {resultGroups.map((group) => (
                <section key={group.section.id}>
                  <p className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-neutral-500">
                    {SECTION_ICONS[group.section.id]} {group.section.label}
                    <span className="rounded bg-white/5 px-1 text-[9.5px] text-neutral-600">{group.matches.length}</span>
                  </p>
                  <div className="overflow-hidden rounded-xl border border-white/5 bg-ink-800/70">
                    {group.matches.map((match) => (
                      <button
                        key={match.option.id}
                        onClick={() => openOption(match.option.section, match.option.id)}
                        className="flex w-full items-start gap-2 border-b border-white/[0.04] px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-white/[0.03]"
                      >
                        <Search size={12} className="mt-0.5 shrink-0 text-neutral-600" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12px] font-medium text-neutral-200">
                            <Highlight text={match.option.title} query={search} />
                          </span>
                          {match.option.description && (
                            <span className="mt-0.5 block text-[10.5px] leading-relaxed text-neutral-500">
                              <Highlight text={match.option.description} query={search} />
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      <div className={cn('min-w-0 flex-1 px-6 py-5', searching && 'hidden')}>
        {section === 'general' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">General</h2>
            <p className="mb-4 text-xs text-neutral-500">Launcher behavior and startup options.</p>
            <Panel title="Launcher">
              <Row id="general-language" title="Language" description="English is the only supported language.">
                <Badge>English</Badge>
              </Row>
              <Row
                id="general-after-launch"
                title="After launching the game"
                description="What should the launcher do once Minecraft starts?"
              >
                <Select value={settings.afterLaunch} onChange={(event) => patch({ afterLaunch: event.target.value as typeof settings.afterLaunch })} className="h-8 w-[150px] text-[11px]">
                  <option value="keep">Keep open</option>
                  <option value="minimize">Minimize</option>
                  <option value="close">Close to tray</option>
                </Select>
              </Row>
              <Row id="general-start-with-windows" title="Start with Windows" description="Open the launcher when you sign in.">
                <Toggle checked={settings.startWithWindows} onChange={(value) => patch({ startWithWindows: value })} />
              </Row>
              <Row id="general-close-to-tray" title="Close to tray" description="Keep downloads running when the window closes.">
                <Toggle checked={settings.closeToTray} onChange={(value) => patch({ closeToTray: value })} />
              </Row>
            </Panel>
          </>
        )}

        {section === 'appearance' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Appearance</h2>
            <p className="mb-4 text-xs text-neutral-500">Violet identity, animated background and motion.</p>
            <Panel id="appearance-theme" title="Theme">
              <div className="grid grid-cols-2 gap-2 py-2 sm:grid-cols-3">
                {THEME_ORDER.map((id) => {
                  const preset = id === 'custom' ? null : THEME_PRESETS[id]
                  const active = settings.theme === id
                  return (
                    <button
                      key={id}
                      onClick={() => patch({ theme: id, ...(preset ? { accent: preset.accent } : {}) })}
                      className={cn(
                        'group relative flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors',
                        active ? 'border-accent/50 bg-accent/[0.08]' : 'border-white/5 hover:border-white/15'
                      )}
                    >
                      <span
                        className="h-6 w-6 shrink-0 rounded-full border border-white/10"
                        style={{
                          background: preset
                            ? `linear-gradient(135deg, ${preset.accent}, ${preset.secondary})`
                            : 'conic-gradient(from 210deg, #7c3aed, #d946ef, #ec4899, #7c3aed)'
                        }}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[11.5px] font-medium text-neutral-200">
                          {preset?.label ?? 'Personalizado'}
                        </span>
                        <span className="block text-[9.5px] uppercase text-neutral-600">
                          {preset ? preset.accent : 'tu color'}
                        </span>
                      </span>
                      {active && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />}
                    </button>
                  )
                })}
              </div>
              <Row id="appearance-accent" title="Custom accent" description="Used by Personalizado; hover, active, magenta and fuchsia are derived from it.">
                <label className="flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-2 text-[10.5px] text-neutral-400">
                  {settings.accent.toUpperCase()}
                  <input
                    type="color"
                    value={settings.accent}
                    onChange={(event) => patch({ theme: 'custom', accent: event.target.value })}
                    className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </Row>
              <Row id="appearance-compact" title="Compact mode" description="Use smaller cards and denser tables.">
                <Toggle checked={settings.compact} onChange={(value) => patch({ compact: value })} />
              </Row>
            </Panel>
            <Panel title="Background">
              <Row id="appearance-background" title="Background intensity" description="Opacity of the starfield and auroras.">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.backgroundIntensity}
                  onChange={(event) => patch({ backgroundIntensity: Number(event.target.value) })}
                  className="w-40 accent-[rgb(var(--accent))]"
                />
              </Row>
              <Row id="appearance-glow" title="Glow intensity" description="Violet halo on primary buttons and active rows.">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.glowIntensity}
                  onChange={(event) => patch({ glowIntensity: Number(event.target.value) })}
                  className="w-40 accent-[rgb(var(--accent))]"
                />
              </Row>
              <Row id="appearance-static-background" title="Static background" description="Keeps the stars and auroras still.">
                <Toggle checked={settings.staticBackground} onChange={(value) => patch({ staticBackground: value })} />
              </Row>
              <Row id="appearance-pause-background" title="Pause background while playing" description="No animation while Minecraft runs.">
                <Toggle
                  checked={settings.pauseBackgroundWhilePlaying}
                  onChange={(value) => patch({ pauseBackgroundWhilePlaying: value })}
                />
              </Row>
              <Row id="appearance-background-image" title="Custom background" description="Image, GIF or WebP behind the stars. Blurred and dimmed.">
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void window.api.app
                        .pickFile([{ name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }])
                        .then((file) => (file ? patch({ backgroundImage: file }) : undefined))
                        .catch((error) => toast('error', error instanceof Error ? error.message : 'Could not pick an image'))
                    }
                  >
                    Pick image
                  </Button>
                  {settings.backgroundImage && (
                    <Button variant="ghost" size="sm" onClick={() => void patch({ backgroundImage: null })}>
                      Clear
                    </Button>
                  )}
                </div>
              </Row>
              <Row id="appearance-animations" title="Reduce animations" description="Turns off the intro motion, tilt, ripples and background movement.">
                <Toggle checked={!settings.animations} onChange={(value) => patch({ animations: !value })} />
              </Row>
            </Panel>
            <Panel title="Intro">
              <Row id="appearance-intro" title="Show intro" description="The wordmark builds letter by letter on start.">
                <Toggle checked={settings.showIntro} onChange={(value) => patch({ showIntro: value })} />
              </Row>
              <Row id="appearance-intro-short" title="Short intro" description="Skips most of the animation and opens the launcher right away.">
                <Toggle
                  checked={settings.shortIntro}
                  disabled={!settings.showIntro}
                  onChange={(value) => patch({ shortIntro: value })}
                />
              </Row>
            </Panel>
            <Panel title="Animated banners">
              <Row
                id="appearance-animation-mode"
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
                id="java-recommended-ram"
                title="Use RAM recommended by the launcher"
                description="Picks a safe heap from your system memory and this profile's mod count, without starving Windows."
              >
                <Toggle checked={settings.useRecommendedRam} onChange={(value) => patch({ useRecommendedRam: value })} />
              </Row>
              <div className={settings.useRecommendedRam ? 'pointer-events-none opacity-50' : ''}>
                <Row id="java-min-ram" title="Minimum RAM" description={`${settings.ramMinMb} MB`}>
                  <input type="range" min={512} max={8192} step={512} value={settings.ramMinMb} onChange={(event) => patch({ ramMinMb: Number(event.target.value) })} className="w-56 accent-[rgb(var(--accent))]" />
                </Row>
                <Row id="java-max-ram" title="Maximum RAM" description={`${settings.ramMaxMb} MB`}>
                  <input type="range" min={1024} max={32768} step={512} value={settings.ramMaxMb} onChange={(event) => patch({ ramMaxMb: Number(event.target.value) })} className="w-56 accent-[rgb(var(--accent))]" />
                </Row>
              </div>
              <p className="pt-2 text-[10px] text-neutral-600">
                Per-instance overrides live in Instance settings → Java & memory.
              </p>
            </Panel>
            <Panel id="java-detect" title="Default runtime">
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
              <Row id="java-custom-path" title="Custom Java path" description="Overrides detection for every instance without its own path.">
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
              <Row id="java-jvm-args" title="Default JVM arguments" description="Applied to instances that use the default arguments.">
                <TextInput value={settings.defaultJvmArgs} onChange={(event) => patch({ defaultJvmArgs: event.target.value })} className="h-8 w-[280px] text-[11px]" />
              </Row>
            </Panel>
          </>
        )}

        {section === 'game' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Game defaults</h2>
            <p className="mb-4 text-xs text-neutral-500">Applied to new instances. Existing instances keep their own settings.</p>
            <Panel id="game-resolution" title="Window">
              <div className="grid gap-3 py-3 sm:grid-cols-2">
                <Field label="Width"><TextInput type="number" value={settings.resolutionWidth} onChange={(event) => patch({ resolutionWidth: Number(event.target.value) || 854 })} /></Field>
                <Field label="Height"><TextInput type="number" value={settings.resolutionHeight} onChange={(event) => patch({ resolutionHeight: Number(event.target.value) || 480 })} /></Field>
              </div>
              <Row id="game-fullscreen" title="Fullscreen by default" description="Launch new instances in fullscreen.">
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
                id="downloads-parallel"
                title="Parallel downloads"
                description="How many files can download at once. Higher values use more bandwidth."
              >
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={settings.parallelDownloads}
                  onChange={(event) => patch({ parallelDownloads: Number(event.target.value) })}
                  className="w-44 accent-[rgb(var(--accent))]"
                  aria-label="Parallel downloads"
                />
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={settings.parallelDownloads}
                  onChange={(event) =>
                    patch({ parallelDownloads: Math.min(8, Math.max(1, Math.round(Number(event.target.value)))) })
                  }
                  className="h-8 w-14 rounded-lg border border-ink-600 bg-ink-800 px-2 text-center text-[11.5px] text-neutral-200 focus:border-accent/60"
                  aria-label="Parallel downloads value"
                />
              </Row>
              <p className="pb-1 pt-2 text-[10px] leading-relaxed text-neutral-600">
                Mods, resource packs and modpack files share this queue. Game files, libraries and Java runtimes keep
                their own higher limit so first launches stay fast.
              </p>
              <Row id="downloads-cache" title="Cache location" description="API responses, version manifests and temporary files.">
                <button onClick={() => void pickFolder('cacheDir')} className="max-w-[260px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white">
                  {settings.cacheDir ?? 'Default (AppData)'}
                </button>
              </Row>
              <Row id="downloads-clear" title="Clear cache" description="Remove cached manifests, news and temporary downloads.">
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
              <Row id="instances-folder" title="Instances folder" description="New instances are created here. Existing folders are not moved.">
                <button onClick={() => void pickFolder('instancesDir')} className="max-w-[280px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white">
                  {settings.instancesDir ?? 'Default (AppData)'}
                </button>
                {settings.instancesDir && <Button variant="ghost" size="xs" onClick={() => patch({ instancesDir: null })}>Reset</Button>}
              </Row>
              <Row id="instances-open" title="Open instance folder" description="Reveal the current instance directory.">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('instances')}>Open</Button>
              </Row>
              <Row
                id="instances-watch-content"
                title="Detect file changes automatically"
                description="The content list follows the folder when files are added, removed or renamed on disk. Refresh still forces a full rescan."
              >
                <Toggle
                  checked={settings.watchContentChanges ?? true}
                  onChange={(value) => void patch({ watchContentChanges: value })}
                />
              </Row>
              <Row
                id="instances-watch-backup"
                title="Backup scan every"
                description="Extra folder scan while an instance is open. Helps on OneDrive or network folders, where the watcher can miss events."
              >
                <Select
                  className="h-8 w-[120px] text-[11px]"
                  value={String(settings.watchBackupSeconds ?? 10)}
                  onChange={(event) => void patch({ watchBackupSeconds: Number(event.target.value) })}
                >
                  <option value="5">5 seconds</option>
                  <option value="10">10 seconds</option>
                  <option value="15">15 seconds</option>
                  <option value="30">30 seconds</option>
                  <option value="60">1 minute</option>
                  <option value="0">Off</option>
                </Select>
              </Row>
            </Panel>
            {info && (
              <Panel id="instances-paths" title="Disk paths">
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

        {section === 'modtools' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Mod tools</h2>
            <p className="mb-4 text-xs text-neutral-500">
              Defaults for Clean mods and Update modpack. Nothing is ever deleted: removed files go to the instance trash
              and every run can be undone.
            </p>
            <Panel title="Updates">
              <Row
                id="modtools-channel"
                title="Preferred release channel"
                description="Which builds count as an update when checking mods."
              >
                <Select
                  className="h-8 w-[120px] text-[11px]"
                  value={settings.modtoolsChannel}
                  onChange={(event) =>
                    void patch({ modtoolsChannel: event.target.value as AppSettings['modtoolsChannel'] })
                  }
                >
                  <option value="release">Release</option>
                  <option value="beta">Beta</option>
                  <option value="alpha">Alpha</option>
                </Select>
              </Row>
              <Row
                id="modtools-check-updates"
                title="Check for updates while cleaning"
                description="Marks mods that have a newer build for this Minecraft version."
              >
                <Toggle
                  checked={settings.modtoolsCheckUpdates}
                  onChange={(value) => void patch({ modtoolsCheckUpdates: value })}
                />
              </Row>
            </Panel>
            <Panel title="Safety">
              <Row
                id="modtools-snapshots"
                title="Snapshot the mods folder before changes"
                description="Keeps a zip of the mod set so a cleaning can always be undone."
              >
                <Toggle
                  checked={settings.modtoolsSnapshots}
                  onChange={(value) => void patch({ modtoolsSnapshots: value })}
                />
              </Row>
              <Row id="modtools-snapshot-count" title="Snapshots to keep" description="Older mod snapshots are removed.">
                <Select
                  className="h-8 w-[84px] text-[11px]"
                  value={String(settings.modtoolsSnapshotCount)}
                  onChange={(event) => void patch({ modtoolsSnapshotCount: Number(event.target.value) })}
                >
                  {[3, 5, 10, 15].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </Select>
              </Row>
              <Row
                id="modtools-auto-resolve"
                title="Resolve dependencies and conflicts"
                description="Installs missing required mods and swaps conflicting builds."
              >
                <Toggle
                  checked={settings.modtoolsAutoResolve}
                  onChange={(value) => void patch({ modtoolsAutoResolve: value })}
                />
              </Row>
              <Row
                id="modtools-preview"
                title="Show the review before applying"
                description="Every change is listed with checkboxes before anything moves."
              >
                <Toggle
                  checked={settings.modtoolsPreview}
                  onChange={(value) => void patch({ modtoolsPreview: value })}
                />
              </Row>
            </Panel>
            <Panel title="Cache">
              <Row
                id="modtools-clear-cache"
                title="Clear mod caches"
                description="Forgets hashes and provider answers so the next scan is fresh."
              >
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void window.api.modtools
                      .clearCaches()
                      .then(() => toast('success', 'Mod caches cleared'))
                  }
                >
                  <Trash2 size={12} /> Clear
                </Button>
              </Row>
            </Panel>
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
            <Panel id="accounts-list" title="Signed in">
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
            <Panel id="network-proxy" title="Proxy">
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
              <Row id="privacy-telemetry" title="No telemetry" description="The launcher has no analytics, ads or crash uploads.">
                <Badge color="green">Off by design</Badge>
              </Row>
              <Row id="privacy-data" title="Stored data" description="Accounts, instances metadata, logs and caches stay on this PC.">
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
              <Row id="advanced-debug" title="Debug logging" description="Writes verbose logs to launcher.log.">
                <Toggle checked={settings.debugLogging} onChange={(value) => patch({ debugLogging: value })} />
              </Row>
              <Row id="advanced-logs" title="Open logs" description="Main process log file.">
                <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('logs')}>Open logs</Button>
              </Row>
            </Panel>
            <Panel title="Reset">
              <Row id="advanced-reset" title="Reset launcher" description="Restores default settings and clears caches. Instances and worlds are kept.">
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
            <Panel id="updates-check" title="Launcher update">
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
                {update.status === 'error' && update.failedVersion && (
                  <div className="space-y-2 rounded-lg border border-red-500/25 bg-red-500/5 p-3">
                    <p className="text-[11px] font-medium text-red-300">
                      The update to v{update.failedVersion} did not install.
                    </p>
                    <p className="text-[10.5px] text-neutral-400">
                      You are still on v{update.currentVersion}. The end of the setup log is below; the full log is in
                      Advanced → Open logs.
                    </p>
                    {update.attemptLog && (
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-ink-900/70 p-2 text-[10px] leading-relaxed text-neutral-400">
                        {update.attemptLog}
                      </pre>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          void window.api.updater
                            .check()
                            .then((state) => (state.status === 'available' ? window.api.updater.download() : undefined))
                            .catch((error) => toast('error', error instanceof Error ? error.message : 'Update check failed'))
                        }
                      >
                        <RefreshCw size={12} /> Retry
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void window.api.app
                            .openExternal(update.url ?? 'https://github.com/friendlyssmp-blip/Unknow-Launcher/releases')
                            .catch((error) => toast('error', error instanceof Error ? error.message : 'Could not open the release page'))
                        }
                      >
                        <Download size={12} /> Download installer
                      </Button>
                    </div>
                  </div>
                )}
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
                  <div className="space-y-2 rounded-lg border border-accent/25 bg-accent/[0.06] p-3">
                    <p className="text-[11px] font-medium text-accent">
                      Update v{update.version ?? ''} is downloaded and installing.
                    </p>
                    <p className="text-[10.5px] leading-relaxed text-neutral-400">
                      The launcher closes for a moment and reopens updated. Minecraft keeps running — an update never
                      closes the game. If it is still waiting, restart it here.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        void window.api.updater
                          .install()
                          .catch((error) =>
                            toast('error', error instanceof Error ? error.message : 'The update could not start')
                          )
                      }
                    >
                      <RefreshCw size={12} /> Restart &amp; install
                    </Button>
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
                      <Download size={12} /> Download update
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
              <Row id="updates-interval" title="Check for updates every" description="Background checks stay quiet and only flag a new version.">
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
                id="updates-auto-install"
                title="Automatically download and install updates"
                description="Skips the prompt and restarts the launcher as soon as an update is ready."
              >
                <Toggle
                  checked={settings.autoInstallUpdates}
                  onChange={(value) => patch({ autoInstallUpdates: value })}
                />
              </Row>
            </Panel>
            <Panel id="updates-channel" title="Release channel">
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
            <Panel id="about-version" title="Unknow Launcher">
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
            <Panel id="about-credits" title="Credits">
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

        {section === 'keybinds' && (
          <>
            <h2 className="mb-1 text-lg font-semibold text-white">Keybinds</h2>
            <p className="mb-4 text-xs text-neutral-500">
              Every shortcut that works right now. Menus and lists also respond to the keyboard, so the mouse is never
              required.
            </p>
            <Panel id="keybinds-palette" title="Keyboard shortcuts">
              <div className="grid gap-1.5 py-2 sm:grid-cols-2">
                {SHORTCUTS.map((shortcut) => (
                  <div
                    key={`${shortcut.id}-${shortcut.keys}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-ink-750/60 px-3 py-2"
                  >
                    <span className="text-[11.5px] leading-relaxed text-neutral-300">{shortcut.label}</span>
                    <Kbd>{shortcut.keys}</Kbd>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel id="keybinds-settings-search" title="Settings search">
              <p className="py-1 text-[10.5px] leading-relaxed text-neutral-500">
                Press <Kbd>Ctrl</Kbd> <Kbd>F</Kbd> to focus the search above the settings list. It matches titles,
                descriptions and synonyms in English and Spanish, tolerates typos and jumps straight to the option you
                pick. <Kbd>Enter</Kbd> opens the first result and <Kbd>Esc</Kbd> clears it.
              </p>
            </Panel>
            <Panel id="keybinds-navigation" title="Navigation">
              <p className="py-1 text-[10.5px] leading-relaxed text-neutral-500">
                <Kbd>Alt</Kbd> <Kbd>←</Kbd> and <Kbd>Alt</Kbd> <Kbd>→</Kbd> walk the page history, <Kbd>Ctrl</Kbd>{' '}
                <Kbd>K</Kbd> opens the command palette, and dropping an instance on a group header moves it without the
                mouse leaving the card. "Move to group" in the instance menu is the keyboard equivalent.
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
