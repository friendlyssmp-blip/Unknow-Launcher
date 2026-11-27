import { useEffect, useRef, useState } from 'react'
import { Download, Image as ImageIcon, Save, Shirt, Sparkles, Trash2, UploadCloud } from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, Skeleton, Spinner } from '../components/ui'
import { cn, skinHead } from '../lib/utils'
import type { SkinLibraryEntry, SkinProfile } from '@shared/types'

function SkinPreview({ skinUrl, model, uuid }: { skinUrl: string; model: 'classic' | 'slim'; uuid?: string }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let viewer: { dispose: () => void; loadSkin: (url: string, options: { model: string }) => Promise<void>; autoRotate: boolean; autoRotateSpeed: number; animation: unknown } | null = null
    let disposed = false
    setFailed(false)
    import('skinview3d')
      .then((mod) => {
        if (disposed || !canvasRef.current) return
        const instance = new mod.SkinViewer({ canvas: canvasRef.current, width: 260, height: 320 })
        instance.autoRotate = true
        instance.autoRotateSpeed = 0.7
        instance.animation = new mod.IdleAnimation()
        viewer = instance as unknown as typeof viewer
        instance.loadSkin(skinUrl, { model: model === 'slim' ? 'slim' : 'default' }).catch(() => setFailed(true))
      })
      .catch(() => setFailed(true))
    return () => {
      disposed = true
      viewer?.dispose()
    }
  }, [skinUrl, model])

  if (failed) {
    return (
      <div className="flex h-[320px] flex-col items-center justify-center">
        {uuid ? (
          <img src={`https://mc-heads.net/body/${uuid.replace(/-/g, '')}/right`} alt="Skin preview" className="h-[280px] object-contain" />
        ) : (
          <Shirt size={40} className="text-neutral-700" />
        )}
        <p className="mt-2 text-[10px] text-neutral-600">3D preview unavailable · showing 2D render</p>
      </div>
    )
  }

  return <canvas ref={canvasRef} className="mx-auto h-[320px] w-[260px]" />
}

export function SkinsPage(): React.JSX.Element {
  const { activeAccount, toast } = useApp()
  const [profile, setProfile] = useState<SkinProfile | null>(null)
  const [library, setLibrary] = useState<SkinLibraryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [model, setModel] = useState<'classic' | 'slim'>('classic')
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    try {
      const [skinProfile, saved] = await Promise.all([window.api.skins.profile(), window.api.skins.library()])
      setProfile(skinProfile)
      setModel(skinProfile.model)
      setLibrary(saved)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load your skin')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [activeAccount?.id])

  const pickFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.includes('png')) {
      toast('error', 'Skins must be PNG files (64x64 or 64x32).')
      return
    }
    if (file.size > 24 * 1024) {
      toast('error', 'Skin files must be under 24 KB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setPending(String(reader.result))
    reader.readAsDataURL(file)
    event.target.value = ''
  }

  const upload = async (): Promise<void> => {
    if (!pending) return
    setBusy(true)
    try {
      await window.api.skins.upload(pending, model)
      toast('success', 'Skin uploaded to Minecraft')
      setPending(null)
      await load()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Skin upload failed')
    } finally {
      setBusy(false)
    }
  }

  const saveToLibrary = async (): Promise<void> => {
    if (!pending) {
      toast('error', 'Choose a skin file first.')
      return
    }
    const updated = await window.api.skins.save({
      name: `Skin ${library.length + 1}`,
      model,
      dataUrl: pending
    })
    setLibrary(updated)
    toast('success', 'Skin saved to your library')
  }

  const applyLibrary = async (entry: SkinLibraryEntry): Promise<void> => {
    setBusy(true)
    try {
      await window.api.skins.upload(entry.dataUrl, entry.model)
      toast('success', 'Skin applied')
      await load()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not apply skin')
    } finally {
      setBusy(false)
    }
  }

  const setCape = async (capeId: string): Promise<void> => {
    try {
      await window.api.skins.setCape(capeId)
      toast('success', 'Cape equipped')
      await load()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not equip cape')
    }
  }

  const removeLibrary = async (id: string): Promise<void> => {
    setLibrary(await window.api.skins.remove(id))
  }

  const selectedEntry = library.find((entry) => entry.id === selectedId) ?? null
  const isOffline = activeAccount?.type === 'offline'
  // Selecting a saved skin only previews it; Apply uploads it explicitly.
  const previewUrl = pending ?? selectedEntry?.dataUrl ?? profile?.skinUrl

  return (
    <div className="px-6 py-5">
      <div className="mb-5">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white">
          <Shirt size={19} className="text-accent" /> Skins
        </h1>
        <p className="mt-0.5 text-xs text-neutral-500">
          Preview your skin in 3D, upload a new one and equip capes.
        </p>
      </div>

      {isOffline ? (
        <EmptyState
          icon={<Shirt size={26} />}
          title="Skins need a Microsoft account"
          description="Offline accounts cannot use the Minecraft skin service. Add a Microsoft account in the top bar to change your skin."
        />
      ) : loading ? (
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <Skeleton className="h-[420px]" />
          <Skeleton className="h-[420px]" />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
            <div className="checker mb-3 flex h-[320px] items-center justify-center overflow-hidden rounded-xl border border-white/5">
              {previewUrl ? (
                <SkinPreview skinUrl={previewUrl} model={model} uuid={activeAccount?.uuid} />
              ) : (
                <div className="flex flex-col items-center">
                  <img src={skinHead(activeAccount?.uuid, 96)} alt="" className="h-24 w-24 rounded-lg" />
                  <p className="mt-2 text-[10px] text-neutral-500">Default skin</p>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-white">{activeAccount?.username}</p>
                <p className="text-[10px] text-neutral-500">
                  {pending ? 'New skin preview (not uploaded)' : selectedEntry ? 'Library preview (not applied)' : 'Current Minecraft skin'}
                </p>
              </div>
              <Badge color={model === 'slim' ? 'purple' : 'neutral'}>{model === 'slim' ? 'Slim' : 'Classic'}</Badge>
            </div>
            <div className="mt-3 flex gap-2">
              <Button variant="primary" size="sm" className="flex-1" onClick={() => fileRef.current?.click()}>
                <UploadCloud size={12} /> Choose skin
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void saveToLibrary()}>
                <Save size={12} /> Save
              </Button>
            </div>
            <input ref={fileRef} type="file" accept="image/png" className="hidden" onChange={pickFile} />
            {pending && (
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="success" className="flex-1" onClick={() => void upload()} disabled={busy}>
                  {busy ? <Spinner size={12} /> : <Download size={12} />} Upload to Minecraft
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
              <p className="mb-2 text-xs font-semibold text-neutral-200">Skin model</p>
              <div className="flex gap-2">
                {(['classic', 'slim'] as const).map((value) => (
                  <button
                    key={value}
                    onClick={() => setModel(value)}
                    className={cn(
                      'flex-1 rounded-xl border p-3 text-left transition-colors',
                      model === value ? 'border-accent/40 bg-accent/[0.05]' : 'border-white/5 bg-ink-750 hover:border-white/10'
                    )}
                  >
                    <p className="text-[12px] font-medium capitalize text-neutral-200">{value}</p>
                    <p className="mt-0.5 text-[10px] text-neutral-500">
                      {value === 'classic' ? 'Standard 4px arms' : 'Slim 3px arms (Alex)'}
                    </p>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-neutral-600">
                The model is applied the next time you upload a skin. Existing skins keep their current model.
              </p>
            </div>

            <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold text-neutral-200">Capes</p>
                <Badge>{profile?.capes.length ?? 0} owned</Badge>
              </div>
              {profile?.capes.length ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {profile.capes.map((cape) => (
                    <button
                      key={cape.id}
                      onClick={() => void setCape(cape.id)}
                      className={cn(
                        'overflow-hidden rounded-lg border text-left transition-colors',
                        cape.active ? 'border-accent/50' : 'border-white/5 hover:border-white/15'
                      )}
                    >
                      <div className="checker flex h-20 items-center justify-center">
                        <img src={cape.url} alt={cape.alias} className="h-full object-contain" />
                      </div>
                      <div className="flex items-center justify-between px-2 py-1.5">
                        <span className="truncate text-[10px] text-neutral-300">{cape.alias}</span>
                        {cape.active ? <Badge color="accent">Equipped</Badge> : <span className="text-[9px] text-neutral-600">Equip</span>}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-[11px] text-neutral-500">No capes on this account.</p>
              )}
            </div>

            <div className="rounded-2xl border border-white/5 bg-ink-800 p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200"><Sparkles size={12} className="text-accent" /> My Skins</p>
                <span className="text-[10px] text-neutral-600">{library.length} saved locally</span>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex h-[124px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/15 bg-ink-750/60 text-neutral-400 transition-colors hover:border-accent/50 hover:text-accent"
                >
                  <UploadCloud size={18} />
                  <span className="text-[10px] font-medium">Create</span>
                </button>
                <button
                  onClick={() => (pending ? void saveToLibrary() : toast('info', 'Choose a skin file first.'))}
                  className="flex h-[124px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/15 bg-ink-750/60 text-neutral-400 transition-colors hover:border-accent/50 hover:text-accent"
                >
                  <Save size={18} />
                  <span className="text-[10px] font-medium">Save</span>
                </button>
                {library.map((entry) => {
                  const active = entry.id === selectedId
                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        'group relative overflow-hidden rounded-lg border bg-ink-750 transition-colors',
                        active ? 'border-accent ring-1 ring-accent/60' : 'border-white/5 hover:border-white/20'
                      )}
                    >
                      <button
                        onClick={() => setSelectedId(active ? null : entry.id)}
                        onDoubleClick={() => void applyLibrary(entry)}
                        className="checker flex h-[92px] w-full items-center justify-center"
                        title={entry.name}
                      >
                        <img src={entry.dataUrl} alt={entry.name} className="h-full object-contain" />
                      </button>
                      <div className="flex items-center justify-between px-1.5 py-1">
                        <span className="truncate text-[9.5px] text-neutral-400">{entry.name}</span>
                        <span className="flex">
                          <button onClick={() => void applyLibrary(entry)} title="Apply to Minecraft" className="p-0.5 text-neutral-500 hover:text-accent"><Download size={10} /></button>
                          <button
                            onClick={() => { setSelectedId(entry.id); setModel(entry.model); toast('info', `Editing ${entry.name} as ${entry.model}`) }}
                            title="Edit model"
                            className="p-0.5 text-neutral-500 hover:text-neutral-200"
                          ><ImageIcon size={10} /></button>
                          <button onClick={() => void removeLibrary(entry.id)} title="Delete" className="p-0.5 text-neutral-500 hover:text-red-400"><Trash2 size={10} /></button>
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
              {library.length === 0 && (
                <p className="mt-3 text-[10.5px] text-neutral-600">Choose a skin and press Save to keep it here.</p>
              )}
              {selectedEntry && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-accent/25 bg-accent/[0.05] px-2.5 py-2">
                  <Shirt size={12} className="text-accent" />
                  <span className="min-w-0 flex-1 truncate text-[10.5px] text-neutral-300">{selectedEntry.name} selected</span>
                  <Button size="xs" variant="primary" onClick={() => void applyLibrary(selectedEntry)} disabled={busy}>
                    Apply
                  </Button>
                </div>
              )}
            </div>

            {!profile?.skinUrl && !pending && (
              <div className="flex items-center gap-2 rounded-xl border border-white/5 bg-ink-800 p-3 text-[10.5px] text-neutral-500">
                <ImageIcon size={13} /> Your account does not have a custom skin yet. Choose a 64x64 PNG to get started.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
