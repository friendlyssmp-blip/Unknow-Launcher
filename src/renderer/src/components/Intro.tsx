import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { LetterLogo } from './LetterLogo'

/**
 * Startup intro: the pixel title is assembled letter by letter over the live
 * starfield while the launcher loads in parallel. There is no second stage and
 * no smooth font: LetterLogo waits for the decoded PNGs and animates those.
 *
 * Safety: the intro leaves after the assembly once the launcher is ready, and
 * never later than 3.5 s even if an asset or the app is stuck. Reduced motion
 * shows the finished title and leaves quickly. The exit is a single transition;
 * the component unmounts and every timer is cleared with it.
 */
const HARD_LIMIT = 3500
const FULL_STAGGER = 85
const SHORT_STAGGER = 45
const REDUCED_HOLD = 300
const AFTER_ASSEMBLY = 280
const FALLBACK_HOLD = 2600

export function Intro({ onDone }: { onDone: () => void }): React.JSX.Element {
  const settings = useApp((state) => state.settings)
  const instances = useApp((state) => state.instances)
  const accounts = useApp((state) => state.accounts)
  const ready = useApp((state) => state.ready)

  const animated = settings?.animations ?? true
  const short = settings?.shortIntro ?? false
  const hold = animated ? (short ? 140 : AFTER_ASSEMBLY) : REDUCED_HOLD
  const [progress, setProgress] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [assembled, setAssembled] = useState(false)
  const doneRef = useRef(false)

  const finish = useCallback((): void => {
    if (doneRef.current) return
    doneRef.current = true
    setLeaving(true)
    window.setTimeout(() => onDone(), animated ? 320 : 0)
  }, [onDone, animated])

  // Hard limit: nothing can trap the launcher behind the intro.
  useEffect(() => {
    const timer = window.setTimeout(finish, HARD_LIMIT)
    return () => window.clearTimeout(timer)
  }, [finish])

  // Reduced motion leaves almost immediately; otherwise a fallback timer makes
  // sure the exit happens even if the assembly callback never arrives.
  useEffect(() => {
    const timer = window.setTimeout(finish, animated ? FALLBACK_HOLD : REDUCED_HOLD)
    return () => window.clearTimeout(timer)
  }, [finish, animated])

  // Once the title is complete and the launcher is ready, hold it for a moment
  // and leave. The hard limit above still covers a start that never settles.
  useEffect(() => {
    if (!assembled || !ready) return
    const timer = window.setTimeout(finish, hold)
    return () => window.clearTimeout(timer)
  }, [assembled, ready, finish, hold])

  // Progress reports the real startup steps, not a decorative loop.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setProgress((current) => {
        const target = ready ? 1 : instances.length ? 0.78 : 0.45
        if (current >= target) return current
        return Math.min(target, current + (ready ? 0.25 : 0.12))
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [ready, instances.length])

  const status = !ready
    ? instances.length
      ? 'Checking accounts'
      : 'Loading instances'
    : accounts.length
      ? 'Preparing the launcher'
      : 'Opening your library'

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden"
      role="status"
      aria-live="polite"
      aria-label={status}
    >
      <div className={leaving ? 'intro-exit flex w-full flex-col items-center' : 'flex w-full flex-col items-center'}>
        <div className={`intro-logo relative w-[min(680px,88vw)] ${leaving ? 'intro-logo--leaving' : ''}`}>
          <div
            aria-hidden
            className="intro-glow pointer-events-none absolute -inset-10 -z-10 rounded-full"
            style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.32), transparent 66%)' }}
          />
          <LetterLogo
            animate={animated}
            stagger={short ? SHORT_STAGGER : FULL_STAGGER}
            onAssembled={() => setAssembled(true)}
          />
        </div>

        <div
          className="intro-line mt-6 h-[2px] rounded-full"
          style={{
            width: 'min(560px, 70vw)',
            background:
              'linear-gradient(90deg, transparent, rgb(var(--accent-2) / 0.9), rgb(var(--accent) / 0.9), transparent)',
            animationDelay: `${short ? 620 : 1240}ms`
          }}
        />

        <div className="mt-7 h-[3px] w-56 overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className="h-full rounded-full transition-[width] duration-200"
            style={{ width: `${Math.round(progress * 100)}%`, backgroundImage: 'var(--gradient-brand)' }}
          />
        </div>
        <p className="mt-3 text-[10.5px] tracking-wide text-[color:var(--text-muted)]">{status}</p>
      </div>
    </div>
  )
}
