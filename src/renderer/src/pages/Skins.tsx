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
  UploadCloud
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, Field, Modal, Segmented, Skeleton, Spinner, TextInput } from '../components/ui'
import { cn, mediaUrl, skinHead } from '../lib/utils'
import type { SkinLibraryEntry, SkinProfile } from '@shared/types'

type SkinModel = 'classic' | 'slim'

/** Renders the texture in a real WebGL viewer; textures arrive as data URLs. */
function SkinPreview({
  texture,
  model,
  cape,
  fallbackUrl
}: {
  texture?: string
  model: SkinModel
  cape?: string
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
  const [ready, setReady] = useState(false)
  const [rotating, setRotating] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!texture || !canvasRef.current) return
    let disposed = false
    setFailed(false)
    setReady(false)
    import('skinview3d')
      .then(async (mod) => {
        if (disposed || !canvasRef.current) return
        try {
          const viewer = new mod.SkinViewer({ canvas: canvasRef.current, width: 300, height: 360 })
          viewer.animation = new mod.IdleAnimation()
          viewer.autoRotate = true
          viewer.controls.enablePan = false
          viewer.controls.minDistance = 40
          viewer.controls.maxDistance = 120
          viewerRef.current = viewer as unknown as typeof viewerRef.current
          // Loading the texture after the viewer exists keeps init order predictable.
          await viewer.loadSkin(texture, { model: model === 'slim' ? 'slim' : 'default' })
          if (cape) await viewer.loadCape(cape, { backEquipment: 'cape' })
          else viewer.resetCape()
          if (!disposed) setReady(true)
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
  }, [texture, model, cape, attempt])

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
        className={cn('mx-auto h-[360px] w-[300px] transition-opacity', ready ? 'opacity-100' : 'opacity-0')}
      />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner size={20} className="text-accent" />
        </div>
      )}
      {ready && (
        <button
          onClick={() => setRotating((value) => !value)}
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

export function SkinsPage(): React.JSX.Element {
  const { activeAccount, refreshAccounts, toast } = useApp()
  const [profile, setProfile] = useState<SkinProfile | null>(null)
  const [library, setLibrary] = useState<SkinLibraryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [model, setModel] = useState<SkinModel>('classic')
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedTexture, setSelectedTexture] = useState<string | undefined>(undefined)
  const [renameEntry, setRenameEntry] = useState<SkinLibraryEntry | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [downloading, setDownloading] = useState(false)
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
  const activeCape = profile?.capes.find((entry) => entry.active)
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

  const pickFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.includes('png')) {
      toast('error', 'Skins must be PNG files (64x64 or 64x32).')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setPending(String(reader.result))
      setSelectedId(null)
    }
    reader.readAsDataURL(file)
    event.target.value = ''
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
    setBusy(true)
    try {
      const saved = await window.api.skins.save({ name, model, dataUrl: pending })
      setLibrary(saved)
      setPending(null)
      setSaveOpen(false)
      await load(true)
      toast('success', `Saved “${name}” to My Skins`)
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
      await window.api.skins.upload(entry.dataUrl, entry.model)
      setSelectedId(null)
      await load(true)
      toast('success', 'Skin updated on Minecraft')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not apply this skin')
      void refreshAccounts()
    } finally {
      setBusy(false)
    }
  }

  const apply = async (): Promise<void> => {
    if (isOffline) {
      if (pending) {
        setBusy(true)
        try {
          const saved = await window.api.skins.save({ name: `Skin ${library.length + 1}`, model, dataUrl: pending })
          const newest = saved[0]
          if (newest) await window.api.skins.equip(newest.id)
          setPending(null)
          setSelectedId(null)
          await load(true)
          toast('success', 'Skin equipped — applied next time you play')
        } catch (error) {
          toast('error', error instanceof Error ? error.message : 'Could not equip this skin')
        } finally {
          setBusy(false)
        }
        return
      }
      if (selectedEntry) {
        await equip(selectedEntry)
        return
      }
      toast('info', 'Choose a skin file or pick one from My Skins.')
      return
    }

    if (pending) {
      setBusy(true)
      try {
        await window.api.skins.upload(pending, model)
        setPending(null)
        await load(true)
        toast('success', 'Skin updated on Minecraft')
      } catch (error) {
        toast('error', error instanceof Error ? error.message : 'Could not update your skin')
        void refreshAccounts()
      } finally {
        setBusy(false)
      }
      return
    }
    if (selectedEntry) {
      await applyToMinecraft(selectedEntry)
      return
    }
    toast('info', 'Choose a skin file first.')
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
      if (isOffline) await load(true)
      toast(
        'success',
        isOffline ? 'Model updated for this skin' : 'Model saved — upload the skin again to change it on Minecraft'
      )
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

  const setCape = async (capeId: string): Promise<void> => {
    try {
      await window.api.skins.setCape(capeId)
      toast('success', 'Cape equipped')
      await load(true)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not equip that cape')
      void refreshAccounts()
    }
  }

  const modelHint = isOffline
    ? 'Saved with the skin. Local skins follow the model you pick here.'
    : 'Applied the next time you upload a skin. Existing skins keep their model.'
  const applyLabel = isOffline ? 'Equip' : 'Apply to Minecraft'

  return (
    <div className="px-6 py-5">
      <div className="mb-5">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white">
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
              <div className="checker mb-3 flex items-center justify-center overflow-hidden rounded-xl border border-white/5">
                {loading ? (
                  <Skeleton className="h-[360px] w-full" />
                ) : (
                  <SkinPreview
                    texture={texture}
                    model={previewModel}
                    cape={activeCape?.textureDataUrl ?? activeCape?.url}
                    fallbackUrl={skinHead(activeAccount.uuid, 160)}
                  />
                )}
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
                <Button variant="primary" size="sm" className="flex-1" onClick={() => fileRef.current?.click()}>
                  <UploadCloud size={12} /> Choose skin
                </Button>
                <Button variant="secondary" size="sm" onClick={openSave} disabled={busy || !pending}>
                  <Save size={12} /> Save
                </Button>
              </div>
              <div className="mt-2 flex gap-2">
                <Button
                  variant="success"
                  size="sm"
                  className="flex-1"
                  onClick={() => void apply()}
                  disabled={busy || (!pending && !selectedEntry)}
                >
                  {busy ? <Spinner size={12} /> : <Check size={12} />} {applyLabel}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void downloadSkin()}
                  disabled={downloading || !texture}
                  title="Save the previewed skin as a PNG file"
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
                <ImageIcon size={11} className="mt-0.5 shrink-0" />
                {isOffline
                  ? 'Local skins are shipped with the game when you press Play and apply on supported versions (1.6+). Servers may still show the default skin.'
                  : 'PNG only, 64x64 or 64x32. Slim skins need the narrow arm layout.'}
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

              {!isOffline && (
                <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <p className="text-xs font-semibold text-neutral-200">Capes</p>
                    {loading ? <Skeleton className="h-4 w-16" /> : <Badge>{profile?.capes.length ?? 0} owned</Badge>}
                  </div>
                  {loading ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <Skeleton className="h-[86px]" />
                      <Skeleton className="h-[86px]" />
                      <Skeleton className="h-[86px]" />
                    </div>
                  ) : profile?.capes.length ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {profile.capes.map((cape) => (
                        <button
                          key={cape.id}
                          onClick={() => void setCape(cape.id)}
                          className={cn(
                            'overflow-hidden rounded-xl border text-left transition-colors',
                            cape.active
                              ? 'border-accent/50 bg-accent/[0.04]'
                              : 'border-white/5 hover:border-white/15 hover:bg-white/[0.02]'
                          )}
                        >
                          <div className="checker flex h-[62px] items-center justify-center">
                            <CapePreview
                              texture={cape.textureDataUrl}
                              url={cape.url}
                              className="h-[62px] w-[39px]"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                            <span className="truncate text-[10px] text-neutral-300">{cape.alias}</span>
                            {cape.active ? (
                              <Badge color="accent">Equipped</Badge>
                            ) : (
                              <span className="text-[9px] text-neutral-600">Equip</span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="py-4 text-center text-[11px] text-neutral-500">
                      No capes on this account. Capes come from Mojang events and Marketplace rewards.
                    </p>
                  )}
                </div>
              )}

              <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200">
                    <Sparkles size={12} className="text-accent" /> My Skins
                  </p>
                  <span className="text-[10px] text-neutral-600">
                    {library.length ? `${library.length} saved locally` : 'Empty'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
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
                          className="checker flex h-[104px] w-full items-center justify-center"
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

                {isOffline && (
                  <p className="mt-3 rounded-lg border border-white/5 bg-ink-750/60 px-2.5 py-2 text-[10px] leading-relaxed text-neutral-500">
                    Capes are tied to Microsoft accounts, so offline accounts use local skins only. Nothing here claims
                    official cape ownership.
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
