import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, Maximize2, Minus, Square, X, RefreshCw, Sparkles } from 'lucide-react'
import { useApp } from '../store'
import { IconButton, Spinner } from './ui'
import { cn } from '../lib/utils'
import brandIcon from '../assets/brand/icon.png'

export function TitleBar(): React.JSX.Element {
  const { back, forward, history, historyIndex, navigate, update } = useApp()
  const [maximized, setMaximized] = useState(false)
  const [version, setVersion] = useState('0.1.0')

  useEffect(() => {
    void window.api.window.isMaximized().then(setMaximized)
    const unsubscribe = window.api.window.onMaximizeChange(setMaximized)
    void window.api.app.info().then((info) => setVersion(info.version))
    return unsubscribe
  }, [])

  const canBack = historyIndex > 0
  const canForward = historyIndex < history.length - 1
  const showUpdate = ['available', 'downloading', 'downloaded'].includes(update.status)
  const checking = update.status === 'checking'

  return (
    <header className="titlebar-drag relative z-40 flex h-9 shrink-0 items-center border-b border-white/5 bg-ink-950 pl-3">
      <div className="flex items-center gap-2">
        <img
          src={brandIcon}
          alt="Unknow Launcher"
          className="h-5 w-5 rounded-[5px] object-cover shadow-[0_0_14px_-2px_rgb(var(--accent)/0.7)]"
          draggable={false}
        />
        <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-neutral-300">Unknow</span>
        <span className="text-[10px] font-medium text-neutral-600">Launcher</span>
      </div>

      <div className="ml-5 flex items-center gap-1 titlebar-no-drag">
        <IconButton disabled={!canBack} onClick={back} className="h-6 w-7" aria-label="Back">
          <ArrowLeft size={13} />
        </IconButton>
        <IconButton disabled={!canForward} onClick={forward} className="h-6 w-7" aria-label="Forward">
          <ArrowRight size={13} />
        </IconButton>
      </div>

      <div className="flex-1" />

      {checking && (
        <span className="mr-2 flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10.5px] font-medium text-neutral-400">
          <Spinner size={10} /> Looking for updates…
        </span>
      )}

      {showUpdate && (
        <button
          onClick={() => navigate({ page: 'settings', section: 'updates' })}
          className={cn(
            'titlebar-no-drag mr-2 flex items-center gap-1.5 rounded-md border border-accent/30 bg-accent-soft px-2 py-1 text-[10.5px] font-semibold text-accent transition-colors hover:bg-accent/20',
            update.status === 'available' && 'update-glow'
          )}
        >
          {update.status === 'downloading' ? <Download size={11} /> : update.status === 'downloaded' ? <RefreshCw size={11} /> : <Sparkles size={11} />}
          {update.status === 'downloading'
            ? `Update ${update.percent ?? 0}%`
            : update.status === 'downloaded'
              ? 'Update ready — installing'
              : update.version
                ? `Update available — v${update.version}`
                : 'Update available'}
        </button>
      )}

      <span className="mr-3 text-[10px] text-neutral-600">v{version}</span>

      <div className="flex h-full titlebar-no-drag">
        <button
          onClick={() => window.api.window.minimize()}
          className="flex h-full w-11 items-center justify-center text-neutral-500 transition-colors hover:bg-white/5 hover:text-white"
          aria-label="Minimize"
        >
          <Minus size={13} />
        </button>
        <button
          onClick={() => window.api.window.toggleMaximize()}
          className="flex h-full w-11 items-center justify-center text-neutral-500 transition-colors hover:bg-white/5 hover:text-white"
          aria-label="Maximize"
        >
          {maximized ? <Square size={11} /> : <Maximize2 size={11} />}
        </button>
        <button
          onClick={() => window.api.window.close()}
          className="flex h-full w-11 items-center justify-center text-neutral-500 transition-colors hover:bg-red-600 hover:text-white"
          aria-label="Close"
        >
          <X size={14} />
        </button>
      </div>
    </header>
  )
}
