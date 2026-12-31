import { memo, useEffect, useMemo, useState } from 'react'
import { ImagePlus, Info, Layers, Loader2, Plus, Sparkles, X } from 'lucide-react'
import { useApp } from '../store'
import { Button, Field, Modal, ProgressBar, Segmented, Select, Spinner, TextInput } from './ui'
import { cn, mediaUrl } from '../lib/utils'
import { LOADER_LOGOS } from '../lib/logos'
import { suggestionLabel, suggestedLoaders, type LoaderMatrix } from '@shared/loaderMatrix'
import type { InstanceGroup, Loader, LoaderVersion, VersionSummary } from '@shared/types'

const LOADERS: { value: Loader; label: string; hint: string }[] = [
  { value: 'vanilla', label: 'Vanilla', hint: 'The official Minecraft experience without mods.' },
  {
    value: 'fabric',
    label: 'Fabric',
    hint: 'Lightweight, fast mod loader. Works on old and new Minecraft versions alike.'
  },
  { value: 'forge', label: 'Forge', hint: 'The classic mod loader, best for large modpacks.' },
  { value: 'neoforge', label: 'NeoForge', hint: 'A modern fork of Forge for Minecraft 1.20.2 and newer.' },
  { value: 'quilt', label: 'Quilt', hint: 'A Fabric-compatible loader focused on extensibility.' }
]

/**
 * The full Mojang list has hundreds of entries. Keeping the options in one
 * memoized component stops every keystroke in the name field from rebuilding
 * all of them, which made the dialog feel heavy.
 */
const VersionOptions = memo(function VersionOptions({
  versions
}: {
  versions: VersionSummary[]
}): React.JSX.Element {
  return (
    <>
      {versions.map((version) => (
        <option key={version.id} value={version.id}>
          {version.id} {version.type !== 'release' ? `(${version.type.replace('old_', 'legacy ')})` : ''}
        </option>
      ))}
    </>
  )
})

const LAST_CHOICE_KEY = 'unknow.create.lastChoice'

interface LastChoice {
  mcVersion: string
  loader: Loader
}

export function CreateProfileDialog({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}): React.JSX.Element {
  const instances = useApp((state) => state.instances)

  const refreshInstances = useApp((state) => state.refreshInstances)

  const navigate = useApp((state) => state.navigate)

  const toast = useApp((state) => state.toast)

  const progress = useApp((state) => state.progress)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [iconPath, setIconPath] = useState<string | undefined>()
  const [bannerPath, setBannerPath] = useState<string | undefined>()
  const [mcVersion, setMcVersion] = useState('')
  const [versionMode, setVersionMode] = useState<'release' | 'snapshot' | 'all'>('release')
  const [loader, setLoader] = useState<Loader>('fabric')
  const [loaderVersion, setLoaderVersion] = useState('')
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersion[]>([])
  const [loadingLoaders, setLoadingLoaders] = useState(false)
  const [group, setGroup] = useState('')
  const [groups, setGroups] = useState<InstanceGroup[]>([])
  const [newGroupOpen, setNewGroupOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [versions, setVersions] = useState<VersionSummary[]>([])
  const [loadingVersions, setLoadingVersions] = useState(false)
  const [creating, setCreating] = useState(false)
  const [matrix, setMatrix] = useState<LoaderMatrix | null>(null)
  const [matrixLoading, setMatrixLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    // Real groups (with colors and icons) instead of free text, so a typo can
    // never create a duplicate "PvP" / "PVP" section.
    window.api.groups
      .list()
      .then(setGroups)
      .catch(() => setGroups([]))
  }, [open])

  useEffect(() => {
    if (!open) return
    setLoadingVersions(true)
    window.api.versions
      .list('all')
      .then((list) => {
        setVersions(list)
        // Remembering the last choice is convenient, but a missing version or a
        // loader that no longer has builds falls back to the newest release.
        let remembered: LastChoice | null = null
        try {
          const raw = localStorage.getItem(LAST_CHOICE_KEY)
          if (raw) remembered = JSON.parse(raw) as LastChoice
        } catch {
          remembered = null
        }
        const rememberedVersion = remembered && list.some((entry) => entry.id === remembered!.mcVersion) ? remembered.mcVersion : ''
        const latestRelease = list.find((version) => version.type === 'release')?.id ?? ''
        setMcVersion((current) => current || rememberedVersion || latestRelease)
        if (remembered && list.some((entry) => entry.id === remembered!.mcVersion)) {
          setLoader(remembered!.loader)
        }
        setName((current) => current || `Instance ${instances.length + 1}`)
        if (!latestRelease) toast('error', 'Could not load the Minecraft version list. Check your connection.')
      })
      .catch(() => toast('error', 'Could not load the Minecraft version list.'))
      .finally(() => setLoadingVersions(false))
  }, [open])

  useEffect(() => {
    if (!open || !mcVersion || loader === 'vanilla') {
      setLoaderVersions([])
      setLoaderVersion('')
      return
    }
    let active = true
    setLoadingLoaders(true)
    setLoaderVersions([])
    window.api.versions
      .loaders(loader, mcVersion)
      .then((list) => {
        if (!active) return
        setLoaderVersions(list)
        const recommended = list.find((entry) => entry.recommended) ?? list[0]
        setLoaderVersion(recommended?.version ?? '')
      })
      .catch(() => active && toast('error', `Could not load ${loader} versions.`))
      .finally(() => active && setLoadingLoaders(false))
    return () => {
      active = false
    }
  }, [loader, mcVersion, open])

  const selectedLoaderLabel = LOADERS.find((entry) => entry.value === loader)?.label ?? loader
  const selectedGroup = groups.find((entry) => entry.name === group) ?? null

  // The matrix is the single source of truth: a loader without builds is
  // disabled instead of failing after Create is pressed.
  useEffect(() => {
    if (!open || !mcVersion) return
    let active = true
    setMatrix(null)
    setMatrixLoading(true)
    window.api.versions
      .matrix(mcVersion)
      .then((value) => active && setMatrix(value))
      .catch(() => active && setMatrix(null))
      .finally(() => active && setMatrixLoading(false))
    return () => {
      active = false
    }
  }, [open, mcVersion])

  const loaderAvailable = (value: Loader): boolean => {
    if (value === 'vanilla' || !matrix) return true
    if (value === 'legacyfabric') return matrix.fabric.available
    return matrix[value]?.available ?? true
  }

  const loaderMissing =
    loader !== 'vanilla' && !matrixLoading && !loadingLoaders && Boolean(mcVersion) && !loaderAvailable(loader)
  const suggestions = matrix ? suggestedLoaders(matrix) : []

  const filteredVersions = useMemo(() => {
    if (versionMode === 'all') return versions
    return versions.filter((version) => version.type === versionMode)
  }, [versionMode, versions])

  const reset = (): void => {
    setName('')
    setDescription('')
    setIconPath(undefined)
    setBannerPath(undefined)
    setLoader('fabric')
    setLoaderVersion('')
    setGroup('')
    setNewGroupOpen(false)
    setNewGroupName('')
  }

  /** Quick group creator: the new group is selected for this instance. */
  const createGroupInline = async (): Promise<void> => {
    const name = newGroupName.trim()
    if (!name) {
      toast('error', 'Give the group a name.')
      return
    }
    setCreatingGroup(true)
    try {
      const created = await window.api.groups.create({ name })
      setGroups(await window.api.groups.list())
      setGroup(created.name)
      setNewGroupOpen(false)
      setNewGroupName('')
      toast('success', `Group “${created.name}” created`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create the group')
    } finally {
      setCreatingGroup(false)
    }
  }

  const pickIcon = async (): Promise<void> => {
    const picked = await window.api.app.pickImage()
    if (picked) setIconPath(picked)
  }

  const pickBanner = async (): Promise<void> => {
    const picked = await window.api.app.pickImage()
    if (picked) setBannerPath(picked)
  }

  const create = async (): Promise<void> => {
    if (!name.trim()) {
      toast('error', 'Give your instance a name.')
      return
    }
    if (!mcVersion) {
      toast('error', 'Select a Minecraft version.')
      return
    }
    setCreating(true)
    try {
      const instance = await window.api.instances.create({
        name: name.trim(),
        description: description.trim(),
        icon: iconPath,
        banner: bannerPath,
        mcVersion,
        loader,
        loaderVersion: loader === 'vanilla' ? undefined : loaderVersion || undefined,
        group: group.trim() || undefined
      })
      try {
        localStorage.setItem(LAST_CHOICE_KEY, JSON.stringify({ mcVersion, loader } satisfies LastChoice))
      } catch {
        // Remembering the choice is a convenience, never a requirement.
      }
      await refreshInstances()
      toast('success', `${instance.name} is ready`)
      reset()
      onClose()
      navigate({ page: 'instance', instanceId: instance.id })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create the instance')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={creating ? () => undefined : onClose}
      title="Create instance"
      subtitle="Pick a version and a loader. Java is handled automatically."
      size="lg"
      footer={
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-[10.5px] text-neutral-600">
            <Info size={11} /> Modloader installs can take a few minutes on first launch.
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={creating}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void create()}
              disabled={creating || !mcVersion || loadingVersions || loaderMissing || loadingLoaders}
            >
              {creating ? <Spinner size={14} /> : <Plus size={14} />}
              {creating ? 'Creating...' : 'Create instance'}
            </Button>
          </div>
        </div>
      }
    >
      {creating && progress && (
        <div className="mb-4 rounded-xl border border-accent/20 bg-accent/[0.05] px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-2 text-neutral-300">
              <Spinner size={12} className="text-accent" /> {progress.detail ?? 'Preparing files...'}
            </span>
            <span className="text-neutral-500">
              {Math.round((progress.current / Math.max(1, progress.total)) * 100)}%
            </span>
          </div>
          <ProgressBar value={progress.current} max={progress.total} />
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-[150px_1fr]">
        <div>
          <button
            onClick={() => void pickIcon()}
            disabled={creating}
            className="group relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/10 bg-ink-800 transition-colors hover:border-accent/40 hover:bg-ink-750"
          >
            {iconPath ? (
              <>
                <img src={mediaUrl(iconPath)} alt="Instance icon" className="h-full w-full object-cover" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="text-[11px] font-medium text-white">Change icon</span>
                </span>
              </>
            ) : (
              <>
                <ImagePlus size={24} className="text-neutral-600" />
                <span className="mt-2 text-[10.5px] text-neutral-500">Upload icon</span>
                <span className="mt-0.5 text-[9.5px] text-neutral-600">PNG or JPG</span>
              </>
            )}
          </button>
          {iconPath && (
            <button
              onClick={() => setIconPath(undefined)}
              className="mt-1.5 flex w-full items-center justify-center gap-1 text-[10px] text-neutral-500 hover:text-red-400"
            >
              <X size={10} /> Remove icon
            </button>
          )}
          <p className="mt-2 text-[10px] leading-relaxed text-neutral-600">
            A square image works best. You can change it later in instance settings.
          </p>

          <button
            onClick={() => void pickBanner()}
            disabled={creating}
            className="group relative mt-3 flex aspect-[16/7] w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/10 bg-ink-800 transition-colors hover:border-accent/40 hover:bg-ink-750"
            title="Optional wide banner for the instance card"
          >
            {bannerPath ? (
              <>
                <img src={mediaUrl(bannerPath)} alt="Instance banner" className="h-full w-full object-cover" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="text-[10.5px] font-medium text-white">Change banner</span>
                </span>
              </>
            ) : (
              <>
                <ImagePlus size={18} className="text-neutral-600" />
                <span className="mt-1 text-[9.5px] text-neutral-500">Add banner (optional)</span>
              </>
            )}
          </button>
          {bannerPath && (
            <button
              onClick={() => setBannerPath(undefined)}
              className="mt-1.5 flex w-full items-center justify-center gap-1 text-[10px] text-neutral-500 hover:text-red-400"
            >
              <X size={10} /> Remove banner
            </button>
          )}
        </div>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Modpack name">
              <TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="My adventure" maxLength={80} />
            </Field>
            <Field label="Group" hint="Optional. Pick an existing group or create one right here.">
              <div className="flex items-center gap-1.5">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/5 bg-ink-800 text-[13px]"
                  style={
                    selectedGroup
                      ? { background: `${selectedGroup.color}26`, color: selectedGroup.color }
                      : undefined
                  }
                  aria-hidden
                >
                  {selectedGroup?.icon ?? <Layers size={14} className={selectedGroup ? '' : 'text-neutral-600'} />}
                </span>
                <Select
                  value={group}
                  onChange={(event) => setGroup(event.target.value)}
                  disabled={creating}
                  aria-label="Instance group"
                  className="flex-1"
                >
                  <option value="">No group</option>
                  {groups.map((entry) => (
                    <option key={entry.id} value={entry.name}>
                      {entry.icon ? `${entry.icon} ` : ''}
                      {entry.name}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-9 shrink-0"
                  onClick={() => setNewGroupOpen((value) => !value)}
                  aria-expanded={newGroupOpen}
                  disabled={creating}
                >
                  <Plus size={12} /> New
                </Button>
              </div>
              {newGroupOpen && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-white/10 bg-ink-800/70 p-2">
                  <input
                    value={newGroupName}
                    onChange={(event) => setNewGroupName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void createGroupInline()
                      }
                    }}
                    placeholder="New group name"
                    maxLength={40}
                    autoFocus
                    className="h-8 min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-900 px-2 text-[12px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/60"
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void createGroupInline()}
                    disabled={creatingGroup || !newGroupName.trim()}
                  >
                    {creatingGroup ? <Spinner size={12} /> : <Plus size={12} />} Create
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setNewGroupOpen(false)} disabled={creatingGroup}>
                    Cancel
                  </Button>
                </div>
              )}
            </Field>
          </div>
          <Field label="Description" hint="Shown on the instance card and page.">
            <TextInput
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="A short description of this instance"
              maxLength={160}
            />
          </Field>

          <div className="rounded-xl border border-white/5 bg-ink-800/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-neutral-200">Minecraft version</p>
                <p className="text-[10px] text-neutral-500">Released versions are recommended.</p>
              </div>
              <Segmented
                size="sm"
                value={versionMode}
                onChange={setVersionMode}
                options={[
                  { value: 'release', label: 'Releases' },
                  { value: 'snapshot', label: 'Snapshots' },
                  { value: 'all', label: 'All' }
                ]}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Select value={mcVersion} onChange={(event) => setMcVersion(event.target.value)} disabled={loadingVersions || creating}>
                {/* Placeholder only: disabled and hidden so it can never be picked or counted. */}
                <option value="" disabled hidden>
                  Select a version
                </option>
                <VersionOptions versions={filteredVersions} />
              </Select>
              <div className="flex items-center rounded-lg border border-white/5 bg-ink-900/60 px-3 text-[10.5px] text-neutral-500">
                {loadingVersions ? (
                  <span className="flex items-center gap-2"><Loader2 size={11} className="animate-spin" /> Loading versions...</span>
                ) : (
                  <span>{filteredVersions.length} versions available</span>
                )}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center gap-1.5">
              <p className="text-xs font-semibold text-neutral-200">Modloader</p>
              <span className="group relative">
                <Info size={12} className="text-neutral-600" />
                <span className="pointer-events-none absolute bottom-5 left-1/2 z-20 w-60 -translate-x-1/2 rounded-lg border border-white/10 bg-ink-700 px-3 py-2 text-[10.5px] leading-relaxed text-neutral-300 opacity-0 shadow-xl transition-opacity group-hover:opacity-100">
                  Vanilla runs the game without mods. Fabric and Quilt are light and fast, Forge supports older
                  modpacks, and NeoForge is the modern Forge fork.
                </span>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {LOADERS.map((option) => (
                <button
                  key={option.value}
                  onClick={() => setLoader(option.value)}
                  disabled={creating || !loaderAvailable(option.value)}
                  aria-pressed={loader === option.value}
                  aria-disabled={!loaderAvailable(option.value)}
                  aria-label={`${option.label} modloader`}
                  className={cn(
                    'relative flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-colors',
                    loader === option.value
                      ? 'border-accent/60 bg-accent/[0.07] ring-1 ring-accent/30'
                      : 'border-white/5 bg-ink-800 hover:border-white/10 hover:bg-ink-750',
                    !loaderAvailable(option.value) && 'cursor-not-allowed opacity-35 hover:border-white/5'
                  )}
                  title={
                    matrix
                      ? matrix[option.value === 'legacyfabric' ? 'fabric' : option.value]?.note ?? option.hint
                      : option.hint
                  }
                >
                  <img src={LOADER_LOGOS[option.value]} alt="" className="h-7 w-full max-w-[88px] object-contain object-left" draggable={false} />
                  <span className="text-[11px] font-medium text-neutral-200">{option.label}</span>
                  {loader === option.value && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />}
                </button>
              ))}
            </div>
          </div>

          {loaderMissing && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-300">
              {selectedLoaderLabel} has no builds for Minecraft {mcVersion}.{' '}
              {suggestions.length > 1 ? `Try ${suggestionLabel(suggestions)}, or pick another Minecraft version.` : 'Only Vanilla works for this version. Pick another version for mods.'}
            </div>
          )}

          {loader !== 'vanilla' && (
            <Field
              label={
                <span className="flex items-center gap-1.5">
                  Modloader version <Sparkles size={11} className="text-accent" />
                </span>
              }
              hint={
                loadingLoaders
                  ? 'Loading available builds...'
                  : loaderVersions.some((entry) => entry.legacy)
                    ? 'These are the Fabric builds published for this Minecraft version.'
                    : loaderVersions.find((entry) => entry.version === loaderVersion)?.recommended
                      ? 'Recommended build is preselected.'
                      : 'Pick a build. The latest stable build is a safe default.'
              }
            >
              <Select value={loaderVersion} onChange={(event) => setLoaderVersion(event.target.value)} disabled={loadingLoaders || creating}>
                {loaderVersions.length === 0 && <option value="">No versions available</option>}
                {loaderVersions.map((entry) => (
                  <option key={entry.version} value={entry.version}>
                    {entry.version} {entry.recommended ? '(recommended)' : entry.stable ? '(stable)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </div>
    </Modal>
  )
}
