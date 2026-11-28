import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { useApp } from '../store'
import { cn } from '../lib/utils'

export function Toasts(): React.JSX.Element {
  const { toasts, dismissToast } = useApp()
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[340px] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-ink-800/95 p-3 shadow-2xl backdrop-blur animate-slide-up',
            toast.kind === 'error'
              ? 'border-red-500/30'
              : toast.kind === 'success'
                ? 'border-emerald-500/25'
                : 'border-white/10'
          )}
        >
          {toast.kind === 'error' ? (
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-red-400" />
          ) : toast.kind === 'success' ? (
            <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-400" />
          ) : (
            <Info size={15} className="mt-0.5 shrink-0 text-accent" />
          )}
          <div className="flex-1">
            <p className="text-[12px] leading-relaxed text-neutral-200">{toast.message}</p>
            {toast.action && (
              <button
                onClick={() => {
                  toast.action?.run()
                  dismissToast(toast.id)
                }}
                className="mt-1 text-[11px] font-semibold text-accent hover:underline"
              >
                {toast.action.label}
              </button>
            )}
          </div>
          <button onClick={() => dismissToast(toast.id)} className="text-neutral-600 hover:text-white" aria-label="Dismiss">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  )
}
