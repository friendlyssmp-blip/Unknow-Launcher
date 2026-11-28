import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArchiveRestore,
  Boxes,
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  Eraser,
  FileArchive,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Minus,
  PackageOpen,
  Play,
  Plus,
  Settings2,
  Square,
  Trash2
} from 'lucide-react'
import { useApp } from '../store'
import { AnimatedImage } from './AnimatedImage'
import { DeleteInstanceDialog } from './DeleteInstanceDialog'
import { ModToolsDialog, modToolsHint } from './ModToolsDialog'
import { Badge, Button, Modal } from './ui'
import { useTilt } from '../lib/useTilt'
import { cn, formatPlaytime, instanceIcon, loaderLabel, mediaUrl, timeAgo } from '../lib/utils'
import type { Instance, InstanceGroup } from '@shared/types'

const LOADER_COLORS: Record<string, string> = {
  vanilla: 'from-neutral-500/30 to-neutral-800/10',
  fabric: 'from-violet-400/30 to-violet-900/10',
  // Legacy Fabric is an implementation detail: same branding as Fabric.
  legacyfabric: 'from-violet-400/30 to-violet-900/10',
  forge: 'from-red-400/30 to-red-900/10',
  neoforge: 'from-fuchsia-400/30 to-fuchsia-900/10',
  quilt: 'from-pink-400/30 to-pink-900/10'
}

const LOADER_BADGE: Record<string, 'neutral' | 'yellow' | 'red' | 'accent' | 'purple'> = {
  vanilla: 'neutral',
  fabric: 'yellow',
  forge: 'red',
  neoforge: 'accent',
  quilt: 'purple'
}

function LoaderBadge({ instance, className }: { instance: Instance; className?: string }): React.JSX.Element {
  return (
    <Badge color={LOADER_BADGE[instance.loader] ?? 'neutral'} className={cn('capitalize', className)}>
      {loaderLabel(instance.loader)}
    </Badge>
  )
}

export function InstanceCard({ instance, view }: { instance: Instance; view: 'grid' | 'list' }): React.JSX.Element {
  const { navigate, toast, refreshInstances } = useApp()
  const tilt = useTilt(4)
  const icon = instanceIcon(instance)
  const banner = mediaUrl(instance.banner)
  const running = instance.status === 'running'
  const starting = ['preparing', 'launching', 'downloading'].includes(instance.status)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [groupOpen, setGroupOpen] = useState(false)
  const [groupList, setGroupList] = useState<InstanceGroup[]>([])
  const [moving, setMoving] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [modTools, setModTools] = useState<'clean' | 'update' | null>(null)
  const [busy, setBusy] = useState(false)
  // Both actions are refused while the game runs, with the reason on the row.
  const modToolsDisabled = modToolsHint(instance.loader, running)
  // Same payload My Instances reads when a card is dropped on a group header.
  const dragProps = {
    draggable: true,
    onDragStart: (event: React.DragEvent) => {
      event.dataTransfer.setData('text/unknow-instance', instance.id)
      event.dataTransfer.effectAllowed = 'move'
    }
  }

  useEffect(() => {
    if (!groupOpen) return
    window.api.groups
      .list()
      .then(setGroupList)
      .catch(() => setGroupList([]))
  }, [groupOpen])

  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null)
    }
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const play = async (event: React.MouseEvent): Promise<void> => {
    event.stopPropagation()
    if (running || starting) return
    try {
      await window.api.instances.play(instance.id)
      await refreshInstances()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not launch this instance')
    }
  }

  const stop = async (event: React.MouseEvent): Promise<void> => {
    event.stopPropagation()
    try {
      await window.api.instances.kill(instance.id)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not stop this instance')
    } finally {
      await refreshInstances()
    }
  }

  const playControl = (
    <button
      onClick={(event) => void (running ? stop(event) : play(event))}
      disabled={starting}
      title={running ? 'Stop' : starting ? 'Starting...' : 'Play'}
      aria-label={running ? `Stop ${instance.name}` : starting ? `Starting ${instance.name}` : `Play ${instance.name}`}
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg shadow-lg transition-colors',
        running
          ? 'bg-red-500 text-white hover:bg-red-600'
          : starting
            ? 'cursor-not-allowed bg-ink-700 text-neutral-400'
            : // Always visible: Play is the main action of a card, not a hover secret.
              'bg-accent text-ink-950 hover:brightness-110'
      )}
    >
      {running ? (
        <Square size={12} fill="currentColor" />
      ) : starting ? (
        <Loader2 size={13} className="animate-spin" />
      ) : (
        <Play size={13} fill="currentColor" />
      )}
    </button>
  )

  const openMenu = (event: React.MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    const width = 232
    const height = 476
    setMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8))
    })
  }

  const closeMenu = (): void => setMenu(null)

  const changeImage = async (): Promise<void> => {
    closeMenu()
    try {
      await window.api.instances.setIcon(instance.id)
      await refreshInstances()
      toast('success', 'Instance image updated')
    } catch (error) {
      if (error instanceof Error && error.message !== 'No image selected') toast('error', error.message)
    }
  }

  const changeBanner = async (): Promise<void> => {
    closeMenu()
    try {
      await window.api.instances.setBanner(instance.id)
      await refreshInstances()
      toast('success', 'Banner updated')
    } catch (error) {
      if (error instanceof Error && error.message !== 'No image selected') toast('error', error.message)
    }
  }

  /** Keyboard/screen-reader alternative to dropping the card on a group. */
  const moveToGroup = async (group: InstanceGroup | null): Promise<void> => {
    setMoving(true)
    try {
      await window.api.groups.assign([instance.id], group?.id ?? null, true)
      await refreshInstances()
      setGroupOpen(false)
      toast('success', group ? `Moved to ${group.name}` : 'Removed from its group')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not move this instance')
    } finally {
      setMoving(false)
    }
  }

  const duplicate = async (): Promise<void> => {
    closeMenu()
    try {
      const copy = await window.api.instances.duplicate(instance.id)
      await refreshInstances()
      toast('success', 'Instance duplicated')
      navigate({ page: 'instance', instanceId: copy.id })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Duplicate failed')
    }
  }

  const exportPack = async (): Promise<void> => {
    closeMenu()
    setBusy(true)
    try {
      const output = await window.api.instances.exportModpack(instance.id, 'mrpack')
      toast('success', `Exported to ${output}`)
      void window.api.app.showItemInFolder(output)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  const exportLogs = async (): Promise<void> => {
    closeMenu()
    try {
      const output = await window.api.instances.exportLogs(instance.id)
      toast('success', `Logs saved to ${output}`)
      void window.api.app.showItemInFolder(output)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not export logs')
    }
  }

  const overlays = (
    <>
      {menu &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[60]" onMouseDown={closeMenu} onContextMenu={(event) => { event.preventDefault(); closeMenu() }} />
            <div
              className="fixed z-[61] w-[232px] rounded-xl border border-white/10 bg-ink-800 p-1 shadow-2xl animate-slide-up"
              style={{ left: menu.x, top: menu.y }}
              role="menu"
            >
              {running ? (
                <MenuItem icon={<Square size={13} />} label="Stop" onClick={() => { closeMenu(); void window.api.instances.kill(instance.id).then(() => refreshInstances()).catch((error: unknown) => toast('error', error instanceof Error ? error.message : 'Could not stop the game')) }} />
              ) : (
                <MenuItem icon={<Play size={13} />} label="Play" onClick={() => { closeMenu(); void window.api.instances.play(instance.id).then(() => refreshInstances()).catch((error: unknown) => toast('error', error instanceof Error ? error.message : 'Could not launch')) }} />
              )}
              <MenuItem icon={<Plus size={13} />} label="Add Content" onClick={() => { closeMenu(); navigate({ page: 'instance', instanceId: instance.id, action: 'browse' }) }} />
              <div className="my-1 border-t border-white/5" />
              <MenuItem
                icon={<Eraser size={13} />}
                label="Clean mods"
                hint={modToolsDisabled}
                disabled={Boolean(modToolsDisabled)}
                onClick={() => { closeMenu(); setModTools('clean') }}
              />
              <MenuItem
                icon={<PackageOpen size={13} />}
                label="Update modpack"
                hint={modToolsDisabled}
                disabled={Boolean(modToolsDisabled)}
                onClick={() => { closeMenu(); setModTools('update') }}
              />
              <div className="my-1 border-t border-white/5" />
              <MenuItem icon={<Settings2 size={13} />} label="Instance settings" onClick={() => { closeMenu(); navigate({ page: 'instance', instanceId: instance.id, action: 'settings' }) }} />
              <div className="my-1 border-t border-white/5" />
              <MenuItem icon={<FolderOpen size={13} />} label="Open folder" onClick={() => { closeMenu(); void window.api.instances.openFolder(instance.id) }} />
              <MenuItem icon={<ImageIcon size={13} />} label="Change icon" onClick={() => void changeImage()} />
              <MenuItem icon={<ImageIcon size={13} />} label="Change banner" onClick={() => void changeBanner()} />
              <MenuItem icon={<FolderPlus size={13} />} label="Move to group…" onClick={() => { closeMenu(); setGroupOpen(true) }} />
              <div className="my-1 border-t border-white/5" />
              <MenuItem icon={<Copy size={13} />} label="Duplicate" onClick={() => void duplicate()} />
              <MenuItem icon={<Download size={13} />} label="Export modpack" onClick={() => void exportPack()} />
              <MenuItem icon={<FileArchive size={13} />} label="Export logs (.zip)" onClick={() => void exportLogs()} />
              <MenuItem icon={<ArchiveRestore size={13} />} label="Backup now" onClick={() => { closeMenu(); void window.api.instances.backup(instance.id).then(() => toast('success', 'Backup created')).catch((error: unknown) => toast('error', error instanceof Error ? error.message : 'Backup failed')) }} />
              <div className="my-1 border-t border-white/5" />
              <MenuItem icon={<Trash2 size={13} />} label="Delete profile" danger onClick={() => { closeMenu(); setDeleteOpen(true) }} />
            </div>
          </>,
          document.body
        )}

      <Modal
        open={groupOpen}
        onClose={() => setGroupOpen(false)}
        title="Move to group"
        subtitle="Pick a group, or leave the instance ungrouped. Dropping the card works too."
        size="sm"
      >
        <div className="space-y-1.5">
          {groupList.length === 0 && (
            <p className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-neutral-500">
              No groups yet. Create one from the Groups panel on My Instances.
            </p>
          )}
          {groupList.map((group) => {
            const active = Boolean(instance.groupIds?.includes(group.id))
            return (
              <button
                key={group.id}
                onClick={() => void moveToGroup(group)}
                disabled={moving}
                aria-pressed={active}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-[12px] transition-colors disabled:opacity-50',
                  active
                    ? 'border-accent/40 bg-accent/[0.06] text-white'
                    : 'border-white/5 bg-ink-800 text-neutral-300 hover:border-white/15'
                )}
              >
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px]"
                  style={{ background: `${group.color}26`, color: group.color }}
                >
                  {group.icon || <span className="h-2 w-2 rounded-full" style={{ background: group.color }} />}
                </span>
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                {active && <Check size={13} className="text-accent" />}
              </button>
            )
          })}
          <button
            onClick={() => void moveToGroup(null)}
            disabled={moving}
            className="flex w-full items-center gap-2.5 rounded-lg border border-white/5 bg-ink-800 px-2.5 py-2 text-left text-[12px] text-neutral-400 transition-colors hover:border-white/15 disabled:opacity-50"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/5 text-neutral-500">
              <Minus size={12} />
            </span>
            No group
          </button>
        </div>
      </Modal>

      {modTools && (
        <ModToolsDialog
          open
          action={modTools}
          instance={instance}
          onClose={() => setModTools(null)}
        />
      )}

      <DeleteInstanceDialog
        instance={instance}
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => void refreshInstances()}
      />
    </>
  )

  if (view === 'list') {
    return (
      <>
        <button
          {...dragProps}
          onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
          onContextMenu={openMenu}
          className="group flex w-full items-center gap-3.5 rounded-xl border border-white/5 bg-ink-800/70 px-3 py-2.5 text-left transition-colors hover:border-white/10 hover:bg-ink-800"
        >
          <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br', LOADER_COLORS[instance.loader])}>
            {icon ? (
              <AnimatedImage src={icon} className="h-full w-full object-contain p-0.5" />
            ) : (
              <Boxes size={16} className="text-neutral-400" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-[13px] font-semibold text-neutral-100">{instance.name}</p>
              <Badge color="neutral" className="border-white/15 bg-ink-900/80 text-neutral-200">MC {instance.mcVersion}</Badge>
              <LoaderBadge instance={instance} />
              {running && (
                <Badge color="green">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Running
                </Badge>
              )}
              {starting && <Badge color="yellow">Starting…</Badge>}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-neutral-500">{instance.description || 'No description yet'}</p>
          </div>
          <div className="hidden w-24 text-right lg:block">
            <p className="text-[10px] text-neutral-600">Playtime</p>
            <p className="text-[11px] text-neutral-300">{formatPlaytime(instance.playtimeMs)}</p>
          </div>
          <div className="hidden w-28 text-right md:block">
            <p className="text-[10px] text-neutral-600">Last played</p>
            <p className="text-[11px] text-neutral-300">{timeAgo(instance.lastPlayed)}</p>
          </div>
          <span
            onClick={(event) => void (running ? stop(event) : play(event))}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-lg transition-transform',
              running
                ? 'bg-red-500 text-white hover:bg-red-600'
                : starting
                  ? 'bg-ink-700 text-neutral-400'
                  : 'bg-accent text-ink-950 hover:scale-105'
            )}
            title={running ? 'Stop' : starting ? 'Starting...' : 'Play'}
          >
            {running ? (
              <Square size={12} fill="currentColor" />
            ) : starting ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Play size={13} fill="currentColor" />
            )}
          </span>
        </button>
        {overlays}
      </>
    )
  }

  return (
    <>
      <div
        {...dragProps}
        ref={tilt.ref}
        onPointerMove={tilt.onPointerMove}
        onPointerLeave={tilt.onPointerLeave}
        onClick={() => navigate({ page: 'instance', instanceId: instance.id })}
        onContextMenu={openMenu}
        className="card-hover tilt-card group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border border-white/5 bg-ink-800"
      >
        <div className="tilt-glow" aria-hidden />
        <div className={cn('relative h-[104px] overflow-hidden bg-gradient-to-br', LOADER_COLORS[instance.loader])}>
          {banner ? (
            // Banner: centre crop with a bottom gradient, so the chips and the
            // name stay readable over bright artwork.
            <AnimatedImage
              src={banner}
              className="h-full w-full object-cover object-center opacity-90 transition-transform duration-500 group-hover:scale-105"
            />
          ) : icon ? (
            <div className="absolute inset-0 flex items-center justify-center bg-ink-850">
              <AnimatedImage src={icon} className="h-16 w-16 object-contain" />
            </div>
          ) : (
            <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'radial-gradient(circle at 30% 20%, rgba(255,255,255,0.25), transparent 55%)' }} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-ink-800 via-ink-800/20 to-transparent" />
          <div className="absolute left-2.5 top-2.5 flex gap-1">
            <Badge color="neutral" className="border-white/15 bg-ink-950/85 text-neutral-100 backdrop-blur-sm">MC {instance.mcVersion}</Badge>
            <LoaderBadge instance={instance} className="border-white/15 bg-ink-950/85" />
          </div>
          {running && (
            <Badge color="green" className="absolute right-2.5 top-2.5 border-black/20 bg-black/65">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Running
            </Badge>
          )}
          {starting && (
            <Badge color="yellow" className="absolute right-2.5 top-2.5 border-black/20 bg-black/65">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" /> Starting…
            </Badge>
          )}
        </div>
        <div className="flex flex-1 flex-col p-3">
          <div className="flex items-start gap-2.5">
            <div className="-mt-8 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-ink-800 bg-ink-750 p-0.5 shadow-lg">
              {icon ? (
                <AnimatedImage src={icon} className="h-full w-full object-contain" />
              ) : (
                <Boxes size={18} className="text-neutral-500" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-neutral-100">{instance.name}</p>
              <p className="mt-0.5 line-clamp-2 min-h-[28px] text-[10.5px] leading-relaxed text-neutral-500">
                {instance.description || 'A fresh Minecraft instance.'}
              </p>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-white/[0.04] pt-2 text-[9.5px] text-neutral-600">
            <span className="flex items-center gap-1"><Clock size={9} /> {formatPlaytime(instance.playtimeMs)}</span>
            <span className="flex items-center gap-1"><Calendar size={9} /> {timeAgo(instance.lastPlayed)}</span>
            {playControl}
          </div>
        </div>
      </div>
      {overlays}
    </>
  )
}

function MenuItem({
  icon,
  label,
  onClick,
  danger,
  disabled,
  hint
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  danger?: boolean
  disabled?: boolean
  hint?: string
}): React.JSX.Element {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      title={hint}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11.5px] transition-colors',
        disabled
          ? 'cursor-not-allowed text-neutral-600'
          : danger
            ? 'text-red-400 hover:bg-red-500/5'
            : 'text-neutral-300 hover:bg-white/5'
      )}
    >
      {icon} <span className="flex-1 truncate">{label}</span>
      {disabled && hint && <span className="text-[9px] text-neutral-600">{hint}</span>}
    </button>
  )
}
