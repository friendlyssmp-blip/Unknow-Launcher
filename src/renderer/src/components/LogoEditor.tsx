import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Trash2, ZoomIn } from 'lucide-react'
import { Button, Modal, Spinner } from './ui'
import { instanceIcon, mediaUrl } from '../lib/utils'
import type { Instance } from '@shared/types'

/** The saved logo is 256x256: sharp on a 84 px card and on a 4K banner. */
const SIZE = 256

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Cuts the square an instance logo shows. The image is fitted to the square,
 * the slider zooms in and dragging moves the square over the image, so a wide
 * banner or a tall portrait can put the interesting part in the logo. The
 * source file is never modified: the cut is saved as a new transparent PNG.
 */
export function LogoEditor({
  open,
  instance,
  onClose,
  onSaved
}: {
  open: boolean
  instance: Instance
  onClose: () => void
  onSaved: (instance: Instance) => void
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const [source, setSource] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [zoom, setZoom] = useState(1)
  // Centre of the square, as a 0..1 point of the image.
  const [focus, setFocus] = useState({ x: 0.5, y: 0.5 })
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)

  const current = instanceIcon(instance)

  useEffect(() => {
    if (!open) return
    setSource(current ?? null)
    setZoom(1)
    setFocus({ x: 0.5, y: 0.5 })
    setLoaded(false)
  }, [open, instance.id])

  useEffect(() => {
    const canvas = canvasRef.current
    const image = imageRef.current
    if (!canvas || !image || !loaded) return
    const context = canvas.getContext('2d')
    if (!context) return
    // Cover fit first, the zoom scales it: 1 shows the largest square.
    const base = SIZE / Math.min(image.naturalWidth, image.naturalHeight)
    const scale = base * zoom
    const width = SIZE / scale
    const height = SIZE / scale
    const x = clamp(focus.x * image.naturalWidth - width / 2, 0, Math.max(0, image.naturalWidth - width))
    const y = clamp(focus.y * image.naturalHeight - height / 2, 0, Math.max(0, image.naturalHeight - height))
    context.clearRect(0, 0, SIZE, SIZE)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, x, y, width, height, 0, 0, SIZE, SIZE)
  }, [loaded, zoom, focus.x, focus.y])

  const pick = async (): Promise<void> => {
    try {
      const file = await window.api.app.pickFile([
        { name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }
      ])
      if (!file) return
      setSource(mediaUrl(file) ?? null)
      setLoaded(false)
      setZoom(1)
      setFocus({ x: 0.5, y: 0.5 })
    } catch {
      setSource(null)
    }
  }

  const drag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const image = imageRef.current
    const previous = dragRef.current
    if (!image || !loaded || !previous) return
    const box = event.currentTarget.getBoundingClientRect()
    if (!box.width || !box.height) return
    dragRef.current = { x: event.clientX, y: event.clientY }
    // Screen pixels -> canvas pixels -> image pixels, then as 0..1 of the image.
    const scale = (SIZE / Math.min(image.naturalWidth, image.naturalHeight)) * zoom
    const perX = SIZE / (box.width * scale * image.naturalWidth)
    const perY = SIZE / (box.height * scale * image.naturalHeight)
    setFocus((point) => ({
      x: clamp(point.x - (event.clientX - previous.x) * perX, 0, 1),
      y: clamp(point.y - (event.clientY - previous.y) * perY, 0, 1)
    }))
  }

  const save = async (): Promise<void> => {
    const canvas = canvasRef.current
    if (!canvas || !loaded) return
    setBusy(true)
    try {
      const updated = await window.api.instances.setLogo(instance.id, canvas.toDataURL('image/png'))
      onSaved(updated)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    setRemoving(true)
    try {
      const updated = await window.api.instances.setLogo(instance.id, null)
      onSaved(updated)
      onClose()
    } finally {
      setRemoving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Instance logo" size="sm">
      <div className="space-y-3">
        <div
          className="checker relative mx-auto flex touch-none items-center justify-center overflow-hidden rounded-xl border border-white/10"
          style={{ width: SIZE / 1.4, height: SIZE / 1.4 }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            dragRef.current = { x: event.clientX, y: event.clientY }
          }}
          onPointerMove={(event) => {
            if (!dragRef.current) return
            drag(event)
          }}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerCancel={() => {
            dragRef.current = null
          }}
        >
          <canvas
            ref={canvasRef}
            width={SIZE}
            height={SIZE}
            className="h-full w-full cursor-move"
            style={{ touchAction: 'none' }}
          />
          {!loaded && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-neutral-500">
              <ImagePlus size={22} />
              <span className="text-[10px]">Choose an image</span>
            </div>
          )}
          {source && (
            <img
              ref={imageRef}
              src={source}
              alt=""
              className="hidden"
              onLoad={() => setLoaded(true)}
              onError={() => setLoaded(false)}
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <ZoomIn size={12} className="shrink-0 text-neutral-500" />
          <input
            type="range"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            aria-label="Zoom"
            onChange={(event) => setZoom(Number(event.target.value))}
            className="h-1 w-full accent-[rgb(var(--accent))]"
          />
          <span className="tabular w-8 shrink-0 text-right text-[10px] text-neutral-500">
            {zoom.toFixed(1)}x
          </span>
        </div>

        <p className="text-[10px] leading-relaxed text-neutral-600">
          256x256 PNG. Drag to move the square, zoom to make it smaller. Transparent pixels stay
          transparent, and the original file is not touched.
        </p>

        <div className="flex flex-wrap justify-end gap-2">
          {(source || current) && (
            <Button variant="ghost" size="sm" onClick={() => void remove()} disabled={removing}>
              {removing ? <Spinner size={12} /> : <Trash2 size={12} />} Remove logo
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => void pick()}>
            <ImagePlus size={12} /> Choose image
          </Button>
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={!loaded || busy}>
            {busy ? <Spinner size={12} /> : null} Save logo
          </Button>
        </div>
      </div>
    </Modal>
  )
}
