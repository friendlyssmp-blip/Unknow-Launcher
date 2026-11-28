import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'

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
import { BackgroundFX } from './components/BackgroundFX'
import { Intro } from './components/Intro'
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

function Shell(): React.JSX.Element {
  // Narrow subscriptions: a download or task tick must not re-render the shell
  // and every page under it.
  const ready = useApp((state) => state.ready)
  const init = useApp((state) => state.init)
  const route = useApp((state) => state.route)
  const settings = useApp((state) => state.settings)
  const navigate = useApp((state) => state.navigate)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const togglePalette = useApp((state) => state.togglePalette)
  const back = useApp((state) => state.back)
  const forward = useApp((state) => state.forward)
  const toast = useApp((state) => state.toast)
  const [createOpen, setCreateOpen] = useState(false)
  const [introDone, setIntroDone] = useState(false)

  useEffect(() => {
    void init()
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
      <div className="flex h-screen items-center justify-center text-neutral-500">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/10 border-t-accent" />
      </div>
    )
  }

  const pageKey = route.page === 'instance' ? `instance:${route.instanceId ?? ''}` : route.page

  return (
    <div className="relative flex h-screen flex-col overflow-hidden text-neutral-200">
      <BackgroundFX />
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar onCreate={() => setCreateOpen(true)} />
        {/* Opaque enough to not need a backdrop filter: a full-window blur over
            the animated starfield re-blurs the backdrop on every frame. */}
        <div className="flex min-w-0 flex-1 flex-col bg-ink-900/80">
          <TopBar onCreate={() => setCreateOpen(true)} />
          <main className="min-h-0 flex-1 overflow-y-auto">
            <div key={pageKey} className="page-in min-h-full">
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
            </div>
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
