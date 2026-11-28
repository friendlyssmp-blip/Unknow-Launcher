import { useEffect, useMemo, useState } from 'react'
import { Calendar, Download, ExternalLink, FileArchive, Loader2, Package, RefreshCw, Star, X } from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, Modal, Segmented, Select, Skeleton, Spinner } from './ui'
import { cn, formatBytes, formatDate, formatNumber, sanitizeHtml, simpleMarkdown } from '../lib/utils'
import { installToast } from '../lib/live'
import type { ContentFile, InstalledContent, ProjectDetail, Provider } from '@shared/types'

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
  const [installing, setInstalling] = useState<string | null>(null)
  const [versionFilter, setVersionFilter] = useState('all')
  const [loaderFilter, setLoaderFilter] = useState('all')
  const [installed, setInstalled] = useState<InstalledContent[]>([])

  useEffect(() => {
    if (!open || !provider || !projectId) return
    setLoading(true)
    setError(null)
    setProject(null)
    setTab('description')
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
    return [...new Set(project.files.flatMap((file) => file.gameVersions))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  }, [project])

  const loaders = useMemo(() => {
    if (!project) return []
    return [...new Set(project.files.flatMap((file) => file.loaders))]
  }, [project])

  const filteredFiles = useMemo(() => {
    if (!project) return []
    return project.files
      .filter((file) => {
        if (versionFilter !== 'all' && !file.gameVersions.includes(versionFilter)) return false
        if (loaderFilter !== 'all' && !file.loaders.includes(loaderFilter)) return false
        return true
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }, [project, versionFilter, loaderFilter])

  // Default the Files tab to the open instance's Minecraft version and loader,
  // so the first row is the newest compatible build.
  useEffect(() => {
    if (!project || !instanceId) return
    const target = instances.find((entry) => entry.id === instanceId)
    if (!target) return
    if (project.files.some((file) => file.gameVersions.includes(target.mcVersion))) setVersionFilter(target.mcVersion)
    if (target.loader !== 'vanilla' && project.files.some((file) => file.loaders.includes(target.loader))) {
      setLoaderFilter(target.loader)
    }
  }, [project, instanceId])

  const install = async (file?: ContentFile): Promise<void> => {
    if (!provider || !projectId) return
    if (!instanceId) {
      if (project?.type === 'modpack') {
        setInstalling(file?.id ?? 'pack')
        try {
          const instance = await window.api.content.installModpack(provider, projectId, file?.id)
          await useApp.getState().refreshInstances()
          useApp.getState().navigate({ page: 'instance', instanceId: instance.id })
          onClose()
          toast('success', `${instance.name} installed`)
        } catch (reason) {
          toast('error', reason instanceof Error ? reason.message : 'Modpack install failed')
        } finally {
          setInstalling(null)
        }
        return
      }
      toast('error', 'Open an instance first to install this content.')
      return
    }
    setInstalling(file?.id ?? 'latest')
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
      setInstalling(null)
    }
  }

  const compatibleInstallLabel = project?.type === 'modpack' ? 'Install modpack' : 'Install latest compatible'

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
            <Badge color={provider === 'curseforge' ? 'accent' : 'green'}>{provider === 'curseforge' ? 'CurseForge' : 'Modrinth'}</Badge>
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
                ? `Already installed from ${installedEntry.provider === 'curseforge' ? 'CurseForge' : 'Modrinth'}. Use the Files tab to pick another version.`
              : instanceId
                ? 'Installed into the open instance with automatic dependency resolution.'
                : project?.type === 'modpack'
                  ? 'This will create a new instance.'
                  : 'Open an instance to install this content.'}
          </span>
          <Button
            variant={installedEntry ? 'success' : 'primary'}
            onClick={() => void install()}
            disabled={!project || Boolean(installing) || Boolean(installedEntry)}
          >
            {installing === 'latest' || installing === 'pack' ? <Spinner size={14} /> : installedEntry ? <Star size={14} /> : <Download size={14} />}
            {installedEntry
              ? `Installed (${installedEntry.provider === 'curseforge' ? 'CurseForge' : 'Modrinth'})`
              : compatibleInstallLabel}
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
                <div className="space-y-2">
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Select value={versionFilter} onChange={(event) => setVersionFilter(event.target.value)} className="h-8 w-auto text-xs">
                      <option value="all">All Minecraft versions</option>
                      {versions.map((version) => <option key={version} value={version}>{version}</option>)}
                    </Select>
                    <Select value={loaderFilter} onChange={(event) => setLoaderFilter(event.target.value)} className="h-8 w-auto text-xs">
                      <option value="all">All loaders</option>
                      {loaders.map((loader) => <option key={loader} value={loader}>{loader}</option>)}
                    </Select>
                    <Badge>{filteredFiles.length} files</Badge>
                  </div>
                  {filteredFiles.slice(0, 60).map((file, index) => (
                    <div key={file.id} className="flex items-center gap-3 rounded-lg border border-white/5 bg-ink-800/60 p-2.5">
                      <FileArchive size={16} className="shrink-0 text-neutral-500" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-neutral-200">{file.name}</p>
                        <p className="mt-0.5 truncate text-[10px] text-neutral-500">
                          {file.fileName} · {formatBytes(file.size)} · {file.gameVersions.slice(0, 4).join(', ')}
                          {file.gameVersions.length > 4 ? '...' : ''} · {formatDate(file.date)}
                        </p>
                      </div>
                      {index === 0 && <Badge color="green">Latest</Badge>}
                      <Badge color={file.releaseType === 'release' ? 'green' : file.releaseType === 'beta' ? 'yellow' : 'red'}>
                        {file.releaseType}
                      </Badge>
                      {file.dependencies.filter((dependency) => dependency.type === 'required').length > 0 && (
                        <Badge color="blue">{file.dependencies.filter((dependency) => dependency.type === 'required').length} deps</Badge>
                      )}
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => void install(file)}
                        disabled={Boolean(installing)}
                      >
                        {installing === file.id ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
                        Install
                      </Button>
                    </div>
                  ))}
                  {filteredFiles.length === 0 && <p className="py-10 text-center text-xs text-neutral-500">No files match these filters.</p>}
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
                  {project.loaders.map((loader) => <Badge key={loader} color="purple">{loader}</Badge>)}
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
