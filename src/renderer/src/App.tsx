import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, Boxes } from 'lucide-react'
import { useApp } from './store'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { Toasts } from './components/Toasts'
import { DownloadsPanel } from './components/DownloadsPanel'
import { CommandPalette } from './components/CommandPalette'
import { CreateProfileDialog } from './components/CreateProfileDialog'
import { HomePage } from './pages/Home'
import { InstancesPage } from './pages/Instances'
import { InstancePage } from './pages/InstancePage'
import { DiscoverPage } from './pages/Discover'
import { BrowsePage } from './pages/Browse'
import { ServersPage } from './pages/Servers'
import { SkinsPage } from './pages/Skins'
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
              className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white"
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
  return (
    <div className="flex h-screen flex-col items-center justify-center bg-ink-900">
      <div className="relative">
        <div className="absolute inset-0 animate-ping rounded-2xl bg-accent/20" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-white shadow-[0_0_40px_-8px_rgb(var(--accent))]">
          <Boxes size={26} />
        </div>
      </div>
      <p className="mt-5 text-sm font-semibold tracking-wide text-white">Unknow Launcher</p>
      <p className="mt-1 text-[11px] text-neutral-500">Loading your library...</p>
      <div className="mt-4 h-1 w-40 overflow-hidden rounded-full bg-white/5">
        <div className="h-full w-1/2 animate-[skeleton_1.4s_ease_infinite] rounded-full bg-accent/70" />
      </div>
    </div>
  )
}

function Shell(): React.JSX.Element {
  const { ready, init, route, navigate, refreshInstances, togglePalette, back, forward, toast } = useApp()
  const [createOpen, setCreateOpen] = useState(false)

  useEffect(() => {
    void init()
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

  if (!ready) return <Splash />

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-ink-900 text-neutral-200">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar onCreate={() => setCreateOpen(true)} />
        <div className="flex min-w-0 flex-1 flex-col">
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
            {route.page === 'settings' && <SettingsPage />}
          </main>
        </div>
      </div>
      <Toasts />
      <DownloadsPanel />
      <CommandPalette onCreate={() => setCreateOpen(true)} />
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
