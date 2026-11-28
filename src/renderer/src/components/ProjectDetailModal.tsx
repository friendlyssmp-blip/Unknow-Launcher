import { useEffect, useMemo, useState } from 'react'
import {
  Calendar,
  ChevronDown,
  Download,
  ExternalLink,
  FileArchive,
  Loader2,
  Package,
  RefreshCw,
  Star,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Modal, Segmented, Select, Skeleton, Spinner, Toggle } from './ui'
import { ProviderBadge } from './ProviderIcon'
import { cn, formatBytes, formatDate, formatNumber, loaderLabel, sanitizeHtml, simpleMarkdown } from '../lib/utils'
import { installToast } from '../lib/live'
import { compareMcVersions, sortMcVersions } from '@shared/mcVersion'
import type { ContentFile, InstalledContent, ProjectDetail, Provider } from '@shared/types'

/** Loader tags come from the providers in several spellings. */
function normalizeLoader(value: string): string {
  const lower = value.toLowerCase()
  if (lower.includes('neoforge')) return 'neoforge'
  if (lower.includes('legacy') && lower.includes('fabric')) return 'legacyfabric'
  if (lower.includes('fabric')) return 'fabric'
  if (lower.includes('quilt')) return 'quilt'
  if (lower.includes('forge')) return 'forge'
  return lower
}

export function ProjectDetailModal({
  open,
  provider,
  projectId,
  instanceId,
  onClose,
  onInstalled
}: {
  open: boolean
  provider: Provider | null
  projectId: string | null
  instanceId?: string
  onClose: () => void
  onInstalled?: () => void
}): React.JSX.Element {
  const { toast, instances } = useApp()
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'description' | 'versions'>('description')
  // Per-file installs: a second version can be queued while the first one
  // downloads, and only the row that started shows the spinner.
  const [installing, setInstalling] = useState<Set<string>>(new Set())
  const isInstalling = (key: string): boolean => installing.has(key)
  const markInstalling = (key: string, active: boolean): void =>
    setInstalling((current) => {
      const next = new Set(current)
      if (active) next.add(key)
      else next.delete(key)
      return next
    })
  const [versionFilter, setVersionFilter] = useState('all')
  const [loaderFilter, setLoaderFilter] = useState('all')
  const [showPrerelease, setShowPrerelease] = useState(false)
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const [installed, setInstalled] = useState<InstalledContent[]>([])

  const target = instanceId ? instances.find((entry) => entry.id === instanceId) : undefined

  useEffect(() => {
    if (!open || !provider || !projectId) return
    setLoading(true)
    setError(null)
    setProject(null)
    setTab('description')
    setShowPrerelease(false)
    setExpandedGroups(new Set())
    window.api.content
      .project(provider, projectId)
      .then(setProject)
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not load this project'))
      .finally(() => setLoading(false))
  }, [open, provider, projectId])

  useEffect(() => {
    if (!instanceId) {
      setInstalled([])
      return
    }
    const type = project?.type ?? 'mod'
    window.api.instances
      .content(instanceId, type)
      .then(setInstalled)
      .catch(() => setInstalled([]))
  }, [instanceId, project?.id, project?.type])

  const installedEntry = useMemo(() => {
    if (!project) return undefined
    const normalize = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    return installed.find(
      (item) =>
        item.type === project.type &&
        ((item.slug && project.slug && item.slug.toLowerCase() === project.slug.toLowerCase()) ||
          normalize(item.name) === normalize(project.name))
    )
  }, [installed, project])

  const versions = useMemo(() => {
    if (!project) return []
    return sortMcVersions([...new Set(project.files.flatMap((file) => file.gameVersions))])
  }, [project])

  const loaders = useMemo(() => {
    if (!project) return []
    const present = new Set(project.files.flatMap((file) => file.loaders.map(normalizeLoader)))
    return [...present].sort((a, b) => a.localeCompare(b))
  }, [project])

  // Preselect the open instance's version and loader once, so the first group
  // is the newest compatible build.
  useEffect(() => {
    if (!project || !target) return
    if (project.files.some((file) => file.gameVersions.includes(target.mcVersion))) setVersionFilter(target.mcVersion)
    if (
      target.loader !== 'vanilla' &&
      project.files.some((file) => file.loaders.map(normalizeLoader).includes(normalizeLoader(target.loader)))
    ) {
      setLoaderFilter(normalizeLoader(target.loader))
    }
  }, [project, target?.id, target?.mcVersion, target?.loader])

  const visibleFiles = useMemo(() => {
    if (!project) return []
    return project.files
      .filter((file) => {
        if (!showPrerelease && file.releaseType !== 'release') return false
        if (versionFilter !== 'all' && !file.gameVersions.includes(versionFilter)) return false
        if (loaderFilter !== 'all' && !file.loaders.map(normalizeLoader).includes(loaderFilter)) return false
        return true
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }, [project, versionFilter, loaderFilter, showPrerelease])

  /** One accordion per Minecraft version instead of a row per loader/version. */
  const fileGroups = useMemo(() => {
    const groups = new Map<string, ContentFile[]>()
    for (const file of visibleFiles) {
      const key =
        versionFilter !== 'all'
          ? versionFilter
          : [...file.gameVersions].sort((a, b) => compareMcVersions(b, a))[0] ?? 'Unknown'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(file)
    }
    return [...groups.entries()].sort(([a], [b]) => compareMcVersions(b, a))
  }, [visibleFiles, versionFilter])

  // Open the group that matches the instance, otherwise the newest one.
  useEffect(() => {
    if (!fileGroups.length) return
    setOpenGroups((current) => {
      if (current.size) return current
      const preferred = target?.mcVersion && fileGroups.some(([version]) => version === target.mcVersion)
        ? target.mcVersion
        : fileGroups[0][0]
      return new Set([preferred])
    })
  }, [fileGroups, target?.mcVersion])

  const compatibleFile = (files: ContentFile[]): ContentFile => {
    if (!target) return files[0]
    const want = normalizeLoader(target.loader)
    const match = files.find(
      (file) =>
        file.gameVersions.includes(target.mcVersion) &&
        (target.loader === 'vanilla' || !file.loaders.length || file.loaders.map(normalizeLoader).includes(want))
    )
    if (match) return match
    const byVersion = files.find((file) => file.gameVersions.includes(target.mcVersion))
    return byVersion ?? files[0]
  }

  const install = async (file?: ContentFile): Promise<void> => {
    if (!provider || !projectId) return
    if (!instanceId) {
      if (project?.type === 'modpack') {
        if (isInstalling('pack')) return
        markInstalling('pack', true)
        try {
          const instance = await window.api.content.installModpack(provider, projectId, file?.id)
          await useApp.getState().refreshInstances()
          useApp.getState().navigate({ page: 'instance', instanceId: instance.id })
          onClose()
          toast('success', `${instance.name} installed`)
        } catch (reason) {
          toast('error', reason instanceof Error ? reason.message : 'Modpack install failed')
        } finally {
          markInstalling('pack', false)
        }
        return
      }
      toast('error', 'Open an instance first to install this content.')
      return
    }
    const key = file?.id ?? 'latest'
    if (isInstalling(key)) return
    markInstalling(key, true)
    try {
      const installedNow = await window.api.content.install(
        instanceId,
        provider,
        project?.type === 'modpack' ? 'mod' : (project?.type ?? 'mod'),
        projectId,
        file?.id
      )
      await window.api.instances.content(instanceId, project?.type ?? 'mod').then(setInstalled).catch(() => undefined)
      const primary = installedNow.find((entry) => entry.projectId === projectId)
      const result = installToast(project?.name ?? 'Content', primary?.live)
      toast(result.kind, result.message)
      onInstalled?.()
    } catch (reason) {
      toast('error', reason instanceof Error ? reason.message : 'Install failed')
    } finally {
      markInstalling(key, false)
    }
  }

  const compatibleInstallLabel = project?.type === 'modpack' ? 'Install modpack' : 'Install latest compatible'

  const renderRow = (file: ContentFile, recommended: boolean): React.JSX.Element => {
    const fileLoaders = [...new Set(file.loaders.map(normalizeLoader))]
    const requiredDeps = file.dependencies.filter((dependency) => dependency.type === 'required').length
    return (
      <div
        key={file.id}
        className={cn(
          'flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2',
          recommended ? 'border-accent/25 bg-accent/[0.05]' : 'border-white/5 bg-ink-800/60'
        )}
      >
        <FileArchive size={14} className="shrink-0 text-neutral-500" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-[11.5px] font-medium text-neutral-200" title={file.fileName}>
              {file.name}
            </p>
            {recommended && <Badge color="green">Latest compatible</Badge>}
            {file.releaseType !== 'release' && (
              <Badge color={file.releaseType === 'beta' ? 'yellow' : 'red'}>{file.releaseType}</Badge>
            )}
            {requiredDeps > 0 && <Badge color="blue">{requiredDeps} deps</Badge>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[9.5px] text-neutral-500">
            <span className="truncate">{file.fileName}</span>
            <span>·</span>
            <span>{formatBytes(file.size)}</span>
            <span>·</span>
            <span>{formatDate(file.date)}</span>
            <span className="flex flex-wrap items-center gap-1">
              {fileLoaders.length
                ? fileLoaders.map((loader) => (
                    <span key={loader} className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[9px] text-neutral-400">
                      {loaderLabel(loader as never)}
                    </span>
                  ))
                : null}
            </span>
          </div>
        </div>
        <Button
          size="xs"
          variant={recommended ? 'primary' : 'secondary'}
          onClick={() => void install(file)}
          disabled={isInstalling(file.id)}
        >
          {isInstalling(file.id) ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
          {isInstalling(file.id) ? 'Installing…' : 'Install'}
        </Button>
      </div>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        loading ? (
          'Loading project...'
        ) : (
          <span className="flex items-center gap-2">
            {project?.name ?? 'Project'}
            {provider && <ProviderBadge provider={provider} />}
          </span>
        )
      }
      subtitle={project ? `${project.author} · ${formatNumber(project.downloads)} downloads` : undefined}
      size="xl"
      fullScreen
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-[10.5px] text-neutral-600">
            {installedEntry?.liveApplied
              ? 'Applied live in the running game — no restart needed.'
              : installedEntry
                ? 'Already installed. Use the Files tab to pick another version.'
                : instanceId
                  ? 'Installs the newest file matching the instance version and loader, with dependencies resolved.'
                  : project?.type === 'modpack'
                    ? 'This will create a new instance.'
                    : 'Open an instance to install this content.'}
          </span>
          <Button
            variant={installedEntry ? 'success' : 'primary'}
            onClick={() => void install()}
            disabled={!project || isInstalling('latest') || isInstalling('pack') || Boolean(installedEntry)}
          >
            {isInstalling('latest') || isInstalling('pack') ? (
              <Spinner size={14} />
            ) : installedEntry ? (
              <Star size={14} />
            ) : (
              <Download size={14} />
            )}
            {installedEntry ? 'Installed' : compatibleInstallLabel}
          </Button>
        </div>
      }
    >
      {loading ? (
        <div className="space-y-4 p-6">
          <div className="flex gap-4">
            <Skeleton className="h-28 w-28" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <Skeleton className="h-48 w-full" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <X size={26} className="text-red-400" />
          <p className="mt-3 text-sm font-medium text-neutral-200">Could not load this project</p>
          <p className="mt-1 max-w-md text-xs text-neutral-500">{error}</p>
        </div>
      ) : project ? (
        <div className="flex min-h-[60vh] flex-col lg:flex-row">
          <div className="min-w-0 flex-1 border-white/5 lg:border-r">
            <div className="flex gap-4 border-b border-white/5 p-5">
              <div className="checker h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-white/10">
                {project.iconUrl ? (
                  <img src={project.iconUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center"><Package size={26} className="text-neutral-600" /></div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">{project.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">{project.summary}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {project.categories.slice(0, 6).map((category) => (
                    <Badge key={category}>{category}</Badge>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[10.5px] text-neutral-500">
                  <span className="flex items-center gap-1"><Download size={11} /> {formatNumber(project.downloads)}</span>
                  <span className="flex items-center gap-1"><Calendar size={11} /> {formatDate(project.updated)}</span>
                  {project.license && <span className="flex items-center gap-1"><Star size={11} /> {project.license}</span>}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 border-b border-white/5 px-5 py-2">
              <Segmented
                size="sm"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'description', label: 'Description' },
                  { value: 'versions', label: 'Files', count: project.files.length }
                ]}
              />
              <div className="flex-1" />
              <button
                onClick={() => void window.api.app.openExternal(project.url ?? `https://modrinth.com/project/${project.slug}`)}
                className="flex items-center gap-1 text-[10.5px] text-neutral-500 hover:text-accent"
              >
                Open page <ExternalLink size={10} />
              </button>
            </div>

            <div className="p-5">
              {tab === 'description' ? (
                <>
                  {project.gallery.length > 0 && (
                    <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
                      {project.gallery.slice(0, 8).map((image) => (
                        <button
                          key={image}
                          onClick={() => void window.api.app.openExternal(image)}
                          className="h-24 w-40 shrink-0 overflow-hidden rounded-lg border border-white/5 bg-ink-800"
                        >
                          <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div
                    className="markdown-body"
                    dangerouslySetInnerHTML={{
                      __html:
                        project.provider === 'curseforge'
                          ? sanitizeHtml(project.body || `<p>${project.summary}</p>`)
                          : simpleMarkdown(project.body || project.summary)
                    }}
                  />
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[9.5px] uppercase tracking-wider text-neutral-600">Minecraft version</span>
                      <Select
                        value={versionFilter}
                        onChange={(event) => setVersionFilter(event.target.value)}
                        className="h-8 w-[150px] text-[11.5px]"
                      >
                        <option value="all">All versions</option>
                        {versions.map((version) => (
                          <option key={version} value={version}>
                            {version}
                            {target?.mcVersion === version ? ' (instance)' : ''}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[9.5px] uppercase tracking-wider text-neutral-600">Loader</span>
                      <Select
                        value={loaderFilter}
                        onChange={(event) => setLoaderFilter(event.target.value)}
                        className="h-8 w-[140px] text-[11.5px]"
                      >
                        <option value="all">All loaders</option>
                        {loaders.map((loader) => (
                          <option key={loader} value={loader}>
                            {loaderLabel(loader as never)}
                            {target?.loader && normalizeLoader(target.loader) === loader ? ' (instance)' : ''}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <div className="flex items-center gap-1.5 pb-1.5">
                      <Toggle checked={showPrerelease} onChange={setShowPrerelease} />
                      <span className="text-[11px] text-neutral-400">Show beta / alpha</span>
                    </div>
                    <div className="flex-1" />
                    <span className="pb-2 text-[10px] text-neutral-600">{visibleFiles.length} files</span>
                  </div>

                  {fileGroups.length === 0 && (
                    <p className="py-10 text-center text-xs text-neutral-500">
                      No files match these filters. Try “Show beta / alpha” or another version.
                    </p>
                  )}

                  <div className="space-y-2">
                    {fileGroups.map(([version, files]) => {
                      const isOpen = openGroups.has(version)
                      const isExpanded = expandedGroups.has(version)
                      const best = compatibleFile(files)
                      const rows = isExpanded ? files : [best]
                      const shownLoaders = [...new Set(files.flatMap((file) => file.loaders.map(normalizeLoader)))]
                      return (
                        <div key={version} className="overflow-hidden rounded-xl border border-white/5 bg-ink-850/60">
                          <button
                            onClick={() =>
                              setOpenGroups((current) => {
                                const next = new Set(current)
                                if (next.has(version)) next.delete(version)
                                else next.add(version)
                                return next
                              })
                            }
                            className="flex w-full items-center gap-2 px-3 py-2 text-left"
                          >
                            <ChevronDown
                              size={13}
                              className={cn('text-neutral-500 transition-transform', !isOpen && '-rotate-90')}
                            />
                            <span className="text-[12px] font-semibold text-neutral-200">Minecraft {version}</span>
                            {target?.mcVersion === version && <Badge color="accent">Your instance</Badge>}
                            <span className="flex flex-wrap gap-1">
                              {shownLoaders.map((loader) => (
                                <span key={loader} className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[9px] text-neutral-500">
                                  {loaderLabel(loader as never)}
                                </span>
                              ))}
                            </span>
                            <span className="flex-1" />
                            <span className="text-[10px] text-neutral-600">{files.length} build{files.length === 1 ? '' : 's'}</span>
                          </button>
                          {isOpen && (
                            <div className="space-y-1.5 border-t border-white/[0.04] p-2">
                              {rows.map((file) => renderRow(file, file.id === best.id))}
                              {files.length > 1 && (
                                <button
                                  onClick={() =>
                                    setExpandedGroups((current) => {
                                      const next = new Set(current)
                                      if (next.has(version)) next.delete(version)
                                      else next.add(version)
                                      return next
                                    })
                                  }
                                  className="w-full rounded-md py-1.5 text-center text-[10.5px] font-medium text-accent hover:bg-accent/5"
                                >
                                  {isExpanded ? 'Show only the recommended build' : `Show all ${files.length} builds`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <aside className="w-full shrink-0 space-y-4 p-5 lg:w-[260px]">
            <div>
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Supported versions</p>
              <div className="flex flex-wrap gap-1">
                {project.versions.slice(0, 16).map((version) => <Badge key={version}>{version}</Badge>)}
              </div>
            </div>
            {project.loaders.length > 0 && (
              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Loaders</p>
                <div className="flex flex-wrap gap-1">
                  {[...new Set(project.loaders.map(normalizeLoader))].map((loader) => (
                    <Badge key={loader} color="purple">{loaderLabel(loader as never)}</Badge>
                  ))}
                </div>
              </div>
            )}
            {project.links.length > 0 && (
              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Links</p>
                <div className="space-y-1">
                  {project.links.map((link) => (
                    <button
                      key={link.url}
                      onClick={() => void window.api.app.openExternal(link.url)}
                      className="flex w-full items-center justify-between rounded-lg border border-white/5 bg-ink-800 px-2.5 py-1.5 text-[11px] text-neutral-400 hover:text-white"
                    >
                      {link.label} <ExternalLink size={10} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="rounded-xl border border-white/5 bg-ink-800/60 p-3 text-[10.5px] leading-relaxed text-neutral-500">
              <p className="mb-1 flex items-center gap-1.5 font-medium text-neutral-300"><RefreshCw size={11} /> Update checks</p>
              Installed files are tracked by project and version, so Update all can detect newer builds that match this
              instance's loader and Minecraft version.
            </div>
          </aside>
        </div>
      ) : null}
    </Modal>
  )
}
