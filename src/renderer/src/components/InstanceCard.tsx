import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArchiveRestore,
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  Eraser,
  FileArchive,
  FolderOpen,
  FolderPlus,
  Loader2,
  Minus,
  PackageOpen,
  Pencil,
  Play,
  Plus,
  Settings2,
  Square,
  Trash2
} from 'lucide-react'
import { useApp } from '../store'
import { AnimatedImage } from './AnimatedImage'
import { DeleteInstanceDialog } from './DeleteInstanceDialog'
import { ExportInstanceModal } from './ExportInstanceModal'
import { InstanceLogo } from './InstanceLogo'
import { Badge, Button, Modal } from './ui'
import { useTilt } from '../lib/useTilt'
import { cn, formatPlaytime, loaderLabel, mediaUrl, timeAgo } from '../lib/utils'
import type { Instance, InstanceGroup } from '@shared/types'

const LOADER_COLORS: Record<string, string> = {
  vanilla: 'bg-[#1C1F26]',
  fabric: 'bg-accent/10',
  // Legacy Fabric is an implementation detail: same branding as Fabric.
  legacyfabric: 'bg-accent/10',
  forge: 'bg-[#F87171]/10',
  neoforge: 'bg-accent/10',
  quilt: 'bg-[#A7ACB8]/10'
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
  const navigate = useApp((state) => state.navigate)

  const toast = useApp((state) => state.toast)

  const refreshInstances = useApp((state) => state.refreshInstances)
  const tilt = useTilt(7)
  const banner = mediaUrl(instance.banner)
  const running = instance.status === 'running'
  const starting = ['preparing', 'launching', 'downloading'].includes(instance.status)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [groupOpen, setGroupOpen] = useState(false)
  const [groupList, setGroupList] = useState<InstanceGroup[]>([])
  const [moving, setMoving] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [busy, setBusy] = useState(false)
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
        'flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-[12px] px-3 text-[13px] font-medium transition-colors',
        running
          ? 'bg-[#F87171] text-[#F4F5F7] hover:bg-[#E45F5F]'
          : starting
            ? 'cursor-not-allowed bg-[#1C1F26] text-[#A7ACB8]'
            : 'bg-[#F4F5F7] text-[#0D0F13] hover:bg-white'
      )}
    >
      {running ? (
        <Square size={12} fill="currentColor" />
      ) : starting ? (
        <Loader2 size={13} className="animate-spin" />
      ) : (
        <Play size={12} fill="currentColor" />
      )}
      <span className="hidden sm:inline">{running ? 'Stop' : starting ? 'Starting' : 'Play'}</span>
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
              className="fixed z-[61] w-[232px] rounded-[14px] border border-[#242832] bg-[#12151B] p-1 animate-slide-up"
              style={{ left: menu.x, top: menu.y }}
              role="menu"
            >
              {running ? (
                <MenuItem icon={<Square size={13} />} label="Stop" onClick={() => { closeMenu(); void window.api.instances.kill(instance.id).then(() => refreshInstances()).catch((error: unknown) => toast('error', error instanceof Error ? error.message : 'Could not stop the game')) }} />
              ) : (
                <MenuItem icon={<Play size={13} />} label="Play" onClick={() => { closeMenu(); void window.api.instances.play(instance.id).then(() => refreshInstances()).catch((error: unknown) => toast('error', error instanceof Error ? error.message : 'Could not launch')) }} />
              )}
              <MenuItem icon={<Plus size={13} />} label="Add Content" onClick={() => { closeMenu(); navigate({ page: 'instance', instanceId: instance.id, action: 'browse' }) }} />
              <div className="my-1 border-t border-[#242832]" />
              <MenuItem icon={<Pencil size={13} />} label="Edit" onClick={() => { closeMenu(); navigate({ page: 'instance', instanceId: instance.id, action: 'settings' }) }} />
              <MenuItem icon={<Download size={13} />} label="Export…" onClick={() => { closeMenu(); setExportOpen(true) }} />
              <div className="my-1 border-t border-[#242832]" />
              <MenuItem icon={<FolderOpen size={13} />} label="Open folder" onClick={() => { closeMenu(); void window.api.instances.openFolder(instance.id) }} />
              <MenuItem icon={<FolderPlus size={13} />} label="Move to group…" onClick={() => { closeMenu(); setGroupOpen(true) }} />
              <div className="my-1 border-t border-[#242832]" />
              <MenuItem icon={<Copy size={13} />} label="Duplicate" onClick={() => void duplicate()} />
              <MenuItem icon={<FileArchive size={13} />} label="Export logs (.zip)" onClick={() => void exportLogs()} />
              <MenuItem icon={<ArchiveRestore size={13} />} label="Backup now" onClick={() => { closeMenu(); void window.api.instances.backup(instance.id).then(() => toast('success', 'Backup created')).catch((error: unknown) => toast('error', error instanceof Error ? error.message : 'Backup failed')) }} />
              <div className="my-1 border-t border-[#242832]" />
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
            <p className="rounded-lg border border-dashed border-[#242832] px-3 py-4 text-center text-[11px] text-[#8B909C]">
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
                    ? 'border-accent/40 bg-accent/[0.06] text-[#F4F5F7]'
                    : 'border-[#242832] bg-[#12151B] text-[#A7ACB8] hover:border-[#323845]'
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
            className="flex w-full items-center gap-2.5 rounded-lg border border-[#242832] bg-[#12151B] px-2.5 py-2 text-left text-[12px] text-[#A7ACB8] transition-colors hover:border-[#323845] disabled:opacity-50"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#1C1F26] text-[#8B909C]">
              <Minus size={12} />
            </span>
            No group
          </button>
        </div>
      </Modal>

      <ExportInstanceModal
        open={exportOpen}
        instance={instance}
        onClose={() => setExportOpen(false)}
      />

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
          className="group flex w-full items-center gap-3.5 rounded-[14px] border border-[#242832] bg-[#12151B] px-3 py-2.5 text-left transition-colors hover:border-[#323845] hover:bg-[#1C1F26]"
        >
          <InstanceLogo
            instance={instance}
            size="sm"
            className={cn(
              'rounded-lg border border-[#242832]',
              LOADER_COLORS[instance.loader]
            )}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-[13px] font-semibold text-[#F4F5F7]">{instance.name}</p>
              <Badge color="neutral" className="border-[#323845] bg-[#0D0F13]/80 text-[#F4F5F7]">MC {instance.mcVersion}</Badge>
              <LoaderBadge instance={instance} />
              {running && (
                <Badge color="green">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4ADE80]" /> Running
                </Badge>
              )}
              {starting && <Badge color="yellow">Starting…</Badge>}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[#8B909C]">{instance.description || 'No description yet'}</p>
          </div>
          <div className="hidden w-24 text-right lg:block">
            <p className="text-[10px] text-[#6B707C]">Playtime</p>
            <p className="text-[11px] text-[#A7ACB8]">{formatPlaytime(instance.playtimeMs)}</p>
          </div>
          <div className="hidden w-28 text-right md:block">
            <p className="text-[10px] text-[#6B707C]">Last played</p>
            <p className="text-[11px] text-[#A7ACB8]">{timeAgo(instance.lastPlayed)}</p>
          </div>
          <span
            onClick={(event) => void (running ? stop(event) : play(event))}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-lg ',
              running
                ? 'bg-[#F87171] text-[#F4F5F7] hover:bg-[#E45F5F]'
                : starting
                  ? 'bg-[#1C1F26] text-[#A7ACB8]'
                  : 'bg-accent text-[#0D0F13] '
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
        className="card-hover tilt-card content-card group relative flex cursor-pointer flex-col rounded-[14px] border border-[#242832] bg-[#12151B]"
      >
        <span className="tilt-shine" aria-hidden="true" />
        <div className={cn('relative h-[104px] overflow-hidden rounded-t-[14px] ', LOADER_COLORS[instance.loader])}>
          {banner ? (
            // Banner: centre crop with a bottom gradient, so the chips and the
            // name stay readable over bright artwork.
            <AnimatedImage
              src={banner}
              className="h-full w-full object-cover object-center opacity-90"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-[#12151B]">
              <InstanceLogo instance={instance} size="md" className="rounded-[14px]" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-[#0D0F13]/45" />
          <div className="absolute left-2.5 top-2.5 flex gap-1">
            <Badge color="neutral" className="border-[#323845] bg-[#0D0F13]/95 text-[#F4F5F7]">MC {instance.mcVersion}</Badge>
            <LoaderBadge instance={instance} className="border-[#323845] bg-[#0D0F13]/85" />
          </div>
          {running && (
            <Badge color="green" className="absolute right-2.5 top-2.5 border-[#242832] bg-[#0D0F13]/85">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4ADE80]" /> Running
            </Badge>
          )}
          {starting && (
            <Badge color="yellow" className="absolute right-2.5 top-2.5 border-[#242832] bg-[#0D0F13]/85">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" /> Starting…
            </Badge>
          )}
        </div>
        <div className="flex flex-1 flex-col p-3">
          <div className="flex items-start gap-3">
            <InstanceLogo
              instance={instance}
              size="md"
              className="tilt-icon -mt-12 rounded-[14px] border-2 border-[#12151B] bg-[#1C1F26] "
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[#F4F5F7]">{instance.name}</p>
              <p className="mt-0.5 line-clamp-2 min-h-[28px] text-[10.5px] leading-relaxed text-[#8B909C]">
                {instance.description || 'A fresh Minecraft instance.'}
              </p>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-[#1C1F26] pt-2 text-[9.5px] text-[#6B707C]">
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
          ? 'cursor-not-allowed text-[#6B707C]'
          : danger
            ? 'text-[#F87171] hover:bg-[#F87171]/5'
            : 'text-[#A7ACB8] hover:bg-[#1C1F26]'
      )}
    >
      {icon} <span className="flex-1 truncate">{label}</span>
      {disabled && hint && <span className="text-[9px] text-[#6B707C]">{hint}</span>}
    </button>
  )
}
