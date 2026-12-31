import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Cpu, Download, FolderOpen, Image, RefreshCw, Save, Sparkles, Trash2 } from 'lucide-react'
import { useApp } from '../store'
import { Button, Field, Modal, Segmented, Select, Spinner, TextArea, TextInput, Toggle } from './ui'
import { AnimatedImage } from './AnimatedImage'
import { formatBytes, mediaUrl } from '../lib/utils'
import type { Instance, InstanceDeleteInfo, JavaInfo, LoaderVersion, VersionSummary } from '@shared/types'

function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const index = trimmed.indexOf('=')
    if (index < 0) continue
    env[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim()
  }
  return env
}

export function InstanceSettingsModal({
  instance,
  open,
  onClose,
  onSaved
}: {
  instance: Instance
  open: boolean
  onClose: () => void
  onSaved: () => void
}): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [tab, setTab] = useState<'general' | 'java' | 'launch'>('general')
  const [name, setName] = useState(instance.name)
  const [description, setDescription] = useState(instance.description)
  const [group, setGroup] = useState(instance.group ?? '')
  const [mcVersion, setMcVersion] = useState(instance.mcVersion)
  const [loader, setLoader] = useState(instance.loader)
  const [loaderVersion, setLoaderVersion] = useState(instance.loaderVersion ?? '')
  const [versions, setVersions] = useState<VersionSummary[]>([])
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersion[]>([])
  const [loadingLoaders, setLoadingLoaders] = useState(false)
  const [loaderError, setLoaderError] = useState('')
  const [loaderReload, setLoaderReload] = useState(0)
  const [javaPath, setJavaPath] = useState(instance.settings.javaPath ?? '')
  const [javaList, setJavaList] = useState<JavaInfo[]>([])
  const [detecting, setDetecting] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [minRam, setMinRam] = useState(instance.settings.minRamMb)
  const [maxRam, setMaxRam] = useState(instance.settings.maxRamMb)
  const [autoRam, setAutoRam] = useState(instance.settings.autoRam ?? false)
  const [recommended, setRecommended] = useState<number | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteInfo, setDeleteInfo] = useState<InstanceDeleteInfo | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleteBackups, setDeleteBackups] = useState(true)
  const [deleting, setDeleting] = useState(false)
  const [deleteWarnings, setDeleteWarnings] = useState<string[]>([])
  const [leftoverPath, setLeftoverPath] = useState<string | null>(null)
  const [jvmArgs, setJvmArgs] = useState(instance.settings.jvmArgs)
  const [width, setWidth] = useState(instance.settings.resolutionWidth)
  const [height, setHeight] = useState(instance.settings.resolutionHeight)
  const [fullscreen, setFullscreen] = useState(instance.settings.fullscreen)
  const [envText, setEnvText] = useState(
    Object.entries(instance.settings.env ?? {}).map(([key, value]) => `${key}=${value}`).join('\n')
  )
  const [preLaunch, setPreLaunch] = useState(instance.settings.preLaunch ?? '')
  const [postExit, setPostExit] = useState(instance.settings.postExit ?? '')
  const [autoJoin, setAutoJoin] = useState(instance.settings.autoJoin ?? '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTab('general')
    setName(instance.name)
    setDescription(instance.description)
    setGroup(instance.group ?? '')
    setMcVersion(instance.mcVersion)
    setLoader(instance.loader)
    setLoaderVersion(instance.loaderVersion ?? '')
    setJavaPath(instance.settings.javaPath ?? '')
    setMinRam(instance.settings.minRamMb)
    setMaxRam(instance.settings.maxRamMb)
    setAutoRam(instance.settings.autoRam ?? false)
    setDeleteOpen(false)
    setDeleteWarnings([])
    setLeftoverPath(null)
    setJvmArgs(instance.settings.jvmArgs)
    setWidth(instance.settings.resolutionWidth)
    setHeight(instance.settings.resolutionHeight)
    setFullscreen(instance.settings.fullscreen)
    setEnvText(Object.entries(instance.settings.env ?? {}).map(([key, value]) => `${key}=${value}`).join('\n'))
    setPreLaunch(instance.settings.preLaunch ?? '')
    setPostExit(instance.settings.postExit ?? '')
    setAutoJoin(instance.settings.autoJoin ?? '')
    window.api.versions.list('all').then(setVersions).catch(() => undefined)
    window.api.java.detect().then(setJavaList).catch(() => undefined)
  }, [open, instance])

  useEffect(() => {
    if (!open || loader === 'vanilla' || !mcVersion) {
      setLoaderVersions([])
      setLoaderError('')
      return
    }
    let active = true
    setLoadingLoaders(true)
    setLoaderError('')
    // Legacy Fabric is selected internally; the build list always comes from Fabric.
    window.api.versions
      .loaders(loader === 'legacyfabric' ? 'fabric' : loader, mcVersion)
      .then((list) => {
        if (!active) return
        setLoaderVersions(list)
        setLoaderVersion((current) => current || list.find((entry) => entry.recommended)?.version || list[0]?.version || '')
      })
      .catch((error) => {
        if (!active) return
        setLoaderError(error instanceof Error ? error.message : 'Could not load the loader versions.')
      })
      .finally(() => active && setLoadingLoaders(false))
    return () => {
      active = false
    }
  }, [open, loader, mcVersion, loaderReload])

  const releases = useMemo(() => versions.filter((version) => version.type === 'release'), [versions])
  const snapshots = useMemo(() => versions.filter((version) => version.type !== 'release'), [versions])

  const pickJava = async (): Promise<void> => {
    const file = await window.api.app.pickFile([{ name: 'Java executable', extensions: ['exe'] }])
    if (file) setJavaPath(file)
  }

  const detect = async (): Promise<void> => {
    setDetecting(true)
    try {
      const list = await window.api.java.detect()
      setJavaList(list)
      toast('info', `${list.length} Java runtime${list.length === 1 ? '' : 's'} detected`)
    } finally {
      setDetecting(false)
    }
  }

  const downloadJava = async (major: number): Promise<void> => {
    setDownloading(true)
    try {
      const info = await window.api.java.download(major)
      setJavaPath(info.path)
      setJavaList((current) => [info, ...current])
      toast('success', `Java ${info.version} installed`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Java download failed')
    } finally {
      setDownloading(false)
    }
  }

  const suggestRam = async (): Promise<void> => {
    const result = await window.api.instances.suggestedRam(instance.id)
    setRecommended(result.recommended)
    setMaxRam(result.recommended)
    setMinRam(Math.min(1024, result.recommended))
    toast('info', `Recommended ${result.recommended} MB based on your system and mod count`)
  }

  const toggleAutoRam = async (value: boolean): Promise<void> => {
    setAutoRam(value)
    if (!value) return
    const result = await window.api.instances.suggestedRam(instance.id)
    setRecommended(result.recommended)
    setMaxRam(result.recommended)
    setMinRam(Math.min(1024, result.recommended))
  }

  useEffect(() => {
    if (!deleteOpen) return
    let active = true
    setDeleteLoading(true)
    setDeleteInfo(null)
    setDeleteError(null)
    setDeleteWarnings([])
    setLeftoverPath(null)
    setDeleteBackups(true)
    window.api.instances
      .deleteInfo(instance.id)
      .then((info) => active && setDeleteInfo(info))
      .catch((error) => active && setDeleteError(error instanceof Error ? error.message : 'Could not read the instance'))
      .finally(() => active && setDeleteLoading(false))
    return () => {
      active = false
    }
  }, [deleteOpen, instance.id])

  const removeInstance = async (): Promise<void> => {
    setDeleting(true)
    try {
      const result = await window.api.instances.remove(instance.id, { deleteBackups })
      await useApp.getState().refreshInstances()
      onSaved()
      if (result.warnings.length > 0 || result.leftoverPath) {
        setDeleteWarnings(result.warnings)
        setLeftoverPath(result.leftoverPath ?? null)
        toast('error', `${instance.name} was removed, but some files are still locked`)
        return
      }
      toast(
        'success',
        `${instance.name} deleted${result.backupsDeleted > 0 ? ` with ${result.backupsDeleted} backup${result.backupsDeleted === 1 ? '' : 's'}` : ''}`
      )
      onClose()
      useApp.getState().navigate({ page: 'instances' })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the instance')
    } finally {
      setDeleting(false)
    }
  }

  const retryLeftovers = async (): Promise<void> => {
    if (!leftoverPath) return
    setDeleting(true)
    try {
      const result = await window.api.instances.purge(leftoverPath)
      if (result.leftoverPath) {
        setDeleteWarnings(result.warnings)
        toast('error', 'Some files are still locked by another program')
        return
      }
      toast('success', 'Remaining files deleted')
      onClose()
      useApp.getState().navigate({ page: 'instances' })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the remaining files')
    } finally {
      setDeleting(false)
    }
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await window.api.instances.update(instance.id, {
        name: name.trim() || instance.name,
        description,
        group: group.trim() || undefined,
        mcVersion,
        loader,
        loaderVersion: loader === 'vanilla' ? undefined : loaderVersion || undefined,
        settings: {
          javaPath: javaPath.trim() || undefined,
          autoRam,
          minRamMb: Math.min(minRam, maxRam),
          maxRamMb: Math.max(minRam, maxRam),
          jvmArgs,
          resolutionWidth: width,
          resolutionHeight: height,
          fullscreen,
          env: parseEnv(envText),
          preLaunch,
          postExit,
          autoJoin: autoJoin.trim() || undefined
        }
      })
      toast('success', 'Instance settings saved')
      onSaved()
      onClose()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save settings')
    } finally {
      setSaving(false)
    }
  }

  const changeIcon = async (): Promise<void> => {
    try {
      await window.api.instances.setIcon(instance.id)
      onSaved()
      toast('success', 'Icon updated')
    } catch (error) {
      if (error instanceof Error && error.message !== 'No image selected') toast('error', error.message)
    }
  }

  const changeBanner = async (): Promise<void> => {
    try {
      await window.api.instances.setBanner(instance.id)
      onSaved()
      toast('success', 'Banner updated')
    } catch (error) {
      if (error instanceof Error && error.message !== 'No image selected') toast('error', error.message)
    }
  }

  const removeBanner = async (): Promise<void> => {
    try {
      await window.api.instances.update(instance.id, { banner: undefined })
      onSaved()
      toast('success', 'Banner removed')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not remove the banner')
    }
  }

  const versionOptions = (): React.JSX.Element => (
    <>
      {mcVersion && !versions.some((version) => version.id === mcVersion) && <option value={mcVersion}>{mcVersion} (current)</option>}
      <optgroup label="Releases">
        {releases.map((version) => <option key={version.id} value={version.id}>{version.id}</option>)}
      </optgroup>
      {snapshots.length > 0 && (
        <optgroup label="Snapshots & legacy">
          {snapshots.map((version) => <option key={version.id} value={version.id}>{version.id}</option>)}
        </optgroup>
      )}
    </>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Instance settings"
      subtitle={instance.name}
      size="lg"
      footer={
        <div className="flex items-center justify-between">
          <p className="text-[10.5px] text-[#6B707C]">Changing the version reinstalls the loader on the next launch.</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner size={13} /> : <Save size={13} />} Save changes
            </Button>
          </div>
        </div>
      }
    >
      <div className="mb-5 flex items-center gap-2">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'general', label: 'General' },
            { value: 'java', label: 'Java & memory' },
            { value: 'launch', label: 'Launch' }
          ]}
        />
      </div>

      {tab === 'general' && (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <button
              onClick={() => void changeIcon()}
              className="group relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]"
            >
              {instance.icon ? (
                <AnimatedImage
                  src={instance.icon.startsWith('http') ? instance.icon : mediaUrl(instance.icon)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Image size={20} className="text-[#6B707C]" />
              )}
              <span className="absolute inset-0 hidden items-center justify-center bg-[#07080A]/85 text-[9px] text-[#F4F5F7] group-hover:flex">Change</span>
            </button>
            <div className="flex-1 space-y-3">
              <Field label="Name">
                <TextInput value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
              </Field>
              <Field label="Description">
                <TextInput value={description} onChange={(event) => setDescription(event.target.value)} maxLength={160} />
              </Field>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#F4F5F7]">Card banner</p>
              <div className="flex gap-1.5">
                <Button size="xs" variant="secondary" onClick={() => void changeBanner()}>
                  <Image size={10} /> {instance.banner ? 'Change banner' : 'Upload banner'}
                </Button>
                {instance.banner && (
                  <Button size="xs" variant="ghost" onClick={() => void removeBanner()}>
                    <Trash2 size={10} /> Remove
                  </Button>
                )}
              </div>
            </div>
            <div className="flex aspect-[16/6] w-full items-center justify-center overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
              {instance.banner ? (
                <AnimatedImage src={mediaUrl(instance.banner)} className="h-full w-full object-cover" />
              ) : (
                <p className="text-[10px] text-[#6B707C]">Optional wide image shown at the top of the instance card.</p>
              )}
            </div>
          </div>

          <Field label="Group" hint="Leave empty to move this instance out of its group.">
            <TextInput value={group} onChange={(event) => setGroup(event.target.value)} placeholder="Ungrouped" />
          </Field>

          <div className="rounded-[14px] border border-[#242832] bg-[#12151B]/60 p-4">
            <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-[#F4F5F7]">
              <RefreshCw size={12} /> Minecraft & loader
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Minecraft version">
                <Select value={mcVersion} onChange={(event) => { setMcVersion(event.target.value); setLoaderVersion('') }}>
                  {versionOptions()}
                </Select>
              </Field>
              <Field label="Modloader" hint={loader === 'legacyfabric' ? 'Fabric runs its Legacy branch for this Minecraft version.' : undefined}>
                <Select
                  value={loader === 'legacyfabric' ? 'fabric' : loader}
                  onChange={(event) => {
                    setLoader(event.target.value as typeof loader)
                    setLoaderVersion('')
                  }}
                >
                  <option value="vanilla">Vanilla</option>
                  <option value="fabric">Fabric</option>
                  <option value="forge">Forge</option>
                  <option value="neoforge">NeoForge</option>
                  <option value="quilt">Quilt</option>
                </Select>
              </Field>
              {loader !== 'vanilla' && (
                <Field label="Loader version">
                  {loaderError ? (
                    <div className="flex items-center gap-2 text-[11px] text-[#F87171]">
                      <span className="min-w-0 flex-1 break-words">Could not load versions: {loaderError}</span>
                      <Button size="xs" variant="secondary" onClick={() => setLoaderReload((value) => value + 1)}>
                        Retry
                      </Button>
                    </div>
                  ) : (
                    <Select value={loaderVersion} onChange={(event) => setLoaderVersion(event.target.value)} disabled={loadingLoaders}>
                      {loadingLoaders && <option>Loading...</option>}
                      {!loadingLoaders && loaderVersions.length === 0 && <option value="">No builds</option>}
                      {loaderVersions.map((entry) => (
                        <option key={entry.version} value={entry.version}>
                          {entry.version} {entry.recommended ? '(recommended)' : ''}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'java' && (
        <div className="space-y-4">
          <div className="rounded-[14px] border border-[#242832] bg-[#12151B]/60 p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#F4F5F7]"><Cpu size={12} /> Java runtime</p>
              <div className="flex gap-1.5">
                <Button size="xs" variant="secondary" onClick={() => void detect()} disabled={detecting}>
                  {detecting ? <Spinner size={10} /> : <RefreshCw size={10} />} Detect Java
                </Button>
                <Button size="xs" variant="secondary" onClick={() => void downloadJava(21)} disabled={downloading}>
                  {downloading ? <Spinner size={10} /> : <Download size={10} />} Download Java 21
                </Button>
              </div>
            </div>
            <div className="flex gap-2">
              <input
                value={javaPath}
                onChange={(event) => setJavaPath(event.target.value)}
                placeholder="Automatic (recommended)"
                className="h-9 flex-1 rounded-lg border border-[#242832] bg-[#12151B] px-3 text-[12px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-accent/50"
              />
              <Button variant="secondary" size="sm" onClick={() => void pickJava()}><FolderOpen size={13} /> Browse</Button>
            </div>
            {javaList.length > 0 && (
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {javaList.map((info) => (
                  <button
                    key={info.path}
                    onClick={() => setJavaPath(info.path)}
                    className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[10.5px] ${
                      javaPath === info.path ? 'border-accent/40 bg-accent/5' : 'border-[#242832] hover:bg-[#1C1F26]'
                    }`}
                  >
                    <span className="rounded bg-[#1C1F26] px-1.5 py-0.5 text-[10px] font-semibold text-[#F4F5F7]">Java {info.major}</span>
                    <span className="min-w-0 flex-1 truncate text-[#A7ACB8]">{info.path}</span>
                    <span className="text-[9px] uppercase text-[#6B707C]">{info.source}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-[#6B707C]">
              The launcher verifies the Java version required by this Minecraft version and downloads a matching Temurin JRE
              automatically when needed.
            </p>
          </div>

          <div className="rounded-[14px] border border-[#242832] bg-[#12151B]/60 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold text-[#F4F5F7]">Memory allocation</p>
              <Button size="xs" variant="secondary" onClick={() => void suggestRam()}><Sparkles size={10} /> Suggest</Button>
            </div>
            <div className="mb-3 flex items-start justify-between gap-3 rounded-lg border border-[#242832] bg-[#0D0F13]/40 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[11.5px] font-medium text-[#F4F5F7]">Use RAM recommended by the launcher</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-[#8B909C]">
                  Picks a safe heap for this instance and its mod count without starving Windows.
                  {autoRam && recommended ? ` Suggested: ${recommended} MB.` : ''}
                </p>
              </div>
              <Toggle checked={autoRam} onChange={(value) => void toggleAutoRam(value)} />
            </div>
            <div className={autoRam ? 'pointer-events-none space-y-3 opacity-50' : 'space-y-3'}>
              <div>
                <div className="flex items-center justify-between text-[11px] text-[#A7ACB8]">
                  <span>Minimum RAM</span>
                  <span className="font-medium text-[#F4F5F7]">{minRam} MB</span>
                </div>
                <input
                  type="range"
                  min={512}
                  max={16384}
                  step={512}
                  value={minRam}
                  onChange={(event) => setMinRam(Math.min(Number(event.target.value), maxRam))}
                  className="mt-1 w-full accent-[rgb(var(--accent))]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px] text-[#A7ACB8]">
                  <span>Maximum RAM</span>
                  <span className="font-medium text-[#F4F5F7]">{maxRam} MB</span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={32768}
                  step={512}
                  value={maxRam}
                  onChange={(event) => setMaxRam(Math.max(Number(event.target.value), minRam))}
                  className="mt-1 w-full accent-[rgb(var(--accent))]"
                />
              </div>
            </div>
            <Field label="JVM args" className="mt-3" hint="Extra arguments passed to the Java runtime.">
              <TextInput value={jvmArgs} onChange={(event) => setJvmArgs(event.target.value)} placeholder="-XX:+UseG1GC" />
            </Field>
          </div>
        </div>
      )}

      {tab === 'launch' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Field label="Window width">
              <TextInput type="number" value={width} onChange={(event) => setWidth(Number(event.target.value) || 854)} />
            </Field>
            <Field label="Window height">
              <TextInput type="number" value={height} onChange={(event) => setHeight(Number(event.target.value) || 480)} />
            </Field>
            <Field label="Fullscreen">
              <div className="flex h-9 items-center gap-2 rounded-lg border border-[#242832] bg-[#12151B] px-3">
                <Toggle checked={fullscreen} onChange={setFullscreen} />
                <span className="text-[11px] text-[#A7ACB8]">{fullscreen ? 'On' : 'Off'}</span>
              </div>
            </Field>
          </div>

          <Field label="Auto-join server" hint="Hostname or host:port. Launches straight into this server.">
            <TextInput value={autoJoin} onChange={(event) => setAutoJoin(event.target.value)} placeholder="play.example.net" />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pre-launch command" hint="Runs in the instance folder before the game starts.">
              <TextInput value={preLaunch} onChange={(event) => setPreLaunch(event.target.value)} placeholder="echo starting" />
            </Field>
            <Field label="Post-exit command" hint="Runs after the game closes.">
              <TextInput value={postExit} onChange={(event) => setPostExit(event.target.value)} placeholder="echo done" />
            </Field>
          </div>

          <Field label="Environment variables" hint="One KEY=value per line.">
            <TextArea value={envText} onChange={(event) => setEnvText(event.target.value)} placeholder="JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8" />
          </Field>

          <div className="rounded-[14px] border border-[#F87171]/15 bg-[#F87171]/[0.03] p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#F87171]"><Trash2 size={11} /> Danger zone</p>
            <p className="mt-1 text-[10px] leading-relaxed text-[#8B909C]">
              Deleting an instance removes its folder, mods, worlds, screenshots and settings from disk. You can keep its
              backups in the confirmation dialog.
            </p>
            <Button variant="danger" size="sm" className="mt-2" onClick={() => setDeleteOpen(true)}>
              <Trash2 size={12} /> Delete instance
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false)
        }}
        title="Delete instance"
        subtitle={instance.name}
        size="sm"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] text-[#F87171]/80">This action cannot be undone.</p>
            <div className="flex flex-wrap justify-end gap-2">
              {leftoverPath && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={deleting}
                  onClick={() => void window.api.app.showItemInFolder(leftoverPath)}
                >
                  <FolderOpen size={12} /> Open folder
                </Button>
              )}
              {leftoverPath && (
                <Button variant="secondary" size="sm" disabled={deleting} onClick={() => void retryLeftovers()}>
                  {deleting ? <Spinner size={12} /> : <RefreshCw size={12} />} Retry
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={deleting}
                onClick={() => {
                  setDeleteOpen(false)
                  if (leftoverPath) {
                    onClose()
                    useApp.getState().navigate({ page: 'instances' })
                  }
                }}
              >
                Cancel
              </Button>
              {!leftoverPath && (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={deleting || deleteLoading || !deleteInfo || deleteInfo.running}
                  onClick={() => void removeInstance()}
                >
                  {deleting ? <Spinner size={12} /> : <Trash2 size={12} />} {deleting ? 'Deleting…' : 'Delete'}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {deleteLoading ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#242832] bg-[#12151B]/60 px-3 py-4 text-[11px] text-[#A7ACB8]">
              <Spinner size={14} /> Measuring the instance folder…
            </div>
          ) : deleteError ? (
            <div className="flex items-start gap-2 rounded-lg border border-[#F87171]/20 bg-[#F87171]/[0.04] px-3 py-3 text-[11px] text-[#F87171]">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              {deleteError}
            </div>
          ) : deleteInfo ? (
            <>
              <div className="rounded-lg border border-[#242832] bg-[#12151B]/60 p-3">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#8B909C]">Size on disk</dt>
                    <dd className="font-medium text-[#F4F5F7]">{formatBytes(deleteInfo.sizeBytes)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#8B909C]">Mods</dt>
                    <dd className="font-medium text-[#F4F5F7]">{deleteInfo.mods}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#8B909C]">Worlds</dt>
                    <dd className="font-medium text-[#F4F5F7]">{deleteInfo.worlds}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#8B909C]">Backups</dt>
                    <dd className="font-medium text-[#F4F5F7]">
                      {deleteInfo.backups.count} · {formatBytes(deleteInfo.backups.sizeBytes)}
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 break-all border-t border-[#242832] pt-2 text-[10px] text-[#6B707C]">
                  {deleteInfo.path}
                </p>
              </div>

              {deleteInfo.running && (
                <div className="flex items-start gap-2 rounded-lg border border-accent/20 bg-accent/[0.04] px-3 py-2.5 text-[11px] text-accent">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  Stop the game before deleting this instance.
                </div>
              )}

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#242832] bg-[#12151B]/60 p-3">
                <input
                  type="checkbox"
                  checked={deleteBackups}
                  disabled={deleting}
                  onChange={(event) => setDeleteBackups(event.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#F87171]"
                />
                <span>
                  <span className="block text-[11px] font-medium text-[#F4F5F7]">Delete instance backups</span>
                  <span className="mt-0.5 block text-[10px] leading-relaxed text-[#8B909C]">
                    {deleteInfo.backups.count > 0
                      ? `${deleteInfo.backups.count} backup${deleteInfo.backups.count === 1 ? '' : 's'} (${formatBytes(deleteInfo.backups.sizeBytes)}) will also be removed.`
                      : 'This instance has no backups.'}{' '}
                    Uncheck to keep them in the backups folder.
                  </span>
                </span>
              </label>

              {deleteWarnings.length > 0 && (
                <div className="space-y-1 rounded-lg border border-[#F87171]/20 bg-[#F87171]/[0.04] p-3 text-[10.5px] text-[#F87171]">
                  <p className="font-medium">The instance was removed, but these files are still locked:</p>
                  {deleteWarnings.map((warning) => (
                    <p key={warning} className="break-all text-[#F87171]/80">
                      {warning}
                    </p>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
      </Modal>
    </Modal>
  )
}
