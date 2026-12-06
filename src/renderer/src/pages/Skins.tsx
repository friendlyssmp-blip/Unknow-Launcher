import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Pencil,
  RefreshCw,
  Save,
  Shirt,
  Sparkles,
  Trash2,
  UploadCloud,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, Field, Modal, Segmented, Skeleton, Spinner, TextInput, Toggle } from '../components/ui'
import { cn, mediaUrl, skinHead } from '../lib/utils'
import unknowCapeTexture from '../assets/capes/unknow-cape.png'
import type { SkinLibraryEntry, SkinProfile } from '@shared/types'

type SkinModel = 'classic' | 'slim'

/**
 * Renders the texture in a real WebGL viewer. The scene is created once and
 * only the texture/geometry changes afterwards, so switching skins or model
 * never recreates the renderer or resets the rotation angle.
 */
function SkinPreview({
  texture,
  model,
  cape,
  backEquipment = 'cape',
  rotating,
  onRotate,
  fallbackUrl
}: {
  texture?: string
  model: SkinModel
  cape?: string
  backEquipment?: 'cape' | 'elytra'
  rotating: boolean
  onRotate: () => void
  fallbackUrl?: string
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewerRef = useRef<{
    dispose: () => void
    autoRotateSpeed: number
    loadSkin: (texture: string, options: { model: string }) => Promise<void>
    loadCape: (texture: string, options: { backEquipment: string }) => Promise<void>
    resetCape: () => void
  } | null>(null)
  const [failed, setFailed] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let disposed = false
    setFailed(false)
    setMounted(false)
    import('skinview3d')
      .then((mod) => {
        if (disposed || !canvasRef.current) return
        try {
          const viewer = new mod.SkinViewer({ canvas: canvasRef.current, width: 300, height: 360 })
          viewer.animation = new mod.IdleAnimation()
          viewer.autoRotate = true
          viewer.autoRotateSpeed = 0.8
          viewer.controls.enablePan = false
          viewer.controls.minDistance = 40
          viewer.controls.maxDistance = 120
          viewerRef.current = viewer as unknown as typeof viewerRef.current
          setMounted(true)
        } catch {
          if (!disposed) setFailed(true)
        }
      })
      .catch(() => setFailed(true))
    return () => {
      disposed = true
      viewerRef.current?.dispose()
      viewerRef.current = null
    }
  }, [attempt])

  // Texture updates only: the camera, rotation and animation stay untouched.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !mounted || !texture) return
    let active = true
    viewer
      .loadSkin(texture, { model: model === 'slim' ? 'slim' : 'default' })
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [texture, model, mounted])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !mounted) return
    if (cape) void viewer.loadCape(cape, { backEquipment }).catch(() => undefined)
    else viewer.resetCape()
  }, [cape, backEquipment, mounted])

  useEffect(() => {
    if (viewerRef.current) viewerRef.current.autoRotateSpeed = rotating ? 0.8 : 0
  }, [rotating])

  if (failed) {
    return (
      <div className="flex h-[360px] flex-col items-center justify-center gap-3">
        {texture ? (
          <img
            src={texture}
            alt="Skin texture"
            className="h-40 w-40 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
        ) : fallbackUrl ? (
          <img src={fallbackUrl} alt="Skin" className="h-40 object-contain" />
        ) : (
          <Shirt size={36} className="text-neutral-700" />
        )}
        <p className="text-[10px] text-neutral-600">3D preview unavailable — showing 2D texture</p>
        <Button size="xs" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
          <RefreshCw size={11} /> Retry 3D
        </Button>
      </div>
    )
  }

  return (
    <div className="relative h-[360px] w-full">
      <canvas
        ref={canvasRef}
        className={cn('mx-auto h-[360px] w-[300px] transition-opacity', mounted ? 'opacity-100' : 'opacity-0')}
      />
      {!mounted && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner size={20} className="text-accent" />
        </div>
      )}
      {mounted && (
        <button
          onClick={onRotate}
          className="absolute bottom-1 right-1 rounded-md bg-black/40 px-2 py-1 text-[10px] text-neutral-300 transition-colors hover:bg-black/60"
        >
          {rotating ? 'Pause rotation' : 'Rotate'}
        </button>
      )}
    </div>
  )
}

/**
 * Cape sheets are 64x32 textures where the cape panel is a 10x16 block at 0,0.
 * Scaling the sheet by 6.4 on both axes crops exactly that panel.
 */
function CapePreview({ texture, url, className }: { texture?: string; url?: string; className?: string }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  const source = texture ?? url
  if (!source || failed) {
    return (
      <div className={cn('flex items-center justify-center', className)}>
        <Shirt size={18} className="text-neutral-700" />
      </div>
    )
  }
  return (
    <div className={cn('relative overflow-hidden rounded-md', className)}>
      <div
        role="img"
        aria-label="Cape"
        className="h-full w-full"
        style={{
          backgroundImage: `url("${source}")`,
          // 64x32 sheet: the cape panel is 10x16, so 640% x 200% shows exactly it.
          backgroundSize: '640% 200%',
          backgroundPosition: '0 0',
          backgroundRepeat: 'no-repeat',
          imageRendering: 'pixelated'
        }}
      />
      {!texture && (
        <img src={source} alt="" className="hidden" onError={() => setFailed(true)} />
      )}
    </div>
  )
}

/**
 * The elytra mesh samples the wing area at (22, 0), while a cape draws its art
 * at (0, 0). This copies the cape art into the wing area, so any selected cape
 * can be worn as an elytra instead of only the bundled elytra sheet.
 *
 * A texture that cannot be copied (a cross-origin http URL, for example) falls
 * back to the cape sheet itself.
 */
function useElytraSheet(source?: string): string | undefined {
  const [sheet, setSheet] = useState<string | undefined>(undefined)

  useEffect(() => {
    setSheet(undefined)
    if (!source) return
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 32
      const context = canvas.getContext('2d')
      if (!context) {
        setSheet(source)
        return
      }
      context.imageSmoothingEnabled = false
      // Cape panel 10x16 at 0,0 → elytra wing area 10x20 at 22,0.
      try {
        context.drawImage(image, 0, 0, 10, 16, 22, 0, 10, 20)
        setSheet(canvas.toDataURL('image/png'))
      } catch {
        setSheet(source)
      }
    }
    image.onerror = () => {
      if (!cancelled) setSheet(source)
    }
    image.src = source
    return () => {
      cancelled = true
    }
  }, [source])

  return sheet
}

export function SkinsPage(): React.JSX.Element {
  const { activeAccount, refreshAccounts, toast } = useApp()
  const [profile, setProfile] = useState<SkinProfile | null>(null)
  const [library, setLibrary] = useState<SkinLibraryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [model, setModel] = useState<SkinModel>('classic')
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** Cape being changed; the tile that was clicked shows the spinner. */
  const [capeBusy, setCapeBusy] = useState<string | null>(null)
  /** Launcher cape previewed instead of the account one; only one is worn. */
  const [launcherCape, setLauncherCape] = useState(false)
  /** Wear whichever cape is selected on the elytra mesh. */
  const [elytra, setElytra] = useState(false)
  /** Owned here so the pause button sits under the player, next to Elytra. */
  const [rotating, setRotating] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedTexture, setSelectedTexture] = useState<string | undefined>(undefined)
  const [renameEntry, setRenameEntry] = useState<SkinLibraryEntry | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [validating, setValidating] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const isOffline = activeAccount?.type === 'offline'

  const load = async (silent = false): Promise<void> => {
    if (!silent) setLoading(true)
    try {
      const [skinProfile, saved] = await Promise.all([window.api.skins.profile(), window.api.skins.library()])
      setProfile(skinProfile)
      setLibrary(saved)
      setModel(skinProfile.model)
      if (!saved.some((entry) => entry.id === selectedId)) setSelectedId(null)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load your skin')
      void refreshAccounts()
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [activeAccount?.id])

  const selectedEntry = library.find((entry) => entry.id === selectedId) ?? null

  useEffect(() => {
    if (!selectedEntry) {
      setSelectedTexture(undefined)
      return
    }
    let cancelled = false
    void window.api.skins
      .texture(selectedEntry.id)
      .then((texture) => {
        if (!cancelled) setSelectedTexture(texture)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [selectedEntry?.id])

  const previewModel: SkinModel = pending ? model : (selectedEntry?.model ?? model)
  const activeCape = launcherCape ? undefined : profile?.capes.find((entry) => entry.active)
  const capeTexture = launcherCape ? unknowCapeTexture : (activeCape?.textureDataUrl ?? activeCape?.url)
  const capeSelected = Boolean(capeTexture)
  const elytraSheet = useElytraSheet(elytra ? capeTexture : undefined)
  const texture = pending ?? selectedTexture ?? profile?.textureDataUrl
  const statusLabel = pending
    ? 'New skin — not saved yet'
    : selectedEntry
      ? `Previewing “${selectedEntry.name}”`
      : profile?.textureDataUrl
        ? isOffline
          ? 'Equipped locally'
          : 'Current Minecraft skin'
        : 'No skin selected'

  const applyToMinecraftData = async (dataUrl: string, skinModel: SkinModel): Promise<void> => {
    const previousTexture = profile?.textureDataUrl
    const previousModel = profile?.model ?? 'classic'
    await window.api.skins.upload(dataUrl, skinModel)
    await load(true)
    toast(
      'success',
      'Skin applied to Minecraft',
      previousTexture
        ? {
            label: 'Undo',
            run: () => {
              void window.api.skins
                .upload(previousTexture, previousModel)
                .then(() => load(true))
                .catch((error: unknown) =>
                  toast('error', error instanceof Error ? error.message : 'Could not restore the previous skin')
                )
            }
          }
        : undefined
    )
  }

  const saveAndEquip = async (dataUrl: string, skinModel: SkinModel, name: string): Promise<void> => {
    const previous = library.find((entry) => entry.equipped) ?? null
    const saved = await window.api.skins.save({ name, model: skinModel, dataUrl })
    setLibrary(saved)
    const newest = saved[0]
    if (newest) setLibrary(await window.api.skins.equip(newest.id))
    setPending(null)
    setSelectedId(null)
    await load(true)
    toast(
      'success',
      'Skin equipped — applied next time you play',
      previous
        ? {
            label: 'Undo',
            run: () => {
              void window.api.skins.equip(previous.id).then(() => load(true)).catch(() => undefined)
            }
          }
        : undefined
    )
  }

  /** Choosing a skin applies it right away: no extra confirmation step. */
  const autoApply = async (dataUrl: string, skinModel: SkinModel, name: string): Promise<void> => {
    setBusy(true)
    try {
      if (isOffline) await saveAndEquip(dataUrl, skinModel, name)
      else await applyToMinecraftData(dataUrl, skinModel)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not apply this skin')
      void refreshAccounts()
    } finally {
      setBusy(false)
    }
  }

  const pickFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.includes('png') && !/\.png$/i.test(file.name)) {
      toast('error', 'Skins must be PNG files. Export your skin as a 64x64 PNG.')
      return
    }
    setValidating(true)
    const reader = new FileReader()
    reader.onload = () => {
      void (async () => {
        try {
          // The main process converts 64x32 and HD sheets to 64x64 RGBA.
          const normalized = await window.api.skins.normalize(String(reader.result))
          setPending(normalized.dataUrl)
          setSelectedId(null)
          if (normalized.note) toast('info', normalized.note)
          await autoApply(normalized.dataUrl, model, selectedEntry?.name ?? `Skin ${library.length + 1}`)
        } catch (error) {
          toast('error', error instanceof Error ? error.message : 'That image is not a valid skin')
        } finally {
          setValidating(false)
        }
      })()
    }
    reader.onerror = () => {
      setValidating(false)
      toast('error', 'Could not read that file.')
    }
    reader.readAsDataURL(file)
  }

  const openSave = (): void => {
    if (!pending) {
      toast('info', 'Choose a skin file first.')
      return
    }
    setSaveName(`Skin ${library.length + 1}`)
    setSaveOpen(true)
  }

  const confirmSave = async (): Promise<void> => {
    if (!pending) return
    const name = saveName.trim() || `Skin ${library.length + 1}`
    const dataUrl = pending
    setBusy(true)
    try {
      const saved = await window.api.skins.save({ name, model, dataUrl })
      setLibrary(saved)
      setPending(null)
      setSaveOpen(false)
      await load(true)
      if (isOffline) {
        // The saved entry is what gets equipped, so nothing is uploaded.
        const newest = saved[0]
        if (newest) setLibrary(await window.api.skins.equip(newest.id))
        await load(true)
        toast('success', `Saved “${name}” and equipped`)
      } else {
        // Saving also applies, exactly like choosing a file does.
        await applyToMinecraftData(dataUrl, model)
      }
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save this skin')
    } finally {
      setBusy(false)
    }
  }

  const downloadSkin = async (): Promise<void> => {
    if (!texture || !/^data:image\//i.test(texture)) {
      toast('info', 'Load a skin before downloading it.')
      return
    }
    setDownloading(true)
    try {
      const saved = await window.api.skins.download({
        dataUrl: texture,
        name: selectedEntry?.name ?? activeAccount?.username ?? 'skin'
      })
      if (saved) toast('success', 'Skin saved as a PNG file')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the skin file')
    } finally {
      setDownloading(false)
    }
  }

  const equip = async (entry: SkinLibraryEntry): Promise<void> => {
    setBusy(true)
    try {
      const updated = await window.api.skins.equip(entry.id)
      setLibrary(updated)
      setSelectedId(entry.id)
      await load(true)
      toast('success', `“${entry.name}” equipped — applied next time you play`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not equip that skin')
    } finally {
      setBusy(false)
    }
  }

  const applyToMinecraft = async (entry: SkinLibraryEntry): Promise<void> => {
    if (!entry.dataUrl) {
      toast('error', 'This local skin has no image data to upload.')
      return
    }
    setBusy(true)
    try {
      await applyToMinecraftData(entry.dataUrl, entry.model)
      setSelectedId(null)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not apply this skin')
      void refreshAccounts()
    } finally {
      setBusy(false)
    }
  }

  const changeModel = async (value: SkinModel): Promise<void> => {
    // The preview always follows the toggle, even before a skin is saved.
    setModel(value)
    if (pending) return
    const target = selectedEntry ?? (isOffline ? (library.find((entry) => entry.equipped) ?? null) : null)
    if (!target) {
      if (!isOffline) toast('info', 'Model set for the preview — press Apply to Minecraft to upload it.')
      return
    }
    if (target.model === value) return
    try {
      const updated = await window.api.skins.setModel(target.id, value)
      setLibrary(updated)
      await load(true)
      // Microsoft skins carry the model with the upload, so re-apply it now.
      const texture = isOffline ? undefined : await window.api.skins.texture(target.id).catch(() => undefined)
      if (texture) await applyToMinecraftData(texture, value)
      else toast('success', isOffline ? 'Model updated for this skin' : 'Model saved')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not update the model')
    }
  }

  const removeEntry = async (entry: SkinLibraryEntry): Promise<void> => {
    try {
      setLibrary(await window.api.skins.remove(entry.id))
      if (selectedId === entry.id) setSelectedId(null)
      await load(true)
      toast('info', `Removed “${entry.name}”`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not remove that skin')
    }
  }

  const submitRename = async (): Promise<void> => {
    if (!renameEntry) return
    try {
      setLibrary(await window.api.skins.rename(renameEntry.id, renameValue))
      setRenameEntry(null)
      toast('success', 'Skin renamed')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not rename that skin')
    }
  }

  /**
   * Clicking the equipped cape removes it; any other click equips it. The
   * border and the check follow the click at once, and a failed request puts
   * the previous state back instead of leaving a lie on screen.
   */
  const toggleCape = async (capeId: string): Promise<void> => {
    if (capeBusy) return
    const before = profile
    const active = profile?.capes.find((cape) => cape.active) ?? null
    const next = active?.id === capeId ? null : capeId
    setCapeBusy(capeId)
    if (profile) {
      setProfile({
        ...profile,
        capes: profile.capes.map((cape) => ({ ...cape, active: cape.id === next }))
      })
    }
    try {
      await window.api.skins.setCape(next)
      // No re-read here: the click already flipped the tile, and asking for the
      // profile again inside the same minute is exactly what the skin service
      // rate-limits (the second error the user saw over a finished change).
      toast('success', next ? 'Cape equipped' : 'Cape removed')
    } catch (error) {
      if (before) setProfile(before)
      toast('error', error instanceof Error ? error.message : 'Could not change your cape')
      void refreshAccounts()
    } finally {
      setCapeBusy(null)
    }
  }

  /**
   * One cape is selected at a time: the launcher cape or one account cape.
   * Clicking the account cape the launcher cape hides only brings it back,
   * because re-equipping an active cape would spend the one-change-per-minute
   * allowance for nothing.
   */
  const selectCape = async (entry: { kind: 'account' | 'launcher'; id: string }): Promise<void> => {
    if (entry.kind === 'launcher') {
      setLauncherCape((value) => !value)
      return
    }
    if (launcherCape) {
      setLauncherCape(false)
      if (profile?.capes.some((cape) => cape.active && cape.id === entry.id)) return
    }
    await toggleCape(entry.id)
  }

  useEffect(() => {
    if (!capeSelected) setElytra(false)
  }, [capeSelected])

  const modelHint = isOffline
    ? 'Saved with the skin. Local skins follow the model you pick here.'
    : 'Changing the model applies it right away on Microsoft accounts.'

  return (
    <div className="px-6 py-5">
      <div className="mb-5">
        <h1 className="flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-white">
          <Shirt size={19} className="text-accent" /> Skins
        </h1>
        <p className="mt-0.5 text-xs text-neutral-500">
          Preview in 3D, keep a library of skins and equip capes on Microsoft accounts.
        </p>
      </div>

      {!activeAccount ? (
        <EmptyState
          icon={<Shirt size={26} />}
          title="No account selected"
          description="Add a Microsoft or offline account in the top bar to manage skins."
        />
      ) : (
        <>
          {activeAccount.needsReauth && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-300">
              <RefreshCw size={13} /> Session expired — sign in with Microsoft again from the account menu.
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
            <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
              <div className="mb-3 overflow-hidden rounded-xl border border-white/5">
                <div className="checker flex items-center justify-center">
                  {loading ? (
                    <Skeleton className="h-[360px] w-full" />
                  ) : (
                    <SkinPreview
                      texture={texture}
                      model={previewModel}
                      cape={elytra ? (elytraSheet ?? capeTexture) : capeTexture}
                      backEquipment={elytra ? 'elytra' : 'cape'}
                      rotating={rotating}
                      onRotate={() => setRotating((value) => !value)}
                      fallbackUrl={skinHead(activeAccount.uuid, 160)}
                    />
                  )}
                </div>
                {/* Right under the player: the elytra switch, then Pause. */}
                <div className="flex items-center justify-between gap-2 border-t border-white/5 bg-ink-850 px-2.5 py-1.5">
                  <label
                    className="flex cursor-pointer items-center gap-2 text-[10.5px] text-neutral-400"
                    title={capeSelected ? 'Wear the selected cape as an elytra' : 'Choose a cape first'}
                  >
                    <Toggle checked={elytra} onChange={setElytra} disabled={!capeSelected} />
                    Elytra
                  </label>
                  <button
                    onClick={() => setRotating((value) => !value)}
                    className="rounded-md bg-black/40 px-2 py-1 text-[10px] text-neutral-300 transition-colors hover:bg-black/60"
                  >
                    {rotating ? 'Pause rotation' : 'Rotate'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <p className="max-w-[160px] truncate text-sm font-semibold text-white">{activeAccount.username}</p>
                <Badge color={isOffline ? 'yellow' : 'green'}>{isOffline ? 'Offline' : 'Microsoft'}</Badge>
                <Badge color={previewModel === 'slim' ? 'purple' : 'neutral'}>
                  {previewModel === 'slim' ? 'Slim' : 'Classic'}
                </Badge>
              </div>
              <p className="mt-0.5 text-[10.5px] text-neutral-500">{statusLabel}</p>

              <div className="mt-3 flex gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy || validating}
                >
                  {validating || busy ? <Spinner size={12} /> : <UploadCloud size={12} />}
                  {validating ? 'Checking image...' : 'Choose skin'}
                </Button>
                <Button variant="secondary" size="sm" onClick={openSave} disabled={busy || !pending}>
                  <Save size={12} /> Save
                </Button>
              </div>
              <div className="mt-2 flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1"
                  onClick={() => void downloadSkin()}
                  disabled={downloading || !texture}
                  title="Save the previewed skin as a 64x64 PNG file"
                >
                  {downloading ? <Spinner size={12} /> : <Download size={12} />} Download skin
                </Button>
                {(pending || selectedEntry) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setPending(null)
                      setSelectedId(null)
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/png" className="hidden" onChange={pickFile} />

              <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-relaxed text-neutral-600">
                <Check size={11} className="mt-0.5 shrink-0 text-emerald-500" />
                {isOffline
                  ? 'Choosing a skin equips it immediately. Local skins ship with the game when you press Play; servers may still show the default skin.'
                  : 'Choosing a skin applies it immediately. 64x32 and HD files are converted to the 64x64 PNG Minecraft requires.'}
              </p>
              <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-neutral-600">
                <ImageIcon size={11} className="mt-0.5 shrink-0" />
                PNG only. Slim skins need the narrow arm layout.
              </p>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
                <p className="mb-2 text-xs font-semibold text-neutral-200">Skin model</p>
                <Segmented
                  value={model}
                  onChange={(value) => void changeModel(value)}
                  options={[
                    { value: 'classic', label: 'Classic' },
                    { value: 'slim', label: 'Slim' }
                  ]}
                />
                <p className="mt-2 text-[10px] leading-relaxed text-neutral-600">{modelHint}</p>
              </div>

              <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <p className="text-xs font-semibold text-neutral-200">Capes</p>
                  {loading ? (
                    <Skeleton className="h-4 w-16" />
                  ) : (
                    <Badge>{(profile?.capes.length ?? 0) + 1} available</Badge>
                  )}
                </div>
                {loading ? (
                  <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(120px,132px))]">
                    <Skeleton className="h-[124px]" />
                    <Skeleton className="h-[124px]" />
                    <Skeleton className="h-[124px]" />
                  </div>
                ) : (
                  <>
                    {/* One list and one selection: account capes and the launcher
                        cape share the same menu instead of two cape panels. */}
                    <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(120px,132px))]">
                      {[
                        ...(profile?.capes ?? []).map((cape) => ({
                          kind: 'account' as const,
                          id: cape.id,
                          name: cape.alias,
                          texture: cape.textureDataUrl,
                          url: cape.url,
                          active: !launcherCape && cape.active
                        })),
                        {
                          kind: 'launcher' as const,
                          id: 'unknow',
                          name: 'Unknow Cape',
                          texture: unknowCapeTexture,
                          url: undefined,
                          active: launcherCape
                        }
                      ].map((entry) => {
                        const working = capeBusy === entry.id
                        const account = entry.kind === 'account'
                        return (
                          <button
                            key={`${entry.kind}-${entry.id}`}
                            onClick={() => void selectCape(entry)}
                            aria-pressed={entry.active}
                            disabled={Boolean(capeBusy)}
                            title={
                              entry.active
                                ? account
                                  ? `${entry.name} — equipped. Click again to remove it.`
                                  : `${entry.name} — shown on the model. Click again to put the account cape back.`
                                : account
                                  ? `Equip ${entry.name}`
                                  : `Show ${entry.name} on the model`
                            }
                            className={cn(
                              'flex w-full flex-col items-center overflow-hidden rounded-xl border text-center transition-colors',
                              'disabled:cursor-default disabled:opacity-70',
                              entry.active
                                ? 'border-accent/60 bg-accent/[0.06] ring-1 ring-accent/40'
                                : 'border-white/5 hover:border-white/15 hover:bg-white/[0.02]'
                            )}
                          >
                            <div className="checker relative flex h-[72px] w-full items-center justify-center overflow-hidden">
                              <CapePreview
                                texture={entry.texture}
                                url={entry.url}
                                className="h-[68px] w-[43px] object-contain"
                              />
                              {working && (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/50">
                                  <Spinner size={14} />
                                </span>
                              )}
                              {entry.active && !working && (
                                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-ink-950">
                                  <Check size={10} strokeWidth={3} />
                                </span>
                              )}
                            </div>
                            <div className="flex w-full items-center justify-between gap-1 px-2 py-1.5">
                              <span className="truncate text-[10px] text-neutral-300">{entry.name}</span>
                              {entry.active ? (
                                <span className="flex shrink-0 items-center gap-1 text-[9px] font-medium text-accent">
                                  {account && <X size={9} />} {account ? 'Remove' : 'Showing'}
                                </span>
                              ) : (
                                <span className="shrink-0 text-[9px] text-neutral-600">
                                  {account ? 'Equip' : 'Preview'}
                                </span>
                              )}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                    <p className="mt-2 text-[10px] leading-relaxed text-neutral-600">
                      Unknow Cape ships with the launcher and works on offline accounts too.{' '}
                      {isOffline
                        ? 'Offline accounts cannot own Microsoft capes.'
                        : 'Minecraft still only renders the cape your Microsoft account owns; this chooses what the preview wears.'}{' '}
                      Source: friendlyssmp-blip/Unknow-Launcher-cosmetics (CC BY 4.0).
                    </p>
                  </>
                )}
              </div>

              <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200">
                    <Sparkles size={12} className="text-accent" /> My Skins
                  </p>
                  <span className="text-[10px] text-neutral-600">
                    {library.length ? `${library.length} saved locally` : 'Empty'}
                  </span>
                </div>

                <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(132px,152px))]">
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="flex h-[132px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-ink-750/60 text-neutral-400 transition-colors hover:border-accent/50 hover:text-accent"
                  >
                    <UploadCloud size={18} />
                    <span className="text-[10px] font-medium">Choose file</span>
                  </button>
                  <button
                    onClick={openSave}
                    className="flex h-[132px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-ink-750/60 text-neutral-400 transition-colors hover:border-accent/50 hover:text-accent"
                  >
                    <Save size={18} />
                    <span className="text-[10px] font-medium">Save current</span>
                  </button>

                  {library.map((entry) => {
                    const active = entry.id === selectedId
                    return (
                      <div
                        key={entry.id}
                        className={cn(
                          'group relative overflow-hidden rounded-xl border bg-ink-750 transition-colors',
                          active
                            ? 'border-accent ring-1 ring-accent/50'
                            : entry.equipped
                              ? 'border-emerald-500/40'
                              : 'border-white/5 hover:border-white/20'
                        )}
                      >
                        <button
                          onClick={() => {
                            setPending(null)
                            setSelectedId(active ? null : entry.id)
                          }}
                          onDoubleClick={() => void (isOffline ? equip(entry) : applyToMinecraft(entry))}
                          className="checker flex h-[104px] w-full items-center justify-center overflow-hidden"
                          title={entry.name}
                        >
                          {entry.dataUrl ? (
                            <img
                              src={entry.dataUrl}
                              alt={entry.name}
                              className="h-full object-contain"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          ) : entry.file ? (
                            <img
                              src={mediaUrl(entry.file)}
                              alt={entry.name}
                              className="h-full object-contain"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          ) : (
                            <Shirt size={20} className="text-neutral-700" />
                          )}
                        </button>
                        {entry.equipped && (
                          <span className="absolute left-1 top-1 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-medium text-emerald-300">
                            Equipped
                          </span>
                        )}
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center gap-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                          <button
                            onClick={() => void (isOffline ? equip(entry) : applyToMinecraft(entry))}
                            title={isOffline ? 'Equip' : 'Apply to Minecraft'}
                            className="rounded-md bg-black/70 p-1.5 text-neutral-300 hover:text-accent"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            onClick={() => {
                              setRenameEntry(entry)
                              setRenameValue(entry.name)
                            }}
                            title="Rename"
                            className="rounded-md bg-black/70 p-1.5 text-neutral-300 hover:text-white"
                          >
                            <Pencil size={12} />
                          </button>
                          {entry.file && (
                            <button
                              onClick={() => void window.api.skins.openFile(entry.id)}
                              title="Open file"
                              className="rounded-md bg-black/70 p-1.5 text-neutral-300 hover:text-white"
                            >
                              <FolderOpen size={12} />
                            </button>
                          )}
                          <button
                            onClick={() => void removeEntry(entry)}
                            title="Delete"
                            className="rounded-md bg-black/70 p-1.5 text-neutral-300 hover:text-red-400"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                          <span className="truncate text-[10px] text-neutral-300">{entry.name}</span>
                          <span className="shrink-0 text-[9px] uppercase tracking-wide text-neutral-600">
                            {entry.model}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {library.length === 0 && (
                  <p className="mt-3 text-[10.5px] leading-relaxed text-neutral-600">
                    No saved skins yet. Choose a PNG and press <span className="text-neutral-400">Save</span> to keep it
                    here — {isOffline ? 'equipped skins are applied when you launch.' : 'saved skins upload in one click.'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Save skin" size="sm">
        <div className="space-y-4">
          <Field label="Name" hint="Shown in My Skins for this account.">
            <TextInput
              value={saveName}
              onChange={(event) => setSaveName(event.target.value)}
              maxLength={48}
              autoFocus
              placeholder="My skin"
              onKeyDown={(event) => {
                if (event.key === 'Enter') void confirmSave()
              }}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void confirmSave()} disabled={busy || !saveName.trim()}>
              {busy ? <Spinner size={12} /> : <Save size={12} />} Save skin
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(renameEntry)} onClose={() => setRenameEntry(null)} title="Rename skin" size="sm">
        <div className="space-y-4">
          <Field label="Name" hint="Shown only in My Skins.">
            <TextInput
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              maxLength={48}
              autoFocus
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submitRename()
              }}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRenameEntry(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void submitRename()} disabled={!renameValue.trim()}>
              Save name
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
