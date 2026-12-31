import { Component, lazy, Suspense, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'

import { AlertTriangle } from 'lucide-react'
import { useApp } from './store'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { Toasts } from './components/Toasts'
import { DownloadsPanel } from './components/DownloadsPanel'
import { TaskBar } from './components/TaskBar'
import { CommandPalette } from './components/CommandPalette'
import { UpdateNotice } from './components/UpdateNotice'
import { Welcome } from './components/Welcome'
import { CreateProfileDialog } from './components/CreateProfileDialog'
import { BackgroundFX } from './components/BackgroundFX'
import { PerfOverlay } from './components/PerfOverlay'
import { Intro } from './components/Intro'
import { PlayErrorDialog } from './components/PlayErrorDialog'
import type { PlayFailure } from '@shared/playFailure'
import { HomePage } from './pages/Home'
import { Skeleton } from './components/ui'

// Every other screen is a separate chunk: the Home dashboard is the only page
// needed to paint the first usable frame, and Skins carries the 3D viewer.
const InstancesPage = lazy(() => import('./pages/Instances').then((module) => ({ default: module.InstancesPage })))
const InstancePage = lazy(() => import('./pages/InstancePage').then((module) => ({ default: module.InstancePage })))
const DiscoverPage = lazy(() => import('./pages/Discover').then((module) => ({ default: module.DiscoverPage })))
const BrowsePage = lazy(() => import('./pages/Browse').then((module) => ({ default: module.BrowsePage })))
const ServersPage = lazy(() => import('./pages/Servers').then((module) => ({ default: module.ServersPage })))
const SkinsPage = lazy(() => import('./pages/Skins').then((module) => ({ default: module.SkinsPage })))
const DownloadsPage = lazy(() => import('./pages/Downloads').then((module) => ({ default: module.DownloadsPage })))
const SettingsPage = lazy(() => import('./pages/settings').then((module) => ({ default: module.SettingsPage })))

function PageFallback(): React.JSX.Element {
  return (
    <div className="space-y-3 px-6 py-6">
      <Skeleton className="h-8 w-52" />
      <Skeleton className="h-40 w-full" />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    </div>
  )
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null; componentStack: string }
> {
  state = { error: null as Error | null, componentStack: '' }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The minified message alone is not enough: keep the component path and the
    // full stack in the log so the next report names the screen that broke.
    console.error('Renderer error:', error.message, '\nComponent stack:', info.componentStack, '\nStack:', error.stack)
    this.setState({ componentStack: info.componentStack ?? '' })
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="flex h-screen flex-col items-center justify-center bg-[#0D0F13] px-6 text-center">
          <div className="rounded-[14px] border border-[#242832] bg-[#12151B] p-3 text-[#F87171]">
            <AlertTriangle size={24} />
          </div>
          <h1 className="mt-4 text-[20px] font-semibold text-[#F4F5F7]">Something went wrong</h1>
          <p className="mt-2 max-w-md text-[13px] text-[#8B909C]">{this.state.error.message}</p>
          {this.componentName() && (
            <p className="mt-3 rounded-lg border border-[#242832] bg-[#12151B] px-3 py-1.5 font-mono text-[12px] text-accent">
              in {this.componentName()}
            </p>
          )}
          <details className="mt-4 w-full max-w-lg text-left">
            <summary className="cursor-pointer text-[12px] text-[#8B909C] hover:text-[#F4F5F7]">
              Technical details
            </summary>
            <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-[14px] border border-[#242832] bg-[#07080A] p-3 font-mono text-[11px] leading-relaxed text-[#8B909C]">
              {this.state.componentStack || this.state.error.stack || 'No stack available'}
            </pre>
          </details>
          <div className="mt-6 flex gap-2">
            <button
              onClick={() => this.setState({ error: null })}
              className="h-10 rounded-[14px] border border-[#242832] px-4 text-[13px] font-medium text-[#F4F5F7] transition-colors hover:border-[#323845] hover:bg-[#1C1F26]"
            >
              Try again
            </button>
            <button
              onClick={() => window.location.reload()}
              className="h-10 rounded-[14px] bg-[#F4F5F7] px-4 text-[13px] font-semibold text-[#0D0F13] transition-colors hover:bg-white"
            >
              Reload launcher
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }

  /** The innermost component React names in the component stack. */
  private componentName(): string | null {
    const match = /in (\w+)/.exec(this.state.componentStack ?? '')
    return match ? match[1] : null
  }
}

function Shell(): React.JSX.Element {
  // Narrow subscriptions: a download or task tick must not re-render the shell
  // and every page under it.
  const ready = useApp((state) => state.ready)
  const init = useApp((state) => state.init)
  const route = useApp((state) => state.route)
  const settings = useApp((state) => state.settings)
  const showPerfOverlay = useApp((state) => state.settings?.showPerfOverlay ?? false)
  const instances = useApp((state) => state.instances)
  const activeAccount = useApp((state) => state.activeAccount)
  const navigate = useApp((state) => state.navigate)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const togglePalette = useApp((state) => state.togglePalette)
  const back = useApp((state) => state.back)
  const forward = useApp((state) => state.forward)
  const toast = useApp((state) => state.toast)
  const [createOpen, setCreateOpen] = useState(false)
  const [introDone, setIntroDone] = useState(false)
  const [playFailure, setPlayFailure] = useState<{ failure: PlayFailure; instanceId: string } | null>(null)

  // Play can start from Home, a card, the instance page or the tray; the
  // structured failure is shown wherever the user is.
  useEffect(() => {
    return window.api.instances.onPlayEvent((event) => {
      if (event.failure) setPlayFailure({ failure: event.failure, instanceId: event.instanceId })
    })
  }, [])

  useEffect(() => {
    void init()
  }, [])

  // Decorative motion stops while the window is minimised and while a game is
  // running, so the launcher never competes with Minecraft for the GPU.
  const anyRunning = instances.some((instance) => instance.status === 'running')
  useEffect(() => {
    const apply = (): void => {
      document.documentElement.dataset.motionPaused =
        document.hidden || anyRunning ? 'true' : 'false'
    }
    apply()
    document.addEventListener('visibilitychange', apply)
    window.addEventListener('focus', apply)
    window.addEventListener('blur', apply)
    return () => {
      document.removeEventListener('visibilitychange', apply)
      window.removeEventListener('focus', apply)
      window.removeEventListener('blur', apply)
    }
  }, [anyRunning])

  useEffect(() => {
    // Coming back from an update restart: adopt live games and clear stale badges.
    const sync = (): void => {
      void window.api.instances
        .reconcile()
        .then(() => refreshInstances())
        .catch(() => undefined)
    }
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [])

  useEffect(() => {
    // The presence follows this router instead of keeping a second screen state.
    void window.api.rpc.setSection(route.page)
  }, [route.page])

  useEffect(() => {
    const unsubscribe = window.api.instances.onTrayPlay((instanceId) => {
      navigate({ page: 'instance', instanceId })
      void window.api.instances.play(instanceId).catch((error) => {
        toast('error', error instanceof Error ? error.message : 'Launch failed')
      })
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        togglePalette()
      }
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault()
        back()
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault()
        forward()
      }
      if (event.key === 'F5') {
        event.preventDefault()
        void refreshInstances()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // The intro is skippable in Settings; the hard limit inside Intro makes sure
  // a slow start can never trap the launcher behind it.
  const showIntro = settings?.showIntro ?? true
  if (!introDone && showIntro) {
    return (
      <>
        <BackgroundFX />
        <Intro onDone={() => setIntroDone(true)} />
      </>
    )
  }

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0D0F13]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#242832] border-t-accent" />
      </div>
    )
  }

  // No account: one welcome screen with a single Sign in with Microsoft action.
  if (!activeAccount) {
    return (
      <>
        <BackgroundFX />
        <Welcome />
      </>
    )
  }

  const pageKey = route.page === 'instance' ? `instance:${route.instanceId ?? ''}` : route.page

  return (
    <div className="relative flex h-screen flex-col overflow-hidden text-[#F4F5F7]">
      <BackgroundFX />
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        {/* Translucent, so the image or GIF behind the shell is visible on
            every screen; the blur keeps text readable over a busy picture. */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0D0F13]/85">
          <TopBar onCreate={() => setCreateOpen(true)} />
          <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            <div key={pageKey} className="page-in flex h-full min-h-0 flex-1 flex-col">
              <Suspense fallback={<PageFallback />}>
                {route.page === 'home' && <HomePage onCreate={() => setCreateOpen(true)} />}
                {route.page === 'instances' && <InstancesPage onCreate={() => setCreateOpen(true)} />}
                {route.page === 'instance' && route.instanceId && (
                  <InstancePage key={route.instanceId} instanceId={route.instanceId} />
                )}
                {route.page === 'discover' && <DiscoverPage />}
                {route.page === 'browse' && <BrowsePage />}
                {route.page === 'servers' && <ServersPage />}
                {route.page === 'skins' && <SkinsPage />}
                {route.page === 'downloads' && <DownloadsPage />}
                {route.page === 'settings' && <SettingsPage />}
              </Suspense>
            </div>
          </main>
        </div>
      </div>
      <Toasts />
      {showPerfOverlay && <PerfOverlay />}
      <TaskBar />
      <DownloadsPanel />
      <CommandPalette onCreate={() => setCreateOpen(true)} />
      <UpdateNotice />
      <CreateProfileDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <PlayErrorDialog
        failure={playFailure?.failure ?? null}
        instanceId={playFailure?.instanceId ?? null}
        onClose={() => setPlayFailure(null)}
      />
    </div>
  )
}

export default function App(): React.JSX.Element {
  return (
    <ErrorBoundary>
      <Shell />
    </ErrorBoundary>
  )
}
