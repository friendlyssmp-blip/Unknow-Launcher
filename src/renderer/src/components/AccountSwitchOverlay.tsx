import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { useApp } from '../store'
import { Button, ProgressBar } from './ui'
import { SkinFace } from './SkinFace'
import type { Account } from '@shared/types'

const STEPS = ['Signing you in', 'Loading your skin and capes', 'Preparing everything for you'] as const
const MIN_VISIBLE_MS = 600

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms))

/**
 * Full-screen account switch: real steps (set active, load skin/capes, refresh
 * accounts and instances), a minimum 600 ms so it does not flash, and a clear
 * rollback to the previous account when the sign-in fails.
 */
export function AccountSwitchOverlay({
  account,
  previousId,
  onDone
}: {
  account: Account
  previousId: string | null
  onDone: () => void
}): React.JSX.Element {
  const refreshAccounts = useApp((state) => state.refreshAccounts)
  const refreshFaces = useApp((state) => state.refreshFaces)
  const refreshInstances = useApp((state) => state.refreshInstances)
  const faces = useApp((state) => state.faces)
  const toast = useApp((state) => state.toast)
  const [step, setStep] = useState(0)
  const [phase, setPhase] = useState<'running' | 'done' | 'error' | 'leaving'>('running')
  const [error, setError] = useState('')
  const started = useRef(Date.now())
  const alive = useRef(true)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    alive.current = true
    const run = async (): Promise<void> => {
      try {
        setStep(0)
        await window.api.accounts.setActive(account.id)
        if (!alive.current) return

        setStep(1)
        await refreshAccounts()
        await refreshFaces()
        if (!alive.current) return

        setStep(2)
        await refreshInstances()
        if (!alive.current) return

        setStep(3)
        const left = MIN_VISIBLE_MS - (Date.now() - started.current)
        if (left > 0) await wait(left)
        if (!alive.current) return
        setPhase('done')
        await wait(1100)
        if (!alive.current) return
        setPhase('leaving')
        await wait(180)
        if (!alive.current) return
        doneRef.current()
      } catch (failure) {
        if (!alive.current) return
        // Put the previous account back so the launcher never stays on a
        // half-switched state.
        if (previousId) {
          try {
            await window.api.accounts.setActive(previousId)
            await refreshAccounts()
          } catch {
            // If even the rollback fails, refreshAccounts above still shows a
            // truthful list; the message below explains the original error.
          }
        }
        const message = failure instanceof Error ? failure.message : 'The account could not be switched'
        setError(message)
        setPhase('error')
        toast('error', message)
      }
    }
    void run()
    return () => {
      alive.current = false
    }
  }, [account.id, previousId, refreshAccounts, refreshFaces, refreshInstances, toast])

  const percent = phase === 'done' || phase === 'leaving' ? 100 : Math.round((step / STEPS.length) * 100)

  return createPortal(
    <div
      className={
        phase === 'leaving'
          ? 'modal-backdrop-out fixed inset-0 z-[120] flex items-center justify-center bg-[#0D0F13]'
          : 'modal-backdrop-in fixed inset-0 z-[120] flex items-center justify-center bg-[#0D0F13]'
      }
      role="dialog"
      aria-modal="true"
      aria-label={`Switching to ${account.username}`}
    >
      <div className="home-glow" aria-hidden="true" />
      <div className="relative flex w-[min(460px,88vw)] flex-col items-center text-center">
        <div className="relative">
          <SkinFace
            texture={faces[account.id]}
            size={84}
            label={account.username}
            className="rounded-[22px] border border-[#242832] bg-[#12151B]"
          />
          {phase === 'running' && (
            <span className="absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full border border-[#242832] bg-[#0D0F13]">
              <Loader2 size={16} className="animate-spin text-accent" />
            </span>
          )}
          {(phase === 'done' || phase === 'leaving') && (
            <span className="check-pop absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#4ADE80] text-[#0D0F13]">
              <Check size={18} strokeWidth={3} />
            </span>
          )}
        </div>

        <h2 className="mt-5 text-[24px] font-semibold text-[#F4F5F7] font-display">{account.username}</h2>

        {phase === 'error' ? (
          <>
            <p className="mt-2 flex items-center gap-2 text-[14px] font-medium text-[#F87171]">
              <AlertTriangle size={15} /> Could not switch account
            </p>
            <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-[#8B909C]">{error}</p>
            <p className="mt-1 text-[12px] text-[#6B707C]">You are back on the previous account.</p>
            <Button variant="secondary" className="mt-5" onClick={onDone}>
              Close
            </Button>
          </>
        ) : phase === 'done' || phase === 'leaving' ? (
          <p className="mt-2 text-[15px] text-[#4ADE80]">Welcome back, {account.username}!</p>
        ) : (
          <>
            <p className="mt-1 text-[14px] text-[#8B909C]">Switching account…</p>
            <div className="mt-5 w-full">
              <ProgressBar value={percent} max={100} className="h-1.5" />
              <p className="mt-2 text-[12px] tabular text-[#8B909C]">{percent}%</p>
            </div>
            <ul className="mt-4 w-full space-y-2 text-left">
              {STEPS.map((label, index) => {
                const done = index < step
                const active = index === step
                return (
                  <li
                    key={label}
                    className={
                      done || active
                        ? 'flex items-center gap-2.5 text-[13px] text-[#F4F5F7]'
                        : 'flex items-center gap-2.5 text-[13px] text-[#6B707C]'
                    }
                  >
                    <span
                      className={
                        done
                          ? 'flex h-5 w-5 items-center justify-center rounded-full bg-[#4ADE80]/15 text-[#4ADE80]'
                          : active
                            ? 'flex h-5 w-5 items-center justify-center rounded-full border border-accent/50 text-accent'
                            : 'flex h-5 w-5 items-center justify-center rounded-full border border-[#242832]'
                      }
                    >
                      {done ? <Check size={12} strokeWidth={3} /> : active ? <Loader2 size={11} className="animate-spin" /> : null}
                    </span>
                    {label}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}
