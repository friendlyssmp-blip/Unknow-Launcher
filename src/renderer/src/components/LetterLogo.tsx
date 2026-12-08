import { useEffect, useRef, useState } from 'react'
import { LETTER_KERNING, LETTER_METRICS, LETTER_WORD_GAP, prepareLetters, type LetterAsset } from '../lib/letterAssets'
import { layoutLetterLogo } from '@shared/letterRows'
import { cn } from '../lib/utils'

/**
 * The wordmark built from one PNG per letter. Repeated letters reuse the same
 * asset (two N, two U); nothing is duplicated.
 *
 * There is only one stage: pixel letters. Every geometry value comes from the
 * manifest that ships with the PNGs, so the space reserved before the images
 * are decoded is exactly the space they occupy afterwards; the title cannot
 * jump, and no smooth font is ever painted in between.
 *
 * `animate` runs the intro assembly once the decoded set is ready. Without it
 * the finished, static logo is rendered, which Home and About use. The global
 * data-animations switch and reduced motion turn the motion off through CSS.
 */
export function LetterLogo({
  text = 'UNKNOW LAUNCHER',
  size = 92,
  animate = false,
  stagger = 85,
  className,
  onAssembled
}: {
  text?: string
  size?: number
  animate?: boolean
  stagger?: number
  className?: string
  /** Called once the last letter has landed; never called for a failed set. */
  onAssembled?: () => void
}): React.JSX.Element {
  const [assets, setAssets] = useState<Map<string, LetterAsset> | null>(null)
  const [available, setAvailable] = useState(0)
  const container = useRef<HTMLDivElement>(null)
  const assembledTimer = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    prepareLetters()
      .then((list) => {
        if (!cancelled) setAssets(new Map(list.map((asset) => [asset.letter, asset])))
      })
      .catch((error: unknown) => {
        // An empty set still renders the reserved boxes: the intro leaves on
        // its own timer instead of waiting for a promise that will not answer.
        console.warn('[intro] The letter set could not be prepared', error)
        if (!cancelled) setAssets(new Map())
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const element = container.current
    if (!element) return
    const measure = (): void => setAvailable(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Geometry is measured from the container and the manifest only, so it is
  // ready before the images are and stays identical once they arrive.
  const layout = layoutLetterLogo(text, LETTER_METRICS, {
    available,
    size,
    wordGapFactor: LETTER_WORD_GAP,
    kerning: LETTER_KERNING
  })
  const totalLetters = text.replace(/\s+/g, '').length
  const ready = assets !== null && available > 0

  useEffect(() => {
    if (!animate || !ready) return
    const total = (totalLetters - 1) * stagger + 500
    assembledTimer.current = window.setTimeout(() => onAssembled?.(), total)
    return () => {
      if (assembledTimer.current) window.clearTimeout(assembledTimer.current)
    }
  }, [animate, ready, totalLetters, stagger, onAssembled])

  const renderLetter = (
    letter: string,
    index: number,
    rowIndex: number,
    wordLetters: string[]
  ): React.JSX.Element => {
    const asset = assets?.get(letter)
    const metric = LETTER_METRICS[letter]
    const unit = size / 1024
    const letterHeight = (metric?.height ?? 1024) * unit
    const letterWidth = (metric?.width ?? 600) * unit
    const next = wordLetters[rowIndex + 1]
    const kern = next ? (LETTER_KERNING[`${letter}${next}`] ?? 0) * size : 0
    const delay = index * stagger
    const image = asset && asset.url && !asset.failed ? asset.url : null

    return (
      <span
        key={`${letter}-${index}`}
        className={cn('relative inline-flex items-end justify-center', animate && ready && 'intro-letter--animated')}
        style={{
          width: letterWidth,
          height: letterHeight,
          marginRight: kern,
          animationDelay: `${delay}ms`,
          // Reserved and invisible until every letter is decoded. It is the
          // same box the image will use, so nothing moves when it appears.
          opacity: ready ? undefined : 0
        }}
      >
        {image && (
          <img
            src={image}
            alt=""
            aria-hidden
            draggable={false}
            decoding="async"
            style={{ height: letterHeight, width: 'auto', maxWidth: 'none' }}
            className="block select-none object-contain"
          />
        )}
        {animate && ready && (
          <span
            aria-hidden
            className="intro-spark pointer-events-none absolute -inset-1 rounded-full"
            style={{ animationDelay: `${delay + 290}ms` }}
          />
        )}
      </span>
    )
  }

  let letterIndex = 0
  const rows =
    available > 0
      ? layout.rows.map((row, rowIndex) => (
          <div
            key={`${row.word}-${rowIndex}`}
            className="flex items-end justify-center"
            style={{
              marginTop: rowIndex > 0 ? size * 0.18 : 0,
              transform: `scale(${layout.scale})`,
              transformOrigin: 'center bottom'
            }}
          >
            {row.word.split('').map((letter, index) => {
              const element = renderLetter(letter, letterIndex, index, row.word.split(''))
              letterIndex += 1
              return element
            })}
          </div>
        ))
      : null

  return (
    <div ref={container} className={cn('relative flex w-full flex-col items-center', className)}>
      <div
        className={cn('relative flex items-end justify-center', layout.stacked ? 'flex-col' : 'flex-row flex-wrap')}
        style={{ columnGap: layout.stacked ? 0 : LETTER_WORD_GAP * size * layout.scale }}
        role={animate ? undefined : 'img'}
        aria-label={animate ? undefined : 'Unknow Launcher'}
        aria-hidden={animate ? 'true' : undefined}
      >
        {rows}
      </div>
      {animate && ready && (
        <span
          aria-hidden
          className="intro-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3"
          style={{
            background: 'linear-gradient(100deg, transparent, rgba(255,255,255,0.55), transparent)',
            animationDelay: `${(totalLetters - 1) * stagger + 140}ms`
          }}
        />
      )}
    </div>
  )
}
