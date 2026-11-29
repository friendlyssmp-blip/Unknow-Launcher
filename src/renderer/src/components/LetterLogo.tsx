import { useEffect, useRef, useState } from 'react'
import { LETTER_KERNING, LETTER_METRICS, LETTER_WORD_GAP, prepareLetters, type LetterAsset } from '../lib/letterAssets'
import { layoutLetterLogo } from '@shared/letterRows'
import { cn } from '../lib/utils'

/**
 * The wordmark built from one PNG per letter. Repeated letters reuse the same
 * asset (two N, two U); nothing is duplicated.
 *
 * `animate` runs the intro assembly and waits for the assets to be ready.
 * Without it the finished, static logo is rendered, which Home and About can
 * use. The global data-animations switch and reduced motion turn the motion off
 * through CSS.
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
  onAssembled?: () => void
}): React.JSX.Element {
  const [assets, setAssets] = useState<Map<string, LetterAsset> | null>(null)
  const [timedOut, setTimedOut] = useState(false)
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
        console.warn('[intro] The letter set could not be prepared', error)
        if (!cancelled) setAssets(new Map())
      })
    return () => {
      cancelled = true
    }
  }, [])

  // A broken asset must never hold the intro: after this the letters render
  // with the text fallback instead of waiting forever.
  useEffect(() => {
    if (!animate || assets) return
    const timer = window.setTimeout(() => setTimedOut(true), 800)
    return () => window.clearTimeout(timer)
  }, [animate, assets])

  useEffect(() => {
    const element = container.current
    if (!element) return
    const measure = (): void => setAvailable(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const layout = layoutLetterLogo(text, LETTER_METRICS, {
    available,
    size,
    wordGapFactor: LETTER_WORD_GAP,
    kerning: LETTER_KERNING
  })
  const totalLetters = text.replace(/\s+/g, '').length
  const showLetters = !animate || assets !== null || timedOut

  useEffect(() => {
    if (!animate || !showLetters) return
    const total = (totalLetters - 1) * stagger + 500
    assembledTimer.current = window.setTimeout(() => onAssembled?.(), total)
    return () => {
      if (assembledTimer.current) window.clearTimeout(assembledTimer.current)
    }
  }, [animate, showLetters, totalLetters, stagger, onAssembled])

  const renderLetter = (
    letter: string,
    index: number,
    rowIndex: number,
    wordLetters: string[]
  ): React.JSX.Element => {
    const asset = assets?.get(letter)
    const metric = asset ?? LETTER_METRICS[letter]
    const unit = size / 1024
    const letterHeight = (metric?.height ?? 1024) * unit
    const letterWidth = (metric?.width ?? 600) * unit
    const next = wordLetters[rowIndex + 1]
    const kern = next ? (LETTER_KERNING[`${letter}${next}`] ?? 0) * size : 0
    const delay = index * stagger
    const image = asset && asset.url && !asset.failed ? asset.url : null

    if (!image) {
      return (
        <span
          key={`${letter}-${index}`}
          className={cn(
            'relative select-none font-display font-semibold leading-none',
            animate && 'intro-letter--animated'
          )}
          style={{
            fontSize: letterHeight,
            lineHeight: `${letterHeight}px`,
            height: letterHeight,
            marginRight: kern,
            animationDelay: `${delay}ms`,
            backgroundImage: 'linear-gradient(160deg, #ffe27a, #f5a623 55%, #d97706)',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent'
          }}
          aria-hidden={animate ? 'true' : undefined}
        >
          {letter}
        </span>
      )
    }

    return (
      <span
        key={`${letter}-${index}`}
        className={cn(
          'relative inline-flex items-end',
          animate && 'intro-letter--animated'
        )}
        style={{
          width: letterWidth,
          height: letterHeight,
          marginRight: kern,
          animationDelay: `${delay}ms`
        }}
      >
        <img
          src={image}
          alt={animate ? '' : letter}
          aria-hidden={animate ? 'true' : undefined}
          draggable={false}
          decoding="async"
          style={{ width: letterWidth, height: letterHeight }}
          className="block select-none object-contain"
        />
        {animate && (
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
  const rows = showLetters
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
      {animate && showLetters && (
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
