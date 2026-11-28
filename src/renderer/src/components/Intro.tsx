import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import wordmark from '../assets/brand/wordmark.png'

/**
 * Startup intro.
 *
 * The 3D wordmark PNG has no transparent columns between its letters, so the
 * file cannot be split into fourteen independent glyphs without cutting ink.
 * Instead the image is revealed through fourteen bands, one per letter: each
 * band clips the same source image and animates on its own delay, so the logo
 * assembles left to right and the final frame is pixel-identical to the file.
 * Bands are laid out from the two measured word runs, and if those are not
 * found the whole logo is shown instead.
 *
 * Safety: the intro is removed after 3.5 s no matter what, and reduced motion
 * shows the finished logo for a moment and leaves.
 */

const WORD_LETTERS = [6, 8]
const LETTER_STAGGER = 90
const MIN_VISIBLE = 1900
const SHORT_VISIBLE = 700
const HARD_LIMIT = 3500
const LOGO_HEIGHT = 92

interface Band {
  index: number
  left: number
  width: number
}

/** Finds the two word runs and divides each one into its letter bands. */
function measureBands(): Promise<Band[] | null> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onerror = () => {
      console.warn('The wordmark could not be measured; showing the logo as a block')
      resolve(null)
    }
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(image, 0, 0)
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)

        const coverage: boolean[] = []
        for (let x = 0; x < canvas.width; x += 1) {
          let lit = false
          for (let y = 0; y < canvas.height; y += 1) {
            if (data[(y * canvas.width + x) * 4 + 3] > 14) {
              lit = true
              break
            }
          }
          coverage.push(lit)
        }

        const runs: { left: number; right: number }[] = []
        let start = -1
        for (let x = 0; x <= coverage.length; x += 1) {
          const lit = x < coverage.length ? coverage[x] : false
          if (lit && start < 0) start = x
          if (!lit && start >= 0) {
            if (x - start >= 8) runs.push({ left: start, right: x })
            start = -1
          }
        }
        if (runs.length !== WORD_LETTERS.length) {
          console.warn(`The wordmark produced ${runs.length} words instead of ${WORD_LETTERS.length}; using the whole logo`)
          resolve(null)
          return
        }

        const bands: Band[] = []
        runs.forEach((run, runIndex) => {
          const letters = WORD_LETTERS[runIndex]
          for (let letter = 0; letter < letters; letter += 1) {
            const left = Math.round(run.left + ((run.right - run.left) * letter) / letters)
            const right = Math.round(run.left + ((run.right - run.left) * (letter + 1)) / letters)
            bands.push({ index: bands.length, left, width: right - left })
          }
        })
        resolve(bands.length === 14 ? bands : null)
      } catch (error) {
        console.warn('Could not measure the wordmark; using the whole logo', error)
        resolve(null)
      }
    }
    image.src = wordmark
  })
}

export function Intro({ onDone }: { onDone: () => void }): React.JSX.Element {
  const settings = useApp((state) => state.settings)
  const instances = useApp((state) => state.instances)
  const accounts = useApp((state) => state.accounts)
  const ready = useApp((state) => state.ready)

  const animated = settings?.animations ?? true
  const short = settings?.shortIntro ?? false
  const [bands, setBands] = useState<Band[] | null>(null)
  const [progress, setProgress] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const doneRef = useRef(false)

  const finish = useMemo(() => {
    return (): void => {
      if (doneRef.current) return
      doneRef.current = true
      setLeaving(true)
      window.setTimeout(() => onDone(), animated ? 260 : 0)
    }
  }, [onDone, animated])

  // Measure the two word runs once so the bands match the real letter rhythm.
  useEffect(() => {
    if (!animated) return
    let cancelled = false
    void measureBands().then((result) => {
      if (!cancelled) setBands(result)
    })
    return () => {
      cancelled = true
    }
  }, [animated])

  // Hard limit: the intro never traps the launcher, even if the app is stuck.
  useEffect(() => {
    const timer = window.setTimeout(finish, HARD_LIMIT)
    return () => window.clearTimeout(timer)
  }, [finish])

  // Minimum on screen: short intro, reduced motion, or the full timeline.
  useEffect(() => {
    const visible = !animated ? 320 : short ? SHORT_VISIBLE : MIN_VISIBLE
    const timer = window.setTimeout(finish, visible)
    return () => window.clearTimeout(timer)
  }, [finish, short, animated])

  // Progress follows startup: 70% while loading, completed when ready.
  useEffect(() => {
    let frame = 0
    const timer = window.setInterval(() => {
      frame += 1
      setProgress((current) => Math.min(ready ? 1 : 0.72, current + (ready ? 0.08 : 0.05)))
      if (frame > 60) window.clearInterval(timer)
    }, 60)
    return () => window.clearInterval(timer)
  }, [ready])

  const status = !ready
    ? instances.length
      ? 'Comprobando cuentas'
      : 'Cargando instancias'
    : accounts.length
      ? 'Preparando el launcher'
      : 'Abriendo tu biblioteca'

  const scaledWidth = Math.round((1024 / 103) * LOGO_HEIGHT)

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden"
      role="status"
      aria-live="polite"
      aria-label={status}
    >
      <div className={leaving ? 'intro-exit flex flex-col items-center' : 'flex flex-col items-center'}>
        <div className="relative" style={{ width: scaledWidth, height: LOGO_HEIGHT }}>
          <img
            src={wordmark}
            alt="Unknow Launcher"
            className={animated && bands ? 'h-full w-full object-contain opacity-0' : 'h-full w-full object-contain'}
            draggable={false}
          />
          {animated && (
            <div className="absolute inset-0">
              {bands?.map((band) => (
                <div
                  key={band.index}
                  className="intro-letter absolute top-0 h-full overflow-hidden"
                  style={{
                    left: `${(band.left / 1024) * 100}%`,
                    width: `${(band.width / 1024) * 100}%`,
                    animationDelay: `${band.index * LETTER_STAGGER}ms`
                  }}
                >
                  <img
                    src={wordmark}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    style={{
                      width: scaledWidth,
                      height: LOGO_HEIGHT,
                      marginLeft: -(band.left / 1024) * scaledWidth
                    }}
                  />
                </div>
              ))}
            </div>
          )}
          <div
            className="intro-sweep pointer-events-none absolute inset-y-0 w-1/3"
            style={{
              background: 'linear-gradient(100deg, transparent, rgba(255,255,255,0.5), transparent)',
              animationDelay: '760ms'
            }}
          />
          <div
            className="intro-glow pointer-events-none absolute -inset-8 -z-10 rounded-full"
            style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.35), transparent 65%)' }}
          />
        </div>

        <div
          className="intro-line mt-6 h-[2px] rounded-full"
          style={{
            width: scaledWidth * 0.82,
            background:
              'linear-gradient(90deg, transparent, rgb(var(--accent-2) / 0.9), rgb(var(--accent) / 0.9), transparent)',
            animationDelay: '1100ms'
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
