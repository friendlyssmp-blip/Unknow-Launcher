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
    <header className="titlebar-drag relative z-40 flex h-9 shrink-0 items-center border-b border-[#1C1F26] bg-ink-950/80 pl-3">
      <div className="flex items-center gap-2">
        <BrandLogo size={16} alt="Unknow Launcher" />
        <span className="text-[11px] font-semibold tracking-[0.14em] text-[#F4F5F7]">UNKNOW</span>
      </div>

      <div className="titlebar-no-drag ml-4 flex items-center gap-0.5">
        <IconButton disabled={!canBack} onClick={back} className="h-7 w-7 rounded-lg" aria-label="Back" title="Back">
          <ArrowLeft size={14} />
        </IconButton>
        <IconButton disabled={!canForward} onClick={forward} className="h-7 w-7 rounded-lg" aria-label="Forward" title="Forward">
          <ArrowRight size={14} />
        </IconButton>
      </div>

      <div className="flex-1" />

      {checking && (
        <span className="mr-3 flex items-center gap-1.5 text-[11px] text-[#8B909C]">
          <Spinner size={11} /> Checking for updates…
        </span>
      )}

      {showUpdate && (
        <button
          onClick={() => navigate({ page: 'settings', section: 'updates' })}
          className={cn(
            'titlebar-no-drag mr-3 flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors',
            update.status === 'available'
              ? 'border-accent/40 text-accent hover:bg-accent/10'
              : 'border-[#242832] text-[#A7ACB8] hover:border-[#323845] hover:text-[#F4F5F7]'
          )}
        >
          {update.status === 'downloading' ? (
            <Download size={12} />
          ) : update.status === 'downloaded' ? (
            <RefreshCw size={12} />
          ) : (
            <Sparkles size={12} />
          )}
          {update.status === 'downloading'
            ? `${update.percent ?? 0}%`
            : update.status === 'downloaded'
              ? 'Ready to install'
              : update.version
                ? `v${update.version} available`
                : 'Update available'}
        </button>
      )}

      <span className="mr-3 hidden text-[11px] text-[#8B909C] sm:block">v{version}</span>

      <div className="titlebar-no-drag flex h-full">
        <button
          onClick={() => window.api.window.minimize()}
          className="flex h-full w-10 items-center justify-center text-[#8B909C] transition-colors hover:bg-white/[0.05] hover:text-[#F4F5F7]"
          aria-label="Minimize"
        >
          <Minus size={13} />
        </button>
        <button
          onClick={() => window.api.window.toggleMaximize()}
          className="flex h-full w-10 items-center justify-center text-[#8B909C] transition-colors hover:bg-white/[0.05] hover:text-[#F4F5F7]"
          aria-label="Maximize"
        >
          {maximized ? <Square size={11} /> : <Maximize2 size={11} />}
        </button>
        <button
          onClick={() => window.api.window.close()}
          className="flex h-full w-10 items-center justify-center text-[#8B909C] transition-colors hover:bg-[#F87171] hover:text-[#0D0F13]"
          aria-label="Close"
        >
          <X size={14} />
        </button>
      </div>
    </header>
  )
}
