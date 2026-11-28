import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { cn } from './lib/utils'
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
import { CreateProfileDialog } from './components/CreateProfileDialog'
import brandIcon from './assets/brand/icon.png'
import wordmark from './assets/brand/wordmark.png'
import { HomePage } from './pages/Home'
import { InstancesPage } from './pages/Instances'
import { InstancePage } from './pages/InstancePage'
import { DiscoverPage } from './pages/Discover'
import { BrowsePage } from './pages/Browse'
import { ServersPage } from './pages/Servers'
import { SkinsPage } from './pages/Skins'
import { DownloadsPage } from './pages/Downloads'
import { SettingsPage } from './pages/Settings'

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Renderer error', error, info)
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="flex h-screen flex-col items-center justify-center bg-ink-900 px-6 text-center">
          <AlertTriangle size={32} className="text-red-400" />
          <h1 className="mt-3 text-lg font-semibold text-white">Something went wrong</h1>
          <p className="mt-1 max-w-md text-xs text-neutral-500">{this.state.error.message}</p>
          <div className="mt-5 flex gap-2">
            <button
              onClick={() => this.setState({ error: null })}
              className="rounded-lg bg-ink-700 px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-ink-600"
            >
              Try again
            </button>
            <button
              onClick={() => window.location.reload()}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-ink-950"
            >
              Reload launcher
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function Splash(): React.JSX.Element {
  const animated = useApp((state) => state.settings?.animations ?? true)

  return (
    <div className="relative flex h-screen flex-col items-center justify-center overflow-hidden bg-ink-950">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgb(var(--accent) / 0.22), transparent 42%), radial-gradient(circle at 50% 120%, rgb(var(--accent) / 0.12), transparent 55%)'
        }}
      />
      <div
        className={cn(
          'relative flex flex-col items-center',
          animated && 'splash-motion animate-[splash-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_both]'
        )}
      >
        <div className="relative">
          {animated && <div className="splash-motion absolute -inset-6 animate-pulse rounded-[28px] bg-accent/15 blur-2xl" />}
          <div className="relative h-20 w-20 overflow-hidden rounded-[22px] border border-accent/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_50px_-18px_rgb(var(--accent)/0.9)]">
            <img src={brandIcon} alt="Unknow Launcher" className="h-full w-full object-cover" draggable={false} />
          </div>
          <div className="absolute inset-x-1 -bottom-3 h-[2px] rounded-full bg-accent/60 blur-[2px]" />
        </div>

        <img src={wordmark} alt="Unknow Launcher" className="mt-8 h-7 w-auto max-w-[280px] object-contain" draggable={false} />

        <div className="mt-8 h-[3px] w-56 overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className={cn(
              'h-full w-1/2 rounded-full bg-gradient-to-r from-accent/40 via-accent to-accent/40',
              animated && 'splash-motion animate-[splash-sheen_1.25s_ease-in-out_infinite]'
            )}
          />
        </div>
        <p className="mt-3 text-[10.5px] text-neutral-600">Preparing your library</p>
      </div>
    </div>
  )
}

function Shell(): React.JSX.Element {
  const { ready, init, route, navigate, refreshInstances, togglePalette, back, forward, toast } = useApp()
  const [createOpen, setCreateOpen] = useState(false)
  const [splashElapsed, setSplashElapsed] = useState(false)

  useEffect(() => {
    void init()
    // Keep the intro on screen briefly so it never flickers on fast machines.
    const timer = window.setTimeout(() => setSplashElapsed(true), 1500)
    return () => window.clearTimeout(timer)
  }, [])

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

  if (!ready || !splashElapsed) return <Splash />

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-ink-950 text-neutral-200">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar onCreate={() => setCreateOpen(true)} />
        <div className="flex min-w-0 flex-1 flex-col bg-ink-900">
          <TopBar onCreate={() => setCreateOpen(true)} />
          <main className="min-h-0 flex-1 overflow-y-auto">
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
          </main>
        </div>
      </div>
      <Toasts />
      <TaskBar />
      <DownloadsPanel />
      <CommandPalette onCreate={() => setCreateOpen(true)} />
      <UpdateNotice />
      <CreateProfileDialog open={createOpen} onClose={() => setCreateOpen(false)} />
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
