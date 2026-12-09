import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  Grid2x2,
  Import,
  Layers,
  LayoutList,
  LayoutGrid,
  Plus,
  Search,
  SlidersHorizontal,
  Boxes,
  Settings2
} from 'lucide-react'
import { useApp } from '../store'
import { InstanceCard } from '../components/InstanceCard'
import { GroupsPanel } from '../components/GroupsPanel'
import { ImportInstanceModal } from '../components/ImportInstanceModal'
import { AnimatedImage } from '../components/AnimatedImage'
import { Button, EmptyState, IconButton, Select, Skeleton } from '../components/ui'
import { cn, mediaUrl, totalPlaytime } from '../lib/utils'
import type { ImportResult, Instance, InstanceGroup, Loader } from '@shared/types'

interface Section {
  key: string
  group: InstanceGroup | null
  items: Instance[]
}

export function InstancesPage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const instances = useApp((state) => state.instances)

  const refreshInstances = useApp((state) => state.refreshInstances)

  const navigate = useApp((state) => state.navigate)

  const toast = useApp((state) => state.toast)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'lastPlayed' | 'name' | 'created' | 'playtime'>('lastPlayed')
  const [loaderFilter, setLoaderFilter] = useState<'all' | Loader>('all')
  const [view, setView] = useState<'grid' | 'list' | 'gallery'>('grid')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [groups, setGroups] = useState<InstanceGroup[]>([])
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [groupFilter, setGroupFilter] = useState<'all' | 'ungrouped' | string>('all')
  const [importOpen, setImportOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  const loadGroups = async (): Promise<void> => {
    const [list] = await Promise.all([window.api.groups.list(), refreshInstances()])
    setGroups(list)
  }

  useEffect(() => {
    // Clear Running badges whose process already exited before this page mounted.
    window.api.instances
      .reconcile()
      .then(() => refreshInstances())
      .catch(() => undefined)
    loadGroups()
      .catch(() => undefined)
      .finally(() => setLoading(false))
  }, [])

  const inGroup = (instance: Instance, group: InstanceGroup): boolean =>
    Boolean(instance.groupIds?.includes(group.id)) ||
    // Groups created before groupIds existed still match by name.
    (!instance.groupIds?.length && instance.group?.toLowerCase() === group.name.toLowerCase())

  const filtered = useMemo(() => {
    let list = instances.filter((instance) => {
      // "Fabric" covers Legacy Fabric, which is implementation detail only.
      if (loaderFilter !== 'all') {
        const matches =
          loaderFilter === 'fabric'
            ? instance.loader === 'fabric' || instance.loader === 'legacyfabric'
            : instance.loader === loaderFilter
        if (!matches) return false
      }
      if (query && !`${instance.name} ${instance.description} ${instance.group ?? ''}`.toLowerCase().includes(query.toLowerCase())) {
        return false
      }
      if (groupFilter === 'ungrouped') return !instance.groupIds?.length && !instance.group
      if (groupFilter !== 'all') {
        const group = groups.find((entry) => entry.id === groupFilter)
        if (!group || !inGroup(instance, group)) return false
      }
      return true
    })
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'created') return b.created - a.created
      if (sort === 'playtime') return b.playtimeMs - a.playtimeMs
      return (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created)
    })
    return list
  }, [instances, loaderFilter, query, sort, groupFilter, groups])

  const sections = useMemo<Section[]>(() => {
    const result: Section[] = groups.map((group) => ({
      key: group.id,
      group,
      items: filtered.filter((instance) => inGroup(instance, group))
    }))
    result.push({
      key: 'ungrouped',
      group: null,
      items: filtered.filter((instance) => !instance.groupIds?.length && !instance.group)
    })
    // Empty groups are hidden (no "Ungrouped 0" block). While a card is being
    // dragged every section stays visible, because each one is a drop target.
    if (groupFilter !== 'all') return result.filter((section) => section.items.length > 0)
    return dragging ? result : result.filter((section) => section.items.length > 0)
  }, [groups, filtered, groupFilter, dragging])

  const toggleGroup = (key: string): void => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const imported = async (result: ImportResult): Promise<void> => {
    setImportOpen(false)
    await loadGroups()
    toast('success', result.message)
    if (result.instances.length) navigate({ page: 'instance', instanceId: result.instances[0].id })
  }

  const openGroupSettings = (group: InstanceGroup): void => {
    setGroupFilter(group.id)
    setGroupsOpen(true)
  }

  /** Drop (or "Move to group") target shared by both assignment gestures. */
  const moveInstance = async (instanceId: string, section: Section): Promise<void> => {
    const instance = instances.find((entry) => entry.id === instanceId)
    if (!instance) return
    if (section.group && inGroup(instance, section.group)) {
      toast('info', `${instance.name} is already in ${section.group.name}`)
      return
    }
    try {
      await window.api.groups.assign([instanceId], section.group?.id ?? null, true)
      await loadGroups()
      toast(
        'success',
        section.group ? `${instance.name} moved to ${section.group.name}` : `${instance.name} is now ungrouped`
      )
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not move the instance')
    }
  }

  const handleDrop = (event: React.DragEvent, section: Section): void => {
    event.preventDefault()
    setDropTarget(null)
    setDragging(null)
    const id = event.dataTransfer.getData('text/unknow-instance')
    if (id) void moveInstance(id, section)
  }

  return (
    <div className="px-6 py-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-white">My Instances</h1>
          <p className="mt-0.5 text-xs text-neutral-500">
            {instances.length} instance{instances.length === 1 ? '' : 's'} · {Math.round(totalPlaytime(instances) / 3_600_000)} hours played
            {groups.length > 0 ? ` · ${groups.length} group${groups.length === 1 ? '' : 's'}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={onCreate}>
            <Plus size={13} /> Create instance
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            <Import size={13} /> Import
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setGroupsOpen(true)}>
            <Layers size={13} /> Groups
          </Button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/5 bg-ink-850 p-2">
        <div className="relative min-w-[190px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search instances..."
            className="h-8 w-full rounded-lg border border-white/5 bg-ink-800 pl-8 pr-3 text-[12px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal size={13} className="text-neutral-600" />
          <Select value={loaderFilter} onChange={(event) => setLoaderFilter(event.target.value as typeof loaderFilter)} className="h-8 w-[128px] text-[11px]">
            <option value="all">All loaders</option>
            <option value="vanilla">Vanilla</option>
            <option value="fabric">Fabric</option>
            <option value="forge">Forge</option>
            <option value="neoforge">NeoForge</option>
            <option value="quilt">Quilt</option>
          </Select>
          <Select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-8 w-[142px] text-[11px]">
            <option value="lastPlayed">Last played</option>
            <option value="name">Name</option>
            <option value="created">Recently created</option>
            <option value="playtime">Most played</option>
          </Select>
        </div>
        <div className="flex items-center rounded-lg border border-white/5 bg-ink-800 p-0.5">
          <IconButton className="h-6 w-7 rounded" onClick={() => setView('grid')} aria-label="Grid view">
            <Grid2x2 size={13} className={view === 'grid' ? 'text-white' : 'text-neutral-600'} />
          </IconButton>
          <IconButton className="h-6 w-7 rounded" onClick={() => setView('list')} aria-label="List view">
            <LayoutList size={13} className={view === 'list' ? 'text-white' : 'text-neutral-600'} />
          </IconButton>
          <IconButton className="h-6 w-7 rounded" onClick={() => setView('gallery')} aria-label="Gallery view">
            <LayoutGrid size={13} className={view === 'gallery' ? 'text-white' : 'text-neutral-600'} />
          </IconButton>
        </div>
      </div>

      {(groups.length > 1 || groupFilter !== 'all') && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setGroupFilter('all')}
            className={cn(
              'rounded-md border px-2 py-1 text-[10.5px] transition-colors',
              groupFilter === 'all'
                ? 'border-accent/30 bg-accent-soft text-accent'
                : 'border-white/5 text-neutral-500 hover:text-neutral-200'
            )}
          >
            All groups
          </button>
          {groups.map((group) => (
            <button
              key={group.id}
              onClick={() => setGroupFilter(group.id)}
              className={cn(
                'flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] transition-colors',
                groupFilter === group.id ? 'border-white/20 bg-white/[0.07] text-white' : 'border-white/5 text-neutral-500 hover:text-neutral-200'
              )}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: group.color }} />
              {group.icon ? `${group.icon} ` : ''}
              {group.name}
            </button>
          ))}
          <button
            onClick={() => setGroupFilter('ungrouped')}
            className={cn(
              'rounded-md border px-2 py-1 text-[10.5px] transition-colors',
              groupFilter === 'ungrouped' ? 'border-white/20 bg-white/[0.07] text-white' : 'border-white/5 text-neutral-500 hover:text-neutral-200'
            )}
          >
            Ungrouped
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-[168px]" />)}
        </div>
      ) : instances.length === 0 ? (
        <EmptyState
          icon={<Boxes size={30} />}
          title="No instances yet"
          description="Create your first instance with any Minecraft version and modloader, or import an existing CurseForge, Modrinth or Prism modpack."
          action={
            <div className="flex gap-2">
              <Button variant="primary" onClick={onCreate}>
                <Plus size={14} /> Create instance
              </Button>
              <Button variant="secondary" onClick={() => setImportOpen(true)}>
                <Import size={14} /> Import modpack
              </Button>
            </div>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon={<Search size={26} />} title="No matching instances" description="Try clearing the search, group or loader filter." />
      ) : (
        <div
          className="space-y-5"
          onDragStart={(event) => {
            const id = (event.target as HTMLElement).closest('[draggable="true"]')
              ? event.dataTransfer.getData('text/unknow-instance')
              : ''
            if (id) setDragging(id)
          }}
          onDragEnd={() => {
            setDragging(null)
            setDropTarget(null)
          }}
        >
          {dragging && (
            <p className="rounded-lg border border-accent/25 bg-accent-soft px-3 py-2 text-[11px] text-accent">
              Drop the instance on a group header to move it, or on Ungrouped to take it out of every group.
            </p>
          )}
          {sections.map((section) => {
            const isCollapsed = collapsed.has(section.key)
            const group = section.group
            const isDropTarget = dropTarget === section.key
            return (
              <section
                key={section.key}
                onDragOver={(event) => {
                  if (!dragging) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  setDropTarget(section.key)
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                  setDropTarget((current) => (current === section.key ? null : current))
                }}
                onDrop={(event) => handleDrop(event, section)}
                className={cn(
                  'rounded-xl border border-transparent transition-colors duration-200',
                  isDropTarget && 'border-accent/40 bg-accent/[0.04]'
                )}
              >
                <div className="relative mb-2.5 flex items-center gap-2 overflow-hidden rounded-lg">
                  {group?.banner && (
                    <AnimatedImage
                      src={mediaUrl(group.banner)}
                      alt=""
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
                    />
                  )}
                  <button onClick={() => toggleGroup(section.key)} className="relative flex min-w-0 flex-1 items-center gap-2 text-left">
                    <ChevronDown size={14} className={cn('text-neutral-500 transition-transform', isCollapsed && '-rotate-90')} />
                    {group ? (
                      <span
                        className="flex h-5 w-5 items-center justify-center rounded text-[10px]"
                        style={{ background: `${group.color}26`, color: group.color }}
                      >
                        {group.icon || <span className="h-2 w-2 rounded-full" style={{ background: group.color }} />}
                      </span>
                    ) : (
                      <Layers size={13} className="text-neutral-600" />
                    )}
                    <h2 className="truncate text-[13px] font-semibold text-neutral-200" style={group ? { color: group.color } : undefined}>
                      {group?.name ?? 'Ungrouped'}
                    </h2>
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-neutral-500">{section.items.length}</span>
                    <span className="flex-1 border-t border-white/[0.04]" />
                  </button>
                  {group && (
                    <IconButton
                      className="relative h-6 w-6"
                      onClick={() => openGroupSettings(group)}
                      title={`Edit ${group.name}`}
                      aria-label={`Edit group ${group.name}`}
                    >
                      <Settings2 size={12} />
                    </IconButton>
                  )}
                </div>
                {!isCollapsed &&
                  (view === 'grid' ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                      {section.items.map((instance) => (
                        <InstanceCard key={instance.id} instance={instance} view="grid" />
                      ))}
                    </div>
                  ) : view === 'gallery' ? (
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                      {section.items.map((instance) => (
                        <InstanceCard key={instance.id} instance={instance} view="grid" />
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {section.items.map((instance) => (
                        <InstanceCard key={instance.id} instance={instance} view="list" />
                      ))}
                    </div>
                  ))}
                {!isCollapsed && dragging && section.items.length === 0 && (
                  <p className="rounded-lg border border-dashed border-accent/30 bg-accent/[0.03] px-3 py-4 text-center text-[10.5px] text-accent">
                    Drop here to move it {group ? `to ${group.name}` : 'out of every group'}.
                  </p>
                )}
              </section>
            )
          })}
        </div>
      )}

      <ImportInstanceModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(result) => void imported(result)}
      />

      <GroupsPanel
        open={groupsOpen}
        onClose={() => setGroupsOpen(false)}
        groups={groups}
        instances={instances}
        onChanged={loadGroups}
      />
    </div>
  )
}
