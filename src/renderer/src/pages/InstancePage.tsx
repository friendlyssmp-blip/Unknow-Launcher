import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowLeft,
  Boxes,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  Folder,
  FolderOpen,
  Globe2,
  Image as ImageIcon,
  Loader2,
  PackageOpen,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Settings2,
  Square,
  Trash2,
  UploadCloud,
  Wrench
} from 'lucide-react'
import { useApp } from '../store'
import { DeleteInstanceDialog } from '../components/DeleteInstanceDialog'
import { Badge, Button, EmptyState, IconButton, Modal, ProgressBar, Segmented, Select, Skeleton, Spinner, Toggle } from '../components/ui'
import { ContentTable } from '../components/ContentTable'
import { ModTable } from '../components/ModTable'
import { BrowseModal } from '../components/BrowseModal'
import { AnimatedImage } from '../components/AnimatedImage'
import { InstanceSettingsModal } from '../components/InstanceSettingsModal'
import { ModToolsDialog } from '../components/ModToolsDialog'
import { cn, formatBytes, formatDate, formatPlaytime, instanceIcon, loaderLabel, mediaUrl, timeAgo } from '../lib/utils'
import type { ContentType, InstalledContent, Instance, LogLine, ScreenshotInfo, WorldInfo } from '@shared/types'

const CONTENT_TABS: { type: ContentType | 'worlds'; label: string }[] = [
  { type: 'mod', label: 'Mods' },
  { type: 'datapack', label: 'Data Packs' },
  { type: 'resourcepack', label: 'Resource Packs' },
  { type: 'shader', label: 'Shaders' },
  { type: 'worlds', label: 'Worlds' }
]

/** Vanilla has no loader, so only packs and worlds can be installed. */
const VANILLA_TABS: (ContentType | 'worlds')[] = ['resourcepack', 'datapack', 'worlds']

export function InstancePage({ instanceId }: { instanceId: string }): React.JSX.Element {
  const { instances, refreshInstances, navigate, toast, progress, route, tasks } = useApp()
  const [instance, setInstance] = useState<Instance | null>(instances.find((entry) => entry.id === instanceId) ?? null)
  const [tab, setTab] = useState<'content' | 'logs' | 'screenshots'>('content')
  const [contentTab, setContentTab] = useState<ContentType | 'worlds'>('mod')
  const [counts, setCounts] = useState<Record<string, number>>({})
  // Set once the Mods tab has reported its own scan count.
  const modsCounted = useRef(false)
  const [browseOpen, setBrowseOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState<'mrpack' | 'curseforge'>('mrpack')
  const [exporting, setExporting] = useState(false)
  const [backupsOpen, setBackupsOpen] = useState(false)
  const [backups, setBackups] = useState<{ name: string; path: string; size: number; createdAt: number }[]>([])
  const [repairing, setRepairing] = useState(false)
  const [logs, setLogs] = useState<LogLine[]>([])
  const [logFilter, setLogFilter] = useState<'all' | 'errors'>('all')
  const [worlds, setWorlds] = useState<WorldInfo[]>([])
  const [pendingWorld, setPendingWorld] = useState<WorldInfo | null>(null)
  const [worldCopy, setWorldCopy] = useState(true)
  const [screenshots, setScreenshots] = useState<ScreenshotInfo[]>([])
  const [preview, setPreview] = useState<ScreenshotInfo | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [pending, setPending] = useState(0)
  // A change arrived while another tab was open: mark Content with a dot.
  const [contentDirty, setContentDirty] = useState(false)
  // One-line notice for files that changed outside the launcher; hides itself.
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [restarting, setRestarting] = useState(false)
  const [bannerHidden, setBannerHidden] = useState(false)
  const [modTools, setModTools] = useState<'clean' | 'update' | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)

  const running = instance?.status === 'running'
  const starting = instance ? ['preparing', 'launching', 'downloading'].includes(instance.status) : false
  // The per-instance bar is the global task for this instance: it replaces the
  // old "Running Forge installer..." line with real progress.
  const instanceTask = tasks.find((task) => task.instanceId === instanceId && task.state === 'running')

  useEffect(() => {
    if (route.page !== 'instance' || route.instanceId !== instanceId) return
    if (route.action === 'browse') setBrowseOpen(true)
    if (route.action === 'settings') setSettingsOpen(true)
    if (route.action === 'clean') setModTools('clean')
    if (route.action === 'update-pack') setModTools('update')
  }, [route.action, route.instanceId, route.page, instanceId])

  useEffect(() => {
    if (!instance || instance.loader !== 'vanilla') return
    if (contentTab === 'mod' || contentTab === 'shader') setContentTab('resourcepack')
  }, [instance?.loader, contentTab])

  useEffect(() => {
    if (!menuPos) return
    const close = (): void => setMenuPos(null)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuPos])

  const openMenu = (): void => {
    if (menuPos) {
      setMenuPos(null)
      return
    }
    const rect = menuBtnRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 240
    const height = 340
    const top = window.innerHeight - rect.bottom > height + 16 ? rect.bottom + 8 : Math.max(8, rect.top - height - 8)
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width))
    setMenuPos({ top, left })
  }

  useEffect(() => {
    window.api.instances
      .get(instanceId)
      .then((value) => setInstance(value))
      .catch(() => setInstance(null))
    // Adopt a game that outlived a launcher restart and drop stale Running badges.
    window.api.instances.reconcile().catch(() => undefined)
  }, [instanceId, refreshKey])

  useEffect(() => {
    const fromStore = instances.find((entry) => entry.id === instanceId)
    if (fromStore) setInstance(fromStore)
  }, [instances, instanceId])

  const loadCounts = (): void => {
    Promise.allSettled([
      window.api.instances.content(instanceId, 'mod'),
      window.api.instances.content(instanceId, 'datapack'),
      window.api.instances.content(instanceId, 'resourcepack'),
      window.api.instances.content(instanceId, 'shader'),
      window.api.instances.worlds(instanceId)
    ]).then((results) => {
      const next: Record<string, number> = {}
      // Every badge, mods included, is filled from the content index first, so
      // an instance never opens saying "0 mods" while the folder has 60. The
      // Mods tab overrides the number with its own scan when that finishes.
      const keys = ['mod', 'datapack', 'resourcepack', 'shader']
      results.forEach((result, index) => {
        if (result.status !== 'fulfilled') return
        if (index < 4) {
          // The Mods tab owns the mod number: its scan is the only source that
          // also removes jars and duplicates. The content index still fills it
          // until the first scan lands.
          if (keys[index] !== 'mod' || !modsCounted.current) {
            next[keys[index]] = (result.value as InstalledContent[]).length
          }
        }
        if (index === 4) next.worlds = (result.value as WorldInfo[]).length
      })
      // Merged, not replaced: a folder diff must not wipe the number the Mods
      // tab already reported.
      setCounts((current) => ({ ...current, ...next }))
      if (results[4]?.status === 'fulfilled') setWorlds(results[4].value as WorldInfo[])
    })
    window.api.instances
      .pendingRestart(instanceId)
      .then(setPending)
      .catch(() => undefined)
  }

  useEffect(() => {
    loadCounts()
  }, [instanceId, refreshKey])

  useEffect(() => {
    const unsubscribe = window.api.instances.onContentChange((event) => {
      if (event.instanceId !== instanceId) return
      setPending(event.pending)
      setBannerHidden(false)
      if (tab !== 'content') setContentDirty(true)
      loadCounts()
    })
    return unsubscribe
  }, [instanceId, refreshKey, tab])

  useEffect(() => {
    if (tab === 'content') setContentDirty(false)
  }, [tab])

  // A jar copied from the explorer or a pack deleted by hand: one short line
  // for five seconds, without a modal or a reload.
  useEffect(() => {
    const unsubscribe = window.api.instances.onContentDiff((event) => {
      if (event.instanceId !== instanceId || !event.message) return
      setNotice(event.message)
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
      noticeTimer.current = setTimeout(() => setNotice(null), 5000)
    })
    return () => {
      unsubscribe()
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
      setNotice(null)
    }
  }, [instanceId])

  // The watcher gives the open instance its extra backup scan and is released
  // when the user leaves, so no folder handles outlive the view.
  useEffect(() => {
    void window.api.instances.watchContent(instanceId).catch(() => undefined)
    return () => {
      void window.api.instances.watchContent(null).catch(() => undefined)
    }
  }, [instanceId])

  useEffect(() => {
    if (tab !== 'logs') return
    let active = true
    window.api.instances.logs(instanceId).then((history) => {
      if (active) setLogs(history)
    })
    const unsubscribe = window.api.instances.onLog((event) => {
      if (event.instanceId !== instanceId) return
      setLogs((current) => [...current.slice(-1200), event.line])
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [tab, instanceId])

  useEffect(() => {
    if (tab === 'logs' && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [logs, tab])

  useEffect(() => {
    if (tab !== 'screenshots') return
    window.api.instances.screenshots(instanceId).then(setScreenshots)
  }, [tab, instanceId, refreshKey])

  // F2 in game or a shot copied from Explorer: the tab follows the folder.
  useEffect(() => {
    const unsubscribe = window.api.instances.onScreenshotsChanged((event) => {
      if (event.instanceId !== instanceId || tab !== 'screenshots') return
      window.api.instances.screenshots(instanceId).then(setScreenshots).catch(() => undefined)
    })
    return unsubscribe
  }, [instanceId, tab])

  const play = async (): Promise<void> => {
    if (!instance) return
    setPlaying(true)
    try {
      await window.api.instances.play(instance.id)
      setRefreshKey((value) => value + 1)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not launch the game')
    } finally {
      setPlaying(false)
      void refreshInstances()
    }
  }

  const kill = async (): Promise<void> => {
    try {
      await window.api.instances.kill(instanceId)
      toast('info', 'Minecraft stopped')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not stop the game')
    } finally {
      setRefreshKey((value) => value + 1)
      void refreshInstances()
    }
  }

  const restartGame = async (): Promise<void> => {
    setRestarting(true)
    try {
      await window.api.instances.restart(instanceId)
      toast('success', 'Restarting Minecraft to load your changes')
      setRefreshKey((value) => value + 1)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not restart the game')
    } finally {
      setRestarting(false)
      void refreshInstances()
    }
  }

  const repair = async (): Promise<void> => {
    setRepairing(true)
    setMenuPos(null)
    try {
      await window.api.instances.repair(instanceId)
      toast('success', 'Instance repaired and backup created')
      setRefreshKey((value) => value + 1)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Repair failed')
    } finally {
      setRepairing(false)
    }
  }

  const duplicate = async (): Promise<void> => {
    setMenuPos(null)
    try {
      const copy = await window.api.instances.duplicate(instanceId)
      await refreshInstances()
      toast('success', 'Instance duplicated')
      navigate({ page: 'instance', instanceId: copy.id })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Duplicate failed')
    }
  }

  const backupNow = async (): Promise<void> => {
    setMenuPos(null)
    try {
      const path = await window.api.instances.backup(instanceId)
      toast('success', `Backup created: ${path.split(/[\\/]/).pop()}`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Backup failed')
    }
  }

  const openBackups = async (): Promise<void> => {
    setMenuPos(null)
    setBackups(await window.api.instances.backups(instanceId))
    setBackupsOpen(true)
  }

  const doExport = async (): Promise<void> => {
    setExporting(true)
    try {
      const output = await window.api.instances.exportModpack(instanceId, exportFormat)
      toast('success', `Exported to ${output}`)
      setExportOpen(false)
      await window.api.app.showItemInFolder(output)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  const deleteWorld = async (world: WorldInfo, keepCopy: boolean): Promise<void> => {
    try {
      const entry = await window.api.instances.deleteWorld(instanceId, world.folder, { keepCopy })
      setWorlds((current) => current.filter((item) => item.folder !== world.folder))
      setCounts((current) => ({ ...current, worlds: Math.max(0, (current.worlds ?? 1) - 1) }))
      setPendingWorld(null)
      toast(
        'success',
        keepCopy ? `${world.name} moved to the trash, with a safety copy.` : `${world.name} moved to the instance trash.`,
        entry
          ? {
              label: 'Undo',
              run: () => {
                void window.api.instances
                  .restoreTrash(instanceId, [entry.id])
                  .then(() => window.api.instances.worlds(instanceId))
                  .then((list) => {
                    setWorlds(list)
                    setCounts((current) => ({ ...current, worlds: list.length }))
                  })
                  .catch((error) => toast('error', error instanceof Error ? error.message : 'Could not restore the world'))
              }
            }
          : undefined,
        'World deleted'
      )
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete this world')
    }
  }

  const backupWorld = async (world: WorldInfo): Promise<void> => {
    const path = await window.api.instances.backupWorld(instanceId, world.folder)
    toast('success', `World backed up to ${path.split(/[\\/]/).pop()}`)
  }

  const filteredLogs = useMemo(
    () => (logFilter === 'errors' ? logs.filter((line) => line.stream === 'stderr') : logs),
    [logs, logFilter]
  )

  const copyLogs = async (): Promise<void> => {
    await navigator.clipboard.writeText(filteredLogs.map((line) => line.line).join('\n'))
    toast('success', 'Logs copied to clipboard')
  }

  if (!instance) {
    return (
      <div className="flex h-full flex-col items-center justify-center">
        <Boxes size={30} className="text-neutral-700" />
        <p className="mt-3 text-sm text-neutral-400">Instance not found</p>
        <Button variant="secondary" className="mt-4" onClick={() => navigate({ page: 'instances' })}>
          <ArrowLeft size={13} /> Back to instances
        </Button>
      </div>
    )
  }

  const icon = instanceIcon(instance)
  const contentTabs = CONTENT_TABS.filter(
    (entry) => instance.loader !== 'vanilla' || VANILLA_TABS.includes(entry.type)
  )

  return (
    <div className="pb-8">
      {/* Banner header: the instance image stays visible instead of being blurred
          into the background, with the same actions on the right. */}
      <div className="relative overflow-hidden border-b border-white/5 bg-ink-850">
        {(instance.banner || icon) && (
          <AnimatedImage
            src={mediaUrl(instance.banner) ?? icon}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45"
          />
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(13,12,10,0.35) 0%, rgba(13,12,10,0.75) 55%, rgba(13,12,10,0.96) 100%)'
          }}
        />
        <div className="relative px-6 py-5">
          <button onClick={() => navigate({ page: 'instances' })} className="mb-3 flex items-center gap-1 text-[10.5px] text-neutral-500 hover:text-white">
            <ArrowLeft size={11} /> My Instances <span className="text-neutral-700">/</span> <span className="text-neutral-400">{instance.name}</span>
          </button>

          <div className="flex flex-wrap items-start gap-4">
            <div className="h-[74px] w-[74px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-accent/25 to-ink-700 shadow-xl">
              {icon ? <AnimatedImage src={icon} className="h-full w-full object-cover" /> : <Boxes size={26} className="m-auto mt-6 text-neutral-500" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-semibold tracking-tight text-white">{instance.name}</h1>
                <Badge color="neutral">Minecraft {instance.mcVersion}</Badge>
                <span title={instance.loader === 'legacyfabric' ? 'This version uses Legacy Fabric under the hood.' : undefined}>
                  <Badge color={instance.loader === 'fabric' || instance.loader === 'legacyfabric' ? 'yellow' : instance.loader === 'forge' ? 'red' : instance.loader === 'neoforge' ? 'accent' : 'purple'}>
                    {loaderLabel(instance.loader)} {instance.loaderVersion}
                  </Badge>
                </span>
                {instance.group && <Badge color="blue">{instance.group}</Badge>}
                {instance.modpack && <Badge color="green">Modpack</Badge>}
              </div>
              <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-neutral-500">
                {instance.description || 'No description yet. Edit this instance to add one.'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-[10.5px] text-neutral-500">
                <span className="flex items-center gap-1"><Clock size={10} /> Last played {timeAgo(instance.lastPlayed)}</span>
                <span className="flex items-center gap-1"><RefreshCw size={10} /> {formatPlaytime(instance.playtimeMs)} played</span>
                <span className="flex items-center gap-1"><Boxes size={10} /> {instance.settings.maxRamMb} MB RAM</span>
                <span className="flex items-center gap-1"><Folder size={10} /> {instance.settings.javaPath ? 'Custom Java' : 'Automatic Java'}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <IconButton onClick={() => setSettingsOpen(true)} title="Instance settings">
                <Settings2 size={16} />
              </IconButton>
              <div className="flex items-stretch overflow-hidden rounded-lg">
                <button
                  className={cn(
                    'flex h-11 items-center gap-2 rounded-l-lg px-5 text-[13px] font-semibold text-white transition-colors disabled:cursor-not-allowed',
                    running
                      ? 'bg-red-500 hover:bg-red-600'
                      : starting
                        ? 'bg-ink-700 text-neutral-400'
                        : 'bg-accent text-ink-950 hover:brightness-105'
                  )}
                  onClick={() => void (running ? kill() : play())}
                  disabled={playing || starting}
                >
                  {running ? (
                    <Square size={14} fill="currentColor" />
                  ) : starting ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Play size={15} fill="currentColor" />
                  )}
                  {running ? 'Stop' : starting ? 'Starting...' : 'Play'}
                </button>
                <button
                  ref={menuBtnRef}
                  onClick={openMenu}
                  className={cn(
                    'flex h-11 w-9 items-center justify-center rounded-r-lg transition-colors',
                    running
                      ? 'bg-red-500 text-white hover:bg-red-600'
                      : starting
                        ? 'bg-ink-700 text-neutral-400'
                        : 'bg-accent text-ink-950 hover:brightness-105'
                  )}
                  aria-label="Instance actions"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(menuPos)}
                >
                  <ChevronDown size={15} className={cn('transition-transform', menuPos && 'rotate-180')} />
                </button>
              </div>
            </div>
          </div>

          {menuPos &&
            createPortal(
              <>
                <div className="fixed inset-0 z-[60]" onMouseDown={() => setMenuPos(null)} onContextMenu={(event) => { event.preventDefault(); setMenuPos(null) }} />
                <div
                  className="fixed z-[61] w-60 rounded-xl border border-white/10 bg-ink-800 p-1 shadow-2xl animate-slide-up"
                  style={{ top: menuPos.top, left: menuPos.left }}
                  role="menu"
                >
                  {running ? (
                    <MenuItem icon={<Square size={13} />} label="Stop" onClick={() => { setMenuPos(null); void kill() }} />
                  ) : (
                    <MenuItem icon={<Play size={13} />} label="Play" onClick={() => { setMenuPos(null); void play() }} />
                  )}
                  <MenuItem icon={<Settings2 size={13} />} label="Launch options" onClick={() => { setMenuPos(null); setSettingsOpen(true) }} />
                  <MenuItem icon={<FolderOpen size={13} />} label="Open folder" onClick={() => { setMenuPos(null); void window.api.instances.openFolder(instanceId) }} />
                  <MenuItem icon={<Copy size={13} />} label="Duplicate" onClick={() => void duplicate()} />
                  <MenuItem icon={<Download size={13} />} label="Export modpack" onClick={() => { setMenuPos(null); setExportOpen(true) }} />
                  <div className="my-1 border-t border-white/5" />
                  <MenuItem icon={<RefreshCw size={13} />} label={repairing ? 'Repairing...' : 'Repair files'} onClick={() => void repair()} />
                  <MenuItem icon={<ArchiveRestore size={13} />} label="Backup now" onClick={() => void backupNow()} />
                  <MenuItem icon={<RotateCcw size={13} />} label="Backups" onClick={() => void openBackups()} />
                  <div className="my-1 border-t border-white/5" />
                  <MenuItem icon={<Trash2 size={13} />} label="Delete instance" danger onClick={() => { setMenuPos(null); setDeleteOpen(true) }} />
                </div>
              </>,
              document.body
            )}

          {instanceTask ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-accent/15 bg-accent/[0.04] px-3 py-2">
              <Spinner size={12} className="text-accent" />
              <span className="min-w-0 truncate text-[10.5px] text-neutral-300">
                {instanceTask.detail ?? instanceTask.title}
              </span>
              {instanceTask.percent !== undefined && (
                <span className="text-[9.5px] text-neutral-500">{Math.round(instanceTask.percent)}%</span>
              )}
              {instanceTask.etaSeconds ? (
                <span className="text-[9.5px] text-neutral-600">{instanceTask.etaSeconds}s left</span>
              ) : null}
              <ProgressBar
                className="max-w-xs"
                value={instanceTask.percent ?? 0}
                max={100}
                indeterminate={instanceTask.percent === undefined}
              />
            </div>
          ) : progress && progress.instanceId === instanceId ? (
            <div className="mt-3 flex items-center gap-3 rounded-lg border border-accent/15 bg-accent/[0.04] px-3 py-2">
              <Spinner size={12} className="text-accent" />
              <span className="text-[10.5px] text-neutral-300">{progress.detail ?? progress.stage}</span>
              <ProgressBar className="max-w-xs" value={progress.current} max={progress.total} />
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-white/5 px-5">
        {[
          { value: 'content' as const, label: 'Content', icon: <Boxes size={13} /> },
          { value: 'logs' as const, label: 'Logs', icon: <ArchiveRestore size={13} /> },
          { value: 'screenshots' as const, label: 'Screenshots', icon: <ImageIcon size={13} /> }
        ].map((entry) => (
          <button
            key={entry.value}
            onClick={() => setTab(entry.value)}
            className={cn(
              'relative flex items-center gap-1.5 px-3 py-3 text-[12px] font-medium transition-colors',
              tab === entry.value ? 'text-white' : 'text-neutral-500 hover:text-neutral-300'
            )}
          >
            {entry.icon}
            {entry.label}
            {entry.value === 'content' && contentDirty && tab !== 'content' && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-accent"
                title="Files changed on disk — open to see the updated list"
              />
            )}
            {tab === entry.value && <span className="absolute inset-x-2 bottom-0 h-[2px] bg-accent" />}
          </button>
        ))}
        <div className="flex-1" />
        {tab === 'content' && (
          <Button variant="primary" size="sm" onClick={() => setBrowseOpen(true)}>
            <Plus size={13} /> Add Content
          </Button>
        )}
      </div>

      {notice && (
        <div className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-white/10 bg-ink-800 px-3 py-2 text-[11px] text-neutral-300">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
          <span className="truncate">{notice}</span>
        </div>
      )}

      {tab === 'content' && (
        <div>
          {running && pending > 0 && !bannerHidden && (
            <div className="mx-5 mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2.5">
              <AlertTriangle size={15} className="shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-amber-100">
                  Minecraft is running. New files are saved and will load after a restart.
                </p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-amber-200/70">
                  {pending} change{pending === 1 ? '' : 's'} waiting — Fabric, Forge and NeoForge read mods when the game starts.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={() => void restartGame()} disabled={restarting}>
                {restarting ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                {restarting ? 'Restarting...' : 'Restart game to apply'}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setBannerHidden(true)} disabled={restarting}>
                Keep playing
              </Button>
            </div>
          )}
          {instance.loader === 'vanilla' && (
            <div className="mx-5 mt-3 flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] leading-relaxed text-neutral-400">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-neutral-500" />
              Vanilla does not support mods or shaders. Resource packs, data packs and worlds work as usual; use Fabric,
              Forge, NeoForge or Quilt for anything else.
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1 border-b border-white/5 px-5 py-2">
            {contentTabs.map((entry) => (
              <button
                key={entry.type}
                onClick={() => setContentTab(entry.type)}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
                  contentTab === entry.type ? 'bg-white/[0.07] text-white' : 'text-neutral-500 hover:text-neutral-200'
                )}
              >
                {entry.label}
                <span className={cn('rounded px-1 text-[9.5px]', contentTab === entry.type ? 'bg-black/30 text-neutral-300' : 'bg-white/5 text-neutral-600')}>
                  {counts[entry.type] ?? 0}
                </span>
              </button>
            ))}
            {contentTab === 'mod' && instance.loader !== 'vanilla' && (
              <>
                <div className="flex-1" />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={running}
                  title={running ? 'Stop the game before changing mods' : 'Find duplicates, outdated and incompatible mods'}
                  onClick={() => setModTools('clean')}
                >
                  <Eraser size={12} /> Clean mods
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={running}
                  title={running ? 'Stop the game before changing mods' : 'Update the pack or migrate to another version'}
                  onClick={() => setModTools('update')}
                >
                  <PackageOpen size={12} /> Update modpack
                </Button>
              </>
            )}
          </div>

          {contentTab === 'worlds' ? (
            <div>
              {worlds.length === 0 ? (
                <EmptyState
                  icon={<Globe2 size={26} />}
                  title="No worlds yet"
                  description="Worlds appear here after you create or download one. You can back them up before risky updates."
                />
              ) : (
                <div className="divide-y divide-white/[0.03]">
                  {worlds.map((world) => (
                    <div key={world.folder} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-white/[0.02]">
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-white/10 bg-ink-800">
                        {world.iconUrl ? <img src={mediaUrl(world.iconUrl)} alt="" className="h-full w-full object-cover" /> : <Globe2 size={16} className="m-auto mt-2.5 text-neutral-600" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-neutral-200">{world.name}</p>
                        <p className="text-[10px] text-neutral-600">{formatBytes(world.size)} · {timeAgo(world.lastPlayed)}</p>
                      </div>
                      <IconButton onClick={() => void backupWorld(world)} title="Backup world"><ArchiveRestore size={14} /></IconButton>
                      <IconButton onClick={() => void window.api.app.openPath('folder', world.path)} title="Open folder"><FolderOpen size={14} /></IconButton>
                      <IconButton onClick={() => setPendingWorld(world)} title="Delete world" className="hover:text-red-400"><Trash2 size={14} /></IconButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : contentTab === 'mod' ? (
            <ModTable
              key={`mod-${refreshKey}`}
              instance={instance}
              onCountChange={(count) => {
                modsCounted.current = true
                setCounts((current) => ({ ...current, mod: count }))
              }}
            />
          ) : (
            <ContentTable
              key={`${contentTab}-${refreshKey}`}
              instanceId={instanceId}
              type={contentTab}
              onCountChange={(count) => setCounts((current) => ({ ...current, [contentTab]: count }))}
            />
          )}
        </div>
      )}

      <Modal
        open={Boolean(pendingWorld)}
        onClose={() => setPendingWorld(null)}
        title="Delete world"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPendingWorld(null)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => pendingWorld && void deleteWorld(pendingWorld, worldCopy)}>
              <Trash2 size={12} /> Delete world
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs leading-relaxed text-neutral-400">
          <p>
            Delete <span className="font-medium text-neutral-100">{pendingWorld?.name}</span>? The folder moves to this
            instance's trash, so it can still be restored if you change your mind.
          </p>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-white/5 bg-ink-800 px-3 py-2">
            <input
              type="checkbox"
              checked={worldCopy}
              onChange={(event) => setWorldCopy(event.target.checked)}
              className="mt-0.5 accent-[rgb(var(--accent))]"
            />
            <span>
              <span className="block text-[11.5px] font-medium text-neutral-200">Keep a full copy in backups</span>
              <span className="block text-[10.5px] text-neutral-500">
                A zip is written before anything moves, so the world survives even if the trash is emptied.
              </span>
            </span>
          </label>
          {instance.status === 'running' && (
            <p className="text-amber-200/80">Minecraft is running. Close it first if the folder is locked.</p>
          )}
        </div>
      </Modal>

      {tab === 'logs' && (
        <div>
          {instance.status === 'crashed' && (
            <div className="mx-5 mt-3 rounded-xl border border-red-500/20 bg-red-500/[0.04] p-3">
              <p className="flex items-center gap-2 text-[12px] font-medium text-red-300"><Wrench size={13} /> Minecraft exited unexpectedly</p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-neutral-400">
                Common fixes: allocate more RAM, remove the mod named in the last stack trace, verify your Java version,
                or run Repair files. The newest crash report is in the instance folder under crash-reports.
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-5 py-2">
            <Select value={logFilter} onChange={(event) => setLogFilter(event.target.value as typeof logFilter)} className="h-8 w-[130px] text-[11px]">
              <option value="all">All output</option>
              <option value="errors">Errors only</option>
            </Select>
            <span className="text-[10px] text-neutral-600">{logs.length} lines</span>
            <div className="flex-1" />
            <Button size="sm" variant="secondary" onClick={() => void copyLogs()}><Copy size={12} /> Copy</Button>
            <Button size="sm" variant="secondary" onClick={() => { void refreshInstances(); setRefreshKey((value) => value + 1) }}><RefreshCw size={12} /> Refresh</Button>
            <Button size="sm" variant="secondary" onClick={() => void window.api.instances.openFolder(instanceId)}><FolderOpen size={12} /> Instance folder</Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void window.api.app.openExternal(
                  `https://github.com/friendlyssmp-blip/Unknow-Launcher/issues/new?body=${encodeURIComponent(
                    `**Instance:** ${instance.name}\n**Minecraft:** ${instance.mcVersion}\n**Loader:** ${instance.loader} ${instance.loaderVersion ?? ''}\n\n\`\`\`\n${logs.slice(-60).map((line) => line.line).join('\n')}\n\`\`\``
                  )}`
                )
              }
            >
              <UploadCloud size={12} /> Report
            </Button>
            {running && <Button size="sm" variant="danger" onClick={() => void kill()}><Square size={11} fill="currentColor" /> Stop</Button>}
          </div>
          <div ref={logRef} className="h-[calc(100vh-340px)] min-h-[280px] overflow-y-auto bg-ink-950 px-4 py-3">
            {filteredLogs.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <ArchiveRestore size={24} className="text-neutral-700" />
                <p className="mt-2 text-[11.5px] text-neutral-500">Launch the game to see live logs here.</p>
              </div>
            ) : (
              filteredLogs.map((line, index) => (
                <div
                  key={`${line.time}-${index}`}
                  className={cn(
                    'log-line',
                    line.stream === 'stderr' ? 'text-red-400' : /WARN/i.test(line.line) ? 'text-amber-400' : /INFO/i.test(line.line) ? 'text-neutral-400' : 'text-neutral-500'
                  )}
                >
                  {line.line}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'screenshots' && (
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs text-neutral-500">{screenshots.length} screenshots</p>
            <Button size="sm" variant="secondary" onClick={() => void window.api.instances.openFolder(instanceId)}>
              <FolderOpen size={12} /> Open folder
            </Button>
          </div>
          {screenshots.length === 0 ? (
            <EmptyState icon={<ImageIcon size={26} />} title="No screenshots" description="Press F2 in game to capture a screenshot. Your best shots will show up here." />
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {screenshots.map((shot) => (
                <div key={shot.path} className="group relative overflow-hidden rounded-xl border border-white/5 bg-ink-800">
                  <button onClick={() => setPreview(shot)} className="block aspect-video w-full">
                    <img src={shot.url} alt={shot.name} className="h-full w-full object-cover" loading="lazy" />
                  </button>
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                    <span className="truncate text-[10px] text-neutral-500">{formatDate(shot.modified)}</span>
                    <span className="flex items-center">
                      <IconButton className="h-6 w-6" onClick={() => void window.api.app.showItemInFolder(shot.path)} title="Show in folder"><ExternalLink size={11} /></IconButton>
                      <IconButton
                        className="h-6 w-6 hover:text-red-400"
                        onClick={() => void window.api.instances.deleteScreenshot(instanceId, shot.path).then(() => setScreenshots((current) => current.filter((entry) => entry.path !== shot.path)))}
                        title="Delete"
                      >
                        <Trash2 size={11} />
                      </IconButton>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <BrowseModal
        open={browseOpen}
        onClose={() => setBrowseOpen(false)}
        instance={instance}
        initialType={contentTab === 'worlds' ? 'mod' : contentTab}
        onInstalled={() => {
          setRefreshKey((value) => value + 1)
          void loadCounts()
        }}
      />

      {modTools && (
        <ModToolsDialog
          open
          action={modTools}
          instance={instance}
          onClose={() => setModTools(null)}
        />
      )}

      <InstanceSettingsModal
        instance={instance}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => setRefreshKey((value) => value + 1)}
      />

      <DeleteInstanceDialog
        instance={instance}
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => {
          void refreshInstances()
          navigate({ page: 'instances' })
        }}
      />

      <Modal open={exportOpen} onClose={() => setExportOpen(false)} title="Export instance" size="sm">
        <div className="space-y-4">
          <p className="text-xs text-neutral-400">Export this instance so it can be shared or imported later.</p>
          <div className="grid gap-2">
            {[
              { value: 'mrpack' as const, title: '.mrpack', description: 'Modrinth format with download links for all installed content.' },
              { value: 'curseforge' as const, title: 'CurseForge zip', description: 'Manifest with CurseForge project and file IDs plus config overrides.' }
            ].map((option) => (
              <button
                key={option.value}
                onClick={() => setExportFormat(option.value)}
                className={cn(
                  'rounded-xl border p-3 text-left transition-colors',
                  exportFormat === option.value ? 'border-accent/40 bg-accent/[0.05]' : 'border-white/5 bg-ink-800 hover:border-white/10'
                )}
              >
                <p className="text-[12px] font-medium text-neutral-200">{option.title}</p>
                <p className="mt-0.5 text-[10.5px] text-neutral-500">{option.description}</p>
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setExportOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void doExport()} disabled={exporting}>
              {exporting ? <Spinner size={13} /> : <Download size={13} />} Export
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={backupsOpen} onClose={() => setBackupsOpen(false)} title="Instance backups" subtitle="Restore a snapshot of this instance folder.">
        {backups.length === 0 ? (
          <EmptyState icon={<ArchiveRestore size={24} />} title="No backups" description="Use Backup now from the instance menu to create one." />
        ) : (
          <div className="space-y-2">
            {backups.map((backup) => (
              <div key={backup.path} className="flex items-center gap-3 rounded-lg border border-white/5 bg-ink-800 p-3">
                <ArchiveRestore size={16} className="text-neutral-500" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-neutral-200">{backup.name}</p>
                  <p className="text-[10px] text-neutral-600">{formatBytes(backup.size)} · {formatDate(backup.createdAt)}</p>
                </div>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() =>
                    void window.api.instances.restore(instanceId, backup.path).then(() => {
                      toast('success', 'Backup restored')
                      setBackupsOpen(false)
                      setRefreshKey((value) => value + 1)
                    })
                  }
                >
                  <RotateCcw size={10} /> Restore
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.name ?? 'Screenshot'} fullScreen>
        {preview && (
          <div className="flex h-full items-center justify-center bg-black/40 p-4">
            <img src={preview.url} alt={preview.name} className="max-h-full max-w-full rounded-lg object-contain" />
          </div>
        )}
      </Modal>
    </div>
  )
}

function MenuItem({
  icon,
  label,
  onClick,
  danger
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  danger?: boolean
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[11.5px] transition-colors',
        danger ? 'text-red-400 hover:bg-red-500/5' : 'text-neutral-300 hover:bg-white/5'
      )}
    >
      {icon} {label}
    </button>
  )
}
