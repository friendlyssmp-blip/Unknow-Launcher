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
      subtitle="Pick a version and a loader. Java is automatic."
      size="lg"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" className="h-11 rounded-[12px] px-[18px] text-[14px]" onClick={onClose} disabled={creating}>
            Cancel
          </Button>
          <Button
            variant="primary"
            className="h-11 rounded-[12px] px-[18px] text-[14px]"
            onClick={() => void create()}
            disabled={creating || !mcVersion || loadingVersions || loaderMissing || loadingLoaders}
          >
            {creating ? <Spinner size={14} /> : <Plus size={14} />}
            {creating ? 'Creating...' : 'Create instance'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {creating && progress && (
          <div className="rounded-[14px] border border-[#242832] bg-[#12151B] px-4 py-3">
            <div className="mb-1.5 flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-2 text-[#A7ACB8]">
                <Spinner size={12} /> {progress.detail ?? 'Preparing files...'}
              </span>
              <span className="text-[#8B909C]">
                {Math.round((progress.current / Math.max(1, progress.total)) * 100)}%
              </span>
            </div>
            <ProgressBar value={progress.current} max={progress.total} />
          </div>
        )}

        <div className="flex flex-wrap items-start gap-3">
          <div>
            <button
              type="button"
              onClick={() => void pickIcon()}
              disabled={creating}
              className="flex h-11 items-center gap-2 rounded-[12px] border border-[#242832] px-[18px] text-[14px] font-medium text-[#F4F5F7] transition-colors hover:border-[#323845] disabled:opacity-45"
            >
              {iconPath ? (
                <img src={mediaUrl(iconPath)} alt="" className="h-6 w-6 rounded object-cover" />
              ) : (
                <ImagePlus size={15} />
              )}
              Upload icon
            </button>
            {iconPath && (
              <button
                type="button"
                onClick={() => setIconPath(undefined)}
                className="mt-1.5 flex items-center gap-1 text-[11px] text-[#8B909C] hover:text-[#F87171]"
              >
                <X size={11} /> Remove icon
              </button>
            )}
          </div>
          <div>
            <button
              type="button"
              onClick={() => void pickBanner()}
              disabled={creating}
              className="flex h-11 items-center gap-2 rounded-[12px] border border-[#242832] px-[18px] text-[14px] font-medium text-[#F4F5F7] transition-colors hover:border-[#323845] disabled:opacity-45"
              title="Optional wide banner for the instance card"
            >
              {bannerPath ? (
                <img src={mediaUrl(bannerPath)} alt="" className="h-6 w-10 rounded object-cover" />
              ) : (
                <ImagePlus size={15} />
              )}
              Add banner (optional)
            </button>
            {bannerPath && (
              <button
                type="button"
                onClick={() => setBannerPath(undefined)}
                className="mt-1.5 flex items-center gap-1 text-[11px] text-[#8B909C] hover:text-[#F87171]"
              >
                <X size={11} /> Remove banner
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <Field label="Modpack name">
            <TextInput
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Instance 1"
              maxLength={80}
              className="rounded-[14px]"
            />
          </Field>
          <Field label="Group">
            <div className="flex items-center gap-3">
              <Select
                value={group}
                onChange={(event) => setGroup(event.target.value)}
                disabled={creating}
                aria-label="Instance group"
                className="h-11 w-[160px] rounded-[12px] bg-transparent"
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
                className="h-11 shrink-0 rounded-[12px] px-[18px] text-[14px]"
                onClick={() => setNewGroupOpen((value) => !value)}
                aria-expanded={newGroupOpen}
                disabled={creating}
              >
                <Plus size={14} /> New
              </Button>
            </div>
            {selectedGroup && (
              <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[#8B909C]">
                <Layers size={12} style={{ color: selectedGroup.color }} />
                {selectedGroup.name}
              </span>
            )}
          </Field>
        </div>

        {newGroupOpen && (
          <div className="flex items-center gap-2 rounded-[12px] border border-[#242832] bg-[#12151B] p-2.5">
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
              className="h-9 min-w-0 flex-1 rounded-[10px] border border-[#242832] bg-[#0D0F13] px-3 text-[13px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-[#F2C14E]"
            />
            <Button
              variant="primary"
              className="h-9 rounded-[10px] px-3 text-[13px]"
              onClick={() => void createGroupInline()}
              disabled={creatingGroup || !newGroupName.trim()}
            >
              {creatingGroup ? <Spinner size={12} /> : <Plus size={12} />} Create
            </Button>
            <Button variant="ghost" className="h-9 rounded-[10px] px-3 text-[13px]" onClick={() => setNewGroupOpen(false)} disabled={creatingGroup}>
              Cancel
            </Button>
          </div>
        )}

        <Field label="Description">
          <TextInput
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="A short description of this instance"
            maxLength={160}
            className="rounded-[14px]"
          />
        </Field>

        <div>
          <p className="mb-2 text-[13px] font-medium text-[#8B909C]">Minecraft version</p>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={mcVersion}
              onChange={(event) => setMcVersion(event.target.value)}
              disabled={loadingVersions || creating}
              aria-label="Minecraft version"
              className="h-11 w-[120px] rounded-[12px] bg-transparent text-[14px]"
            >
              <option value="" disabled hidden>
                Select a version
              </option>
              <VersionOptions versions={filteredVersions} />
            </Select>
            <div className="inline-flex items-center gap-2">
              {(
                [
                  { value: 'release', label: 'Releases' },
                  { value: 'snapshot', label: 'Snapshots' },
                  { value: 'all', label: 'All' }
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={versionMode === option.value}
                  onClick={() => setVersionMode(option.value)}
                  className={
                    versionMode === option.value
                      ? 'h-9 rounded-[18px] border border-[#F2C14E] px-3.5 text-[13px] font-medium text-[#F2C14E]'
                      : 'h-9 rounded-[18px] border border-[#242832] px-3.5 text-[13px] font-medium text-[#8B909C] transition-colors hover:border-[#323845] hover:text-[#F4F5F7]'
                  }
                >
                  {option.label} {option.value === 'all' && filteredVersions.length ? '' : ''}
                </button>
              ))}
              {loadingVersions && <Loader2 size={14} className="animate-spin text-[#8B909C]" />}
            </div>
          </div>
        </div>

        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-[#8B909C]">
            Modloader
            <span className="group relative">
              <Info size={12} className="text-[#6B707C]" />
              <span className="pointer-events-none absolute bottom-5 left-1/2 z-20 w-60 -translate-x-1/2 rounded-[10px] border border-[#242832] bg-[#1C1F26] px-3 py-2 text-[11px] leading-relaxed text-[#A7ACB8] opacity-0 transition-opacity group-hover:opacity-100">
                Vanilla runs the game without mods. Fabric and Quilt are light and fast, Forge supports older
                modpacks, and NeoForge is the modern Forge fork.
              </span>
            </span>
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {LOADERS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setLoader(option.value)}
                disabled={creating || !loaderAvailable(option.value)}
                aria-pressed={loader === option.value}
                aria-disabled={!loaderAvailable(option.value)}
                aria-label={`${option.label} modloader`}
                className={cn(
                  'flex h-20 min-w-[110px] flex-col items-center justify-center gap-1.5 rounded-[12px] border transition-colors',
                  loader === option.value
                    ? 'border-[#F2C14E] bg-transparent'
                    : 'border-[#242832] bg-transparent hover:border-[#323845]',
                  !loaderAvailable(option.value) && 'cursor-not-allowed opacity-35 hover:border-[#242832]'
                )}
                title={
                  matrix
                    ? matrix[option.value === 'legacyfabric' ? 'fabric' : option.value]?.note ?? option.hint
                    : option.hint
                }
              >
                <img
                  src={LOADER_LOGOS[option.value]}
                  alt=""
                  className={cn(
                    'h-7 object-contain',
                    option.value === 'forge' ? 'w-[84px]' : 'w-7'
                  )}
                  draggable={false}
                />
                <span className="text-[13px] font-medium text-[#F4F5F7]">{option.label}</span>
              </button>
            ))}
          </div>
        </div>

        {loaderMissing && (
          <div className="rounded-[12px] border border-[#F87171]/25 px-3.5 py-2.5 text-[12px] leading-relaxed text-[#F87171]">
            {selectedLoaderLabel} has no builds for Minecraft {mcVersion}.{' '}
            {suggestions.length > 1
              ? `Try ${suggestionLabel(suggestions)}, or pick another Minecraft version.`
              : 'Only Vanilla works for this version. Pick another version for mods.'}
          </div>
        )}

        {loader !== 'vanilla' && (
          <div>
            <p className="mb-2 text-[13px] font-medium text-[#8B909C]">Modloader version</p>
            <Select
              value={loaderVersion}
              onChange={(event) => setLoaderVersion(event.target.value)}
              disabled={loadingLoaders || creating}
              className="h-11 rounded-[14px] text-center text-[14px]"
            >
              {loaderVersions.length === 0 && <option value="">No versions available</option>}
              {loaderVersions.map((entry) => (
                <option key={entry.version} value={entry.version}>
                  {entry.version} {entry.recommended ? '(recommended)' : entry.stable ? '(stable)' : ''}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
    </Modal>
  )
}
