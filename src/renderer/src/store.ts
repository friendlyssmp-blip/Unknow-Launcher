import { create } from 'zustand'
import { applyTheme } from './lib/theme'
import type {
  Account,
  AppSettings,
  DownloadTask,
  Instance,
  PlayEvent,
  ProgressInfo,
  TaskSnapshot,
  ThemePalette,
  ToastEvent,
  UpdateState
} from '@shared/types'

export type Page =
  | 'home'
  | 'instances'
  | 'instance'
  | 'discover'
  | 'browse'
  | 'servers'
  | 'skins'
  | 'downloads'
  | 'settings'

export interface Route {
  page: Page
  instanceId?: string
  query?: string
  section?: string
  /** Settings option to scroll to and highlight after navigating. */
  focus?: string
  action?: 'browse' | 'settings' | 'export'
}

export interface ToastAction {
  label: string
  run: () => void
  /** A destructive action (Cancel, Delete) is painted in red. */
  tone?: 'default' | 'danger'
}

export interface ToastMeta {
  /** Real icon: the instance, mod or skin the notice is about. */
  icon?: string
  /** Name used by the fallback avatar initial when there is no icon. */
  seed?: string
  /** Notices of one operation share a row instead of stacking. */
  group?: string
  /** Extra short actions after the main one. */
  actions?: ToastAction[]
  /** Errors stay until dismissed; this forces it for any kind. */
  sticky?: boolean
}

export interface Toast {
  id: string
  kind: 'info' | 'success' | 'error'
  message: string
  /** Short bold line above the message; optional. */
  title?: string
  /** Optional inline action, used by skin auto-apply to offer Undo. */
  action?: { label: string; run: () => void }
  createdAt: number
  /** Rich presentation, all optional: plain toasts look the same as before. */
  icon?: string
  seed?: string
  group?: string
  actions?: ToastAction[]
  sticky?: boolean
}

interface AppState {
  ready: boolean
  /** False while another window has focus; animated banners pause then. */
  focused: boolean
  settings: AppSettings | null
  /** Accent read from the background image, when the mode is auto. */
  palette: ThemePalette | null
  /** Timestamp of the last confirmed save, for the discreet Saved label. */
  settingsSavedAt: number | null
  accounts: Account[]
  activeAccount: Account | null
  /** Account id → skin PNG data URL, used by head avatars. */
  faces: Record<string, string>
  instances: Instance[]
  route: Route
  history: Route[]
  historyIndex: number
  downloads: DownloadTask[]
  downloadsOpen: boolean
  /** Global task bar: game launches, scans, installs and downloads. */
  tasks: TaskSnapshot[]
  tasksOpen: boolean
  paletteOpen: boolean
  toasts: Toast[]
  update: UpdateState
  progress: (ProgressInfo & { instanceId?: string }) | null
  /** Log viewer opened from a crash notice or a task row. */
  logView: { title: string; text: string } | null
  openInstanceLog: (instanceId: string, title: string) => Promise<void>
  setLogView: (view: { title: string; text: string } | null) => void
  init: () => Promise<void>
  refreshInstances: () => Promise<void>
  refreshAccounts: () => Promise<void>
  refreshFaces: () => Promise<void>
  navigate: (route: Route) => void
  back: () => void
  forward: () => void
  setSettings: (patch: Partial<AppSettings>) => Promise<void>
  toast: (
    kind: Toast['kind'],
    message: string,
    action?: Toast['action'],
    title?: string,
    meta?: ToastMeta
  ) => void
  dismissToast: (id: string) => void
  dismissAllToasts: () => void
  toggleDownloads: (open?: boolean) => void
  toggleTasks: (open?: boolean) => void
  clearTasks: () => Promise<void>
  togglePalette: (open?: boolean) => void
}

function applyAppearance(settings: AppSettings, palette: ThemePalette | null = null): void {
  // One place publishes every colour: presets, custom accents, the palette read
  // from the image and the derived hover/active variants all come from
  // lib/theme.ts.
  applyTheme(settings, palette)
  const root = document.documentElement
  const scale = (value: number | undefined, fallback: number): number => {
    const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback
    return Math.max(0, Math.min(100, Math.round(numeric * 100)))
  }
  root.dataset.animations = String(settings.animations)
  root.dataset.compact = String(settings.compact)
  root.dataset.glow = String(scale(settings.glowIntensity, 0.6))
  root.dataset.background = String(scale(settings.backgroundIntensity, 0.7))
  root.dataset.backgroundStatic = String(Boolean(settings.staticBackground))
  root.dataset.backgroundPaused = String(Boolean(settings.pauseBackgroundWhilePlaying))
  root.style.setProperty('--glow-strength', String(scale(settings.glowIntensity, 0.6) / 100))
  root.style.setProperty('--bg-strength', String(scale(settings.backgroundIntensity, 0.7) / 100))
}

let paletteRequest = 0

/**
 * Reads the palette of the background image once per change and applies it.
 * A stale answer is dropped, so changing the image twice quickly cannot apply
 * the first palette over the second one.
 */
async function syncPalette(settings: AppSettings): Promise<void> {
  const request = ++paletteRequest
  try {
    if (!settings.backgroundImage || settings.backgroundPaletteMode === 'manual') {
      useApp.setState({ palette: null })
      applyAppearance(settings, null)
      return
    }
    const palette = await window.api.theme.palette(settings.backgroundImage)
    if (request !== paletteRequest) return
    useApp.setState({ palette })
    applyAppearance(settings, palette)
  } catch {
    if (request !== paletteRequest) return
    useApp.setState({ palette: null })
    applyAppearance(settings, null)
  }
}

/**
 * High-frequency channels (download ticks, task ticks) arrive several times per
 * second and each message used to re-render every subscriber. Only the newest
 * payload is applied, once per frame, with a 100 ms fallback so a window whose
 * frames are throttled (minimised, occluded) still keeps its counters right.
 */
function coalesce<T>(apply: (value: T) => void): (value: T) => void {
  let latest: T
  let scheduled = false
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = (): void => {
    if (!scheduled) return
    scheduled = false
    if (frame) cancelAnimationFrame(frame)
    if (timer) clearTimeout(timer)
    frame = 0
    timer = null
    apply(latest)
  }
  return (value: T) => {
    latest = value
    if (scheduled) return
    scheduled = true
    frame = requestAnimationFrame(flush)
    timer = setTimeout(flush, 100)
  }
}

let listenersBound = false
let lastPointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 }

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  focused: document.hasFocus(),
  settings: null,
  palette: null,
  settingsSavedAt: null,
  accounts: [],
  activeAccount: null,
  faces: {},
  instances: [],
  route: { page: 'home' },
  history: [{ page: 'home' }],
  historyIndex: 0,
  downloads: [],
  downloadsOpen: false,
  tasks: [],
  tasksOpen: false,
  paletteOpen: false,
  toasts: [],
  update: { status: 'idle' },
  progress: null,
  logView: null,

  init: async () => {
    // Publish the design tokens before anything paints.
    applyTheme({
      accent: '#4C7DFF',
      theme: 'midnight',
      backgroundColor: null,
      backgroundPaletteMode: 'auto'
    })
    try {
      const [settings, accounts, active, instances, downloads, update, tasks] = await Promise.all([
        window.api.settings.get(),
        window.api.accounts.list(),
        window.api.accounts.active(),
        window.api.instances.list(),
        window.api.downloads.list(),
        window.api.updater.state(),
        window.api.tasks.list()
      ])
      set({ settings, accounts, activeAccount: active, instances, downloads, update, tasks })
      applyAppearance(settings)
      void syncPalette(settings)
      // Skin heads load in the background; initials show until they arrive.
      void get().refreshFaces()
      const removedOffline = await window.api.accounts.offlineRemoved().catch(() => 0)
      if (removedOffline > 0) {
        get().toast(
          'info',
          `${removedOffline} saved offline account${removedOffline === 1 ? ' was' : 's were'} removed. Instances, worlds, mods and settings were kept.`,
          undefined,
          'Offline accounts removed'
        )
      }
    } catch (error) {
      get().toast('error', error instanceof Error ? error.message : 'Could not load launcher data')
    } finally {
      set({ ready: true })
    }

    if (!listenersBound) {
      listenersBound = true
      // Animated banners stop while the launcher is in the background.
      window.addEventListener('focus', () => set({ focused: true }))
      window.addEventListener('blur', () => set({ focused: false }))
      window.addEventListener(
        'pointerdown',
        (event) => {
          lastPointer = { x: event.clientX, y: event.clientY }
        },
        { capture: true }
      )
    }

    window.api.downloads.onUpdate(applyDownloads)
    window.api.tasks.onChange(applyTasks)
    window.api.updater.onState((state) => set({ update: state }))
    window.api.content.onProgress((progress) => {
      // "done" is the explicit end of a task: hide the bar and report the result
      // instead of leaving the last installer message on screen forever.
      if (progress.done) {
        set({ progress: null })
        const message = progress.detail?.trim()
        if (message) get().toast(progress.failed ? 'error' : 'success', message)
        void get().refreshInstances().catch(() => undefined)
        return
      }
      set({ progress })
      if (progress.current >= progress.total) {
        setTimeout(() => {
          if (get().progress === progress || get().progress?.detail === progress.detail) set({ progress: null })
        }, 1500)
      }
    })
    window.api.instances.onPlayEvent((event: PlayEvent) => {
      // The launch flow owns the progress bar; once the game is up (or gone) it
      // must never keep showing a build step.
      if (['running', 'exited', 'crashed'].includes(event.status)) set({ progress: null })
      set({
        instances: get().instances.map((instance) =>
          instance.id === event.instanceId
            ? {
                ...instance,
                status: event.status,
                lastPlayed: event.status === 'running' ? Date.now() : instance.lastPlayed
              }
            : instance
        )
      })
      if (event.status === 'crashed') {
        const name = get().instances.find((instance) => instance.id === event.instanceId)?.name ?? 'Instance'
        get().toast('error', event.message ?? 'Minecraft crashed. Check the Logs tab for details.', undefined, name, {
          actions: [
            {
              label: 'View log',
              run: () => void get().openInstanceLog(event.instanceId, name)
            }
          ]
        })
      } else if (event.status === 'exited') {
        get().toast('success', 'Minecraft closed')
        void get().refreshInstances()
      }
    })
    window.api.instances.onContentChange((event) => {
      // The watcher reports jars copied into the instance while the game runs.
      if (event.message) get().toast('info', event.message)
    })
    window.api.accounts.onDeviceCode(() => undefined)
    window.api.accounts.onSessionExpired(() => {
      // One clear notice, then the account badge asks for a fresh sign-in.
      get().toast('error', 'Your Microsoft session ended. Sign in once to continue.', undefined, 'Session')
      void get().refreshAccounts()
    })
    // Back online: renew silently instead of waiting for a call to fail.
    window.addEventListener('online', () => {
      void window.api.accounts.refreshAll().then(() => get().refreshAccounts()).catch(() => undefined)
    })
  },

  refreshInstances: async () => {
    const instances = await window.api.instances.list()
    set({ instances })
  },

  refreshAccounts: async () => {
    const [accounts, activeAccount] = await Promise.all([window.api.accounts.list(), window.api.accounts.active()])
    set({ accounts, activeAccount })
    void get().refreshFaces()
  },

  refreshFaces: async () => {
    try {
      set({ faces: await window.api.skins.faces() })
    } catch {
      // Avatars fall back to initials; never block the UI on this.
    }
  },

  navigate: (route) => {
    const { history, historyIndex } = get()
    const next = [...history.slice(0, historyIndex + 1), route].slice(-40)
    set({ route, history: next, historyIndex: next.length - 1, paletteOpen: false })
  },

  back: () => {
    const { history, historyIndex } = get()
    if (historyIndex <= 0) return
    set({ historyIndex: historyIndex - 1, route: history[historyIndex - 1] })
  },

  forward: () => {
    const { history, historyIndex } = get()
    if (historyIndex >= history.length - 1) return
    set({ historyIndex: historyIndex + 1, route: history[historyIndex + 1] })
  },

  setSettings: async (patch) => {
    const settings = await window.api.settings.update(patch)
    const themeChanged = 'accent' in patch || 'theme' in patch || 'backgroundColor' in patch
    const apply = (): void => {
      set({ settings, settingsSavedAt: Date.now() })
      applyAppearance(settings, get().palette)
      // A new image, palette mode or dim/blur change repaints the theme.
      if (
        'backgroundImage' in patch ||
        'backgroundPaletteMode' in patch ||
        'backgroundDim' in patch ||
        'backgroundBlur' in patch ||
        'backgroundPerformanceMode' in patch
      ) {
        void syncPalette(settings)
      }
    }
    const root = document.documentElement
    const canRipple =
      themeChanged &&
      root.dataset.animations !== 'false' &&
      window.matchMedia('(prefers-reduced-motion: no-preference)').matches &&
      typeof document.startViewTransition === 'function'
    if (canRipple) {
      root.style.setProperty('--theme-x', `${lastPointer.x}px`)
      root.style.setProperty('--theme-y', `${lastPointer.y}px`)
      document.startViewTransition(apply)
    } else {
      apply()
    }
  },

  toast: (kind, message, action, title, meta) => {
    // Identical notices are merged instead of stacking the same sentence twice.
    const duplicate = get().toasts.find(
      (toast) => toast.kind === kind && toast.message === message && Date.now() - toast.createdAt < 4000
    )
    if (duplicate) return
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    set({
      toasts: [
        ...get().toasts,
        { id, kind, message, action, title, createdAt: Date.now(), ...meta }
      ].slice(-20)
    })
  },

  dismissToast: (id) => set({ toasts: get().toasts.filter((toast) => toast.id !== id) }),
  dismissAllToasts: () => set({ toasts: [] }),
  openInstanceLog: async (instanceId, title) => {
    try {
      const lines = await window.api.instances.logs(instanceId)
      const text = lines.map((entry) => entry.line).join('\n').trim()
      set({ logView: { title: `${title} · launch log`, text: text || 'No log lines were recorded for this run.' } })
    } catch (error) {
      get().toast('error', error instanceof Error ? error.message : 'Could not read the launch log')
    }
  },
  setLogView: (view) => set({ logView: view }),
  toggleDownloads: (open) => set({ downloadsOpen: open ?? !get().downloadsOpen }),
  toggleTasks: (open) => set({ tasksOpen: open ?? !get().tasksOpen }),
  clearTasks: async () => {
    await window.api.tasks.clear()
    set({ tasks: await window.api.tasks.list() })
  },
  togglePalette: (open) => set({ paletteOpen: open ?? !get().paletteOpen })
}))

const applyDownloads = coalesce<DownloadTask[]>((downloads) => useApp.setState({ downloads }))
const applyTasks = coalesce<TaskSnapshot[]>((tasks) => useApp.setState({ tasks }))

export type { ToastEvent }
