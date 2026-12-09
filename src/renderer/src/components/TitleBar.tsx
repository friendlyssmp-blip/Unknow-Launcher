import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, Maximize2, Minus, Square, X, RefreshCw, Sparkles } from 'lucide-react'
import { useApp } from '../store'
import { IconButton, Spinner } from './ui'
import { cn } from '../lib/utils'
import { BrandLogo } from './BrandLogo'

export function TitleBar(): React.JSX.Element {
  const back = useApp((state) => state.back)

  const forward = useApp((state) => state.forward)

  const history = useApp((state) => state.history)

  const historyIndex = useApp((state) => state.historyIndex)

  const navigate = useApp((state) => state.navigate)

  const update = useApp((state) => state.update)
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
    <header className="titlebar-drag relative z-40 flex h-8 shrink-0 items-center border-b border-white/[0.06] bg-ink-950/80 pl-2.5 backdrop-blur-md">
      <div className="flex items-center gap-1.5">
        <BrandLogo size={16} alt="Unknow Launcher" />
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Unknow</span>
      </div>

      <div className="titlebar-no-drag ml-4 flex items-center gap-0.5">
        <IconButton disabled={!canBack} onClick={back} className="h-6 w-6" aria-label="Back">
          <ArrowLeft size={12} />
        </IconButton>
        <IconButton disabled={!canForward} onClick={forward} className="h-6 w-6" aria-label="Forward">
          <ArrowRight size={12} />
        </IconButton>
      </div>

      <div className="flex-1" />

      {checking && (
        <span className="mr-2 flex items-center gap-1.5 text-[9.5px] text-neutral-500">
          <Spinner size={9} /> Checking for updates…
        </span>
      )}

      {showUpdate && (
        <button
          onClick={() => navigate({ page: 'settings', section: 'updates' })}
          className={cn(
            'titlebar-no-drag mr-2 flex h-6 items-center gap-1 rounded border border-white/10 px-1.5 text-[9.5px] font-medium text-neutral-300 transition-colors hover:border-white/20 hover:text-white',
            update.status === 'available' && 'border-accent/30 text-accent'
          )}
        >
          {update.status === 'downloading' ? <Download size={10} /> : update.status === 'downloaded' ? <RefreshCw size={10} /> : <Sparkles size={10} />}
          {update.status === 'downloading'
            ? `${update.percent ?? 0}%`
            : update.status === 'downloaded'
              ? 'Ready to install'
              : update.version
                ? `v${update.version} available`
                : 'Update available'}
        </button>
      )}

      <span className="mr-3 hidden text-[9.5px] text-neutral-600 sm:block">v{version}</span>

      <div className="titlebar-no-drag flex h-full">
        <button
          onClick={() => window.api.window.minimize()}
          className="flex h-full w-10 items-center justify-center text-neutral-500 transition-colors hover:bg-white/[0.06] hover:text-white"
          aria-label="Minimize"
        >
          <Minus size={12} />
        </button>
        <button
          onClick={() => window.api.window.toggleMaximize()}
          className="flex h-full w-10 items-center justify-center text-neutral-500 transition-colors hover:bg-white/[0.06] hover:text-white"
          aria-label="Maximize"
        >
          {maximized ? <Square size={10} /> : <Maximize2 size={10} />}
        </button>
        <button
          onClick={() => window.api.window.close()}
          className="flex h-full w-10 items-center justify-center text-neutral-500 transition-colors hover:bg-red-600 hover:text-white"
          aria-label="Close"
        >
          <X size={13} />
        </button>
      </div>
    </header>
  )
}
