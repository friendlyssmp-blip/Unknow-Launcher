import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ImagePlus,
  Info,
  Layers,
  Loader2,
  Plus,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Button, Field, Modal, ProgressBar, Segmented, Select, Spinner, TextInput } from './ui'
import { cn, mediaUrl } from '../lib/utils'
import { LOADER_LOGOS } from '../lib/logos'
import { suggestionLabel, suggestedLoaders, type LoaderMatrix } from '@shared/loaderMatrix'
import { compareMcVersions } from '@shared/mcVersion'
import type {
  Instance,
  InstanceCreateInput,
  InstanceGroup,
  Loader,
  LoaderVersion,
  VersionSummary
} from '@shared/types'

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

const LAST_CHOICE_KEY = 'unknow.create.lastChoice'

interface LastChoice {
  mcVersion: string
  loader: Loader
}

type Phase = 'form' | 'creating' | 'done' | 'error'

function stepIndexFor(
  progress: { stage?: string; detail?: string } | null,
  steps: string[],
  loaderLabel: string,
  fabric: boolean
): number {
  if (!progress) return 0
  const stage = progress.stage ?? ''
  const detail = (progress.detail ?? '').toLowerCase()
  const fabricIndex = steps.indexOf('Adding Fabric API')
  if (fabric && fabricIndex >= 0 &&
    (detail.includes('fabric api') || detail.includes('fabric-api') || detail.includes('modmenu') || detail.includes('sodium') || detail.includes('qsl'))) {
    return fabricIndex
  }
  if (stage === 'loader' || (loaderLabel && detail.includes(loaderLabel.toLowerCase()))) return 3
  if (stage === 'java' || detail.includes('java')) return 2
  if (stage === 'client' || stage === 'libraries' || stage === 'assets' || detail.includes('minecraft')) return 1
  if (stage === 'finalizing' || detail.includes('finishing')) return Math.max(0, steps.length - 1)
  if (detail.includes('folder') || detail.includes('preparing')) return 0
  return 0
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
  const [loaderError, setLoaderError] = useState('')
  const [loaderReload, setLoaderReload] = useState(0)
  const [versionsError, setVersionsError] = useState('')
  const [versionsReload, setVersionsReload] = useState(0)
  const [group, setGroup] = useState('')
  const [groups, setGroups] = useState<InstanceGroup[]>([])
  const [newGroupOpen, setNewGroupOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [versions, setVersions] = useState<VersionSummary[]>([])
  const [loadingVersions, setLoadingVersions] = useState(false)
  const [matrix, setMatrix] = useState<LoaderMatrix | null>(null)
  const [matrixLoading, setMatrixLoading] = useState(false)

  // Create flow: form -> creating (real steps and progress) -> done / error.
  const [phase, setPhase] = useState<Phase>('form')
  const [created, setCreated] = useState<Instance | null>(null)
  const [failure, setFailure] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const cancelledRef = useRef(false)
  const [percent, setPercent] = useState(0)
  const [knownTotal, setKnownTotal] = useState(false)
  const [seenProgress, setSeenProgress] = useState<{ stage?: string; detail?: string; current?: number; total?: number } | null>(null)

  useEffect(() => {
    if (!open) {
      // A closed dialog starts clean next time.
      setPhase('form')
      setCreated(null)
      setFailure('')
      setCancelling(false)
      cancelledRef.current = false
      setPercent(0)
      setKnownTotal(false)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    window.api.groups
      .list()
      .then(setGroups)
      .catch(() => setGroups([]))
  }, [open])

  useEffect(() => {
    if (!open) return
    setLoadingVersions(true)
    setVersionsError('')
    window.api.versions
      .list('all')
      .then((list) => {
        // Newest first: 1.21, 1.20, 1.16, 1.12, 1.8. Never the raw API order.
        const sorted = [...list].sort((a, b) => compareMcVersions(b.id, a.id))
        setVersions(sorted)
        let remembered: LastChoice | null = null
        try {
          const raw = localStorage.getItem(LAST_CHOICE_KEY)
          if (raw) remembered = JSON.parse(raw) as LastChoice
        } catch {
          remembered = null
        }
        const rememberedVersion =
          remembered && sorted.some((entry) => entry.id === remembered!.mcVersion)
            ? remembered.mcVersion
            : ''
        const latestRelease = sorted.find((version) => version.type === 'release')?.id ?? ''
        setMcVersion((current) => current || rememberedVersion || latestRelease)
        if (remembered && sorted.some((entry) => entry.id === remembered!.mcVersion)) {
          setLoader(remembered!.loader)
        }
        setName((current) => current || `Instance ${instances.length + 1}`)
        if (!latestRelease) setVersionsError('The Minecraft version list is empty.')
      })
      .catch((error) =>
        setVersionsError(error instanceof Error ? error.message : 'Could not load the Minecraft version list.')
      )
      .finally(() => setLoadingVersions(false))
  }, [open, versionsReload])

  useEffect(() => {
    if (!open || !mcVersion || loader === 'vanilla') {
      setLoaderVersions([])
      setLoaderVersion('')
      setLoaderError('')
      return
    }
    let active = true
    setLoadingLoaders(true)
    setLoaderVersions([])
    setLoaderError('')
    window.api.versions
      .loaders(loader, mcVersion)
      .then((list) => {
        if (!active) return
        setLoaderVersions(list)
        const recommended = list.find((entry) => entry.recommended) ?? list[0]
        setLoaderVersion(recommended?.version ?? '')
      })
      .catch((error) => {
        if (!active) return
        setLoaderError(error instanceof Error ? error.message : 'Could not load the loader versions.')
      })
      .finally(() => active && setLoadingLoaders(false))
    return () => {
      active = false
    }
  }, [loader, mcVersion, open, loaderReload])

  const selectedLoaderLabel = LOADERS.find((entry) => entry.value === loader)?.label ?? loader
  const selectedGroup = groups.find((entry) => entry.name === group) ?? null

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
    const list =
      versionMode === 'all'
        ? versions
        : versions.filter((version) => version.type === versionMode)
    return [...list].sort((a, b) => compareMcVersions(b.id, a.id))
  }, [versionMode, versions])

  // Real progress from the create pipeline: bytes/steps already done over the
  // known total. Never a timer. Unknown total -> indeterminate bar, no number.
  useEffect(() => {
    if (phase !== 'creating' || !progress) return
    if (progress.instanceId && created?.id && progress.instanceId !== created.id) return
    // Keep the last seen report: the store clears progress between phases.
    setSeenProgress({ stage: progress.stage, detail: progress.detail, current: progress.current, total: progress.total })
    const total = progress.total
    const current = progress.current
    if (!(total > 0)) {
      setKnownTotal(false)
      return
    }
    if (progress.stage === 'done' && progress.done) return
    const next = Math.max(0, Math.min(95, Math.round((current / total) * 100)))
    setKnownTotal(true)
    setPercent((previous) => Math.max(previous, next))
  }, [progress, phase])

  const isFabric = loader === 'fabric' || loader === 'legacyfabric'
  const steps = [
    'Preparing folders',
    'Downloading Minecraft',
    'Setting up Java',
    `Installing ${selectedLoaderLabel}`,
    ...(isFabric ? ['Adding Fabric API'] : []),
    'Finishing touches'
  ]
  const currentStep = phase === 'done' ? steps.length : stepIndexFor(seenProgress, steps, selectedLoaderLabel, isFabric)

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

  const closeAll = (): void => {
    reset()
    setPhase('form')
    setCreated(null)
    setFailure('')
    onClose()
  }

  const createGroupInline = async (): Promise<void> => {
    const name = newGroupName.trim()
    if (!name) {
      toast('error', 'Give the group a name.')
      return
    }
    setCreatingGroup(true)
    try {
      const createdGroup = await window.api.groups.create({ name })
      setGroups(await window.api.groups.list())
      setGroup(createdGroup.name)
      setNewGroupOpen(false)
      setNewGroupName('')
      toast('success', `Group “${createdGroup.name}” created`)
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
    cancelledRef.current = false
    setCancelling(false)
    setPercent(0)
    setKnownTotal(false)
    setSeenProgress(null)
    setFailure('')
    setCreated(null)
    setPhase('creating')
    try {
      const input: InstanceCreateInput = {
        name: name.trim(),
        description: description.trim(),
        icon: iconPath,
        banner: bannerPath,
        mcVersion,
        loader,
        loaderVersion: loader === 'vanilla' ? undefined : loaderVersion || undefined,
        group: group.trim() || undefined
      }
      const instance = await window.api.instances.create(input)
      try {
        localStorage.setItem(LAST_CHOICE_KEY, JSON.stringify({ mcVersion, loader } satisfies LastChoice))
      } catch {
        // Remembering the choice is a convenience, never a requirement.
      }
      await refreshInstances()
      if (cancelledRef.current) {
        cancelledRef.current = false
        setPhase('form')
        setCancelling(false)
        toast('info', 'Instance creation cancelled, partial files were removed.')
        return
      }
      setCreated(instance)
      setPercent(100)
      setKnownTotal(true)
      setPhase('done')
    } catch (error) {
      if (cancelledRef.current) {
        cancelledRef.current = false
        setCancelling(false)
        setPhase('form')
        toast('info', 'Instance creation cancelled, partial files were removed.')
        return
      }
      setFailure(error instanceof Error ? error.message : 'Could not create the instance')
      setPhase('error')
    }
  }

  const cancelCreate = async (): Promise<void> => {
    if (cancelling) return
    cancelledRef.current = true
    setCancelling(true)
    try {
      await window.api.instances.cancelCreate()
    } catch {
      // The next safe check in the main process still sees the cancel flag.
    }
  }

  const openInstance = (play: boolean): void => {
    const instance = created
    if (!instance) return
    closeAll()
    navigate({ page: 'instance', instanceId: instance.id })
    if (play) {
      void window.api.instances.play(instance.id).catch((error) => {
        toast('error', error instanceof Error ? error.message : 'Could not launch the game')
      })
    }
  }

  const title =
    phase === 'creating'
      ? 'Creating your instance…'
      : phase === 'done'
        ? 'Your instance is ready!'
        : phase === 'error'
          ? 'Something went wrong'
          : 'Create instance'

  const iconPreview = iconPath ? mediaUrl(iconPath) : undefined

  return (
    <Modal
      open={open}
      onClose={phase === 'creating' ? () => undefined : onClose}
      title={title}
      subtitle={
        phase === 'form'
          ? 'Pick a version and a loader. Java is automatic.'
          : phase === 'creating'
            ? `${name.trim()} · Minecraft ${mcVersion} · ${selectedLoaderLabel}`
            : undefined
      }
      size="lg"
      footer={
        phase === 'form' ? (
          <div className="flex items-center justify-end gap-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={() => void create()}
              disabled={!mcVersion || loadingVersions || loaderMissing || loadingLoaders || Boolean(loaderError)}
            >
              <Plus size={16} />
              Create instance
            </Button>
          </div>
        ) : phase === 'creating' ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-[#8B909C]">
              {cancelling ? 'Cancelling and cleaning up…' : 'Keep this window open until it finishes.'}
            </span>
            <Button variant="secondary" onClick={() => void cancelCreate()} disabled={cancelling}>
              {cancelling ? <Spinner size={13} /> : <X size={13} />}
              Cancel
            </Button>
          </div>
        ) : phase === 'done' ? (
          <div className="flex items-center justify-end gap-3">
            <Button variant="primary" size="lg" onClick={() => openInstance(false)}>
              Continue
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-3">
            <Button variant="secondary" onClick={closeAll}>
              Close
            </Button>
            <Button variant="secondary" onClick={() => void window.api.app.openPath('logs')}>
              View log
            </Button>
            <Button variant="primary" size="lg" onClick={() => void create()}>
              Retry
            </Button>
          </div>
        )
      }
    >
      {phase === 'creating' && (
        <div className="flex flex-col items-center py-4 text-center">
          <div className="flex items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-[#242832] bg-[#1C1F26]">
              {iconPreview ? (
                <img src={iconPreview} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="font-display text-[22px] font-semibold text-[#A7ACB8]">
                  {(name.trim() || 'N').slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div className="text-left">
              <p className="text-[18px] font-semibold text-[#F4F5F7]">{name.trim() || 'New instance'}</p>
              <p className="text-[13px] text-[#8B909C]">
                Minecraft {mcVersion} · {selectedLoaderLabel}
              </p>
            </div>
          </div>

          <div className="mt-7 w-full">
            <div className="mb-2 flex items-center justify-between text-[13px] text-[#A7ACB8]">
              <span className="flex items-center gap-2">
                <Spinner size={13} /> {steps[Math.min(currentStep, steps.length - 1)]}
              </span>
              <span className="tabular font-semibold text-[#F4F5F7]">
                {knownTotal ? `${percent}%` : 'Working…'}
              </span>
            </div>
            <ProgressBar value={percent} max={100} indeterminate={!knownTotal} className="h-2.5 rounded-md" />
          </div>

          <ul className="mt-6 w-full max-w-md space-y-2.5 text-left">
            {steps.map((label, index) => {
              const done = index < currentStep
              const active = index === currentStep && phase === 'creating'
              return (
                <li
                  key={label}
                  className={cn(
                    'flex items-center gap-3 text-[13px]',
                    done ? 'text-[#F4F5F7]' : active ? 'text-[#F4F5F7]' : 'text-[#6B707C]'
                  )}
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                      done
                        ? 'border-transparent bg-[#4ADE80]/15 text-[#4ADE80]'
                        : active
                          ? 'border-accent/50 text-accent'
                          : 'border-[#242832] text-[#6B707C]'
                    )}
                  >
                    {done ? (
                      <Check size={12} strokeWidth={3} />
                    ) : active ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  {label}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {phase === 'done' && created && (
        <div className="flex flex-col items-center py-8 text-center">
          <span className="check-pop flex h-16 w-16 items-center justify-center rounded-full bg-[#4ADE80]/15 text-[#4ADE80]">
            <Check size={32} strokeWidth={2.5} />
          </span>
          <p className="mt-5 text-[17px] text-[#A7ACB8]">
            {created.name} · Minecraft {created.mcVersion} · {loaderLabelOf(created.loader)}
          </p>
        </div>
      )}

      {phase === 'error' && (
        <div className="flex flex-col items-center py-6 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F87171]/15 text-[#F87171]">
            <AlertTriangle size={26} />
          </span>
          <p className="mt-4 max-w-md text-[14px] leading-relaxed text-[#A7ACB8]">{failure}</p>
          <p className="mt-2 text-[12px] text-[#6B707C]">No partial instance was kept.</p>
        </div>
      )}

      {phase === 'form' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start gap-3">
            <div>
              <button
                type="button"
                onClick={() => void pickIcon()}
                className="flex h-10 items-center gap-2 rounded-[12px] border border-[#242832] px-[18px] text-[14px] font-medium text-[#F4F5F7] transition-colors hover:border-[#323845]"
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
                className="flex h-10 items-center gap-2 rounded-[12px] border border-[#242832] px-[18px] text-[14px] font-medium text-[#F4F5F7] transition-colors hover:border-[#323845]"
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
                  disabled={false}
                  aria-label="Instance group"
                  className="h-11 w-[160px] rounded-[12px]"
                >
                  <option value="">No group</option>
                  {groups.map((entry) => (
                    <option key={entry.id} value={entry.name}>
                      {entry.icon ? `${entry.icon} ` : ''}
                      {entry.name}
                    </option>
                  ))}
                </Select>
                <Button variant="secondary" onClick={() => setNewGroupOpen((value) => !value)} aria-expanded={newGroupOpen}>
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
                className="h-9 min-w-0 flex-1 rounded-[10px] border border-[#242832] bg-[#0D0F13] px-3 text-[13px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-accent"
              />
              <Button variant="primary" size="sm" onClick={() => void createGroupInline()} disabled={creatingGroup || !newGroupName.trim()}>
                {creatingGroup ? <Spinner size={12} /> : <Plus size={12} />} Create
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setNewGroupOpen(false)} disabled={creatingGroup}>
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
                aria-label="Minecraft version"
                className="h-11 w-[150px] rounded-[12px]"
              >
                <option value="" disabled>
                  Select a version
                </option>
                {filteredVersions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {version.id} {version.type !== 'release' ? `(${version.type.replace('old_', 'legacy ')})` : ''}
                  </option>
                ))}
              </Select>
              <Segmented
                size="sm"
                value={versionMode}
                onChange={(value) => setVersionMode(value)}
                options={[
                  { value: 'release' as const, label: 'Releases' },
                  { value: 'snapshot' as const, label: 'Snapshots' },
                  { value: 'all' as const, label: 'All' }
                ]}
              />
              {loadingVersions && <Loader2 size={14} className="animate-spin text-[#8B909C]" />}
              {versionsError && (
                <>
                  <span className="text-[12px] text-[#F87171]">Could not load versions: {versionsError}</span>
                  <Button variant="secondary" size="sm" onClick={() => setVersionsReload((value) => value + 1)}>
                    Retry
                  </Button>
                </>
              )}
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
                  disabled={!loaderAvailable(option.value)}
                  aria-pressed={loader === option.value}
                  aria-disabled={!loaderAvailable(option.value)}
                  aria-label={`${option.label} modloader`}
                  className={cn(
                    'flex min-h-[84px] min-w-[110px] flex-col items-center justify-center gap-1.5 rounded-[12px] border py-2 transition-colors',
                    loader === option.value
                      ? 'border-accent bg-transparent'
                      : 'border-[#242832] bg-transparent hover:border-[#323845]',
                    !loaderAvailable(option.value) && 'cursor-not-allowed opacity-50 hover:border-[#242832]'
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
                    className={cn('h-7 object-contain', option.value === 'forge' ? 'w-[84px]' : 'w-7')}
                    draggable={false}
                  />
                  <span className="text-[13px] font-medium text-[#F4F5F7]">{option.label}</span>
                  {!loaderAvailable(option.value) && matrix &&
                    (matrix[option.value === 'legacyfabric' ? 'fabric' : option.value]?.note ?? '').startsWith('Not available') && (
                      <span className="px-1 text-center text-[9px] leading-tight text-[#8B909C]">
                        {matrix[option.value === 'legacyfabric' ? 'fabric' : option.value]?.note}
                      </span>
                    )}
                </button>
              ))}
            </div>
          </div>

          {loaderMissing && (
            <div className="rounded-[12px] border border-[#F87171]/25 px-3.5 py-2.5 text-[12px] leading-relaxed text-[#F87171]">
              {(matrix?.[loader === 'legacyfabric' ? 'fabric' : loader]?.note ?? '').startsWith('Not available') ? (
                <>{matrix?.[loader === 'legacyfabric' ? 'fabric' : loader]?.note}. Pick another loader or version.</>
              ) : (
                <>
                  {selectedLoaderLabel} has no builds for Minecraft {mcVersion}.{' '}
                  {suggestions.length > 1
                    ? `Try ${suggestionLabel(suggestions)}, or pick another Minecraft version.`
                    : 'Only Vanilla works for this version. Pick another version for mods.'}
                </>
              )}
            </div>
          )}

          {loader !== 'vanilla' && (
            <div>
              <p className="mb-2 text-[13px] font-medium text-[#8B909C]">Modloader version</p>
              {loaderError ? (
                <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#F87171]/25 px-3.5 py-2.5 text-[12px] text-[#F87171]">
                  <span className="min-w-0 flex-1 break-words">
                    Could not load {selectedLoaderLabel} versions: {loaderError}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setLoaderReload((value) => value + 1)}>
                    Retry
                  </Button>
                </div>
              ) : (
                <Select
                  value={loaderVersion}
                  onChange={(event) => setLoaderVersion(event.target.value)}
                  aria-label="Modloader version"
                  disabled={loadingLoaders}
                  className="h-11 w-full rounded-[14px]"
                >
                  {loadingLoaders && <option value="">Loading...</option>}
                  {!loadingLoaders && loaderVersions.length === 0 && <option value="">No versions available</option>}
                  {loaderVersions.map((entry) => (
                    <option key={entry.version} value={entry.version}>
                      {entry.version} {entry.recommended ? '(recommended)' : entry.stable ? '(stable)' : ''}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function loaderLabelOf(loader: Loader): string {
  return LOADERS.find((entry) => entry.value === loader)?.label ?? loader
}
