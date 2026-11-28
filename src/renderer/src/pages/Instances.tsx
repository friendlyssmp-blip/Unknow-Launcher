import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  FolderPlus,
  Grid2x2,
  Import,
  LayoutList,
  Plus,
  Search,
  SlidersHorizontal,
  Boxes
} from 'lucide-react'
import { useApp } from '../store'
import { InstanceCard } from '../components/InstanceCard'
import { Button, EmptyState, Field, IconButton, Modal, Select, Skeleton, TextInput } from '../components/ui'
import { cn, groupInstances, totalPlaytime } from '../lib/utils'
import type { Instance, Loader } from '@shared/types'

export function InstancesPage({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const { instances, refreshInstances, navigate, toast } = useApp()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'lastPlayed' | 'name' | 'created' | 'playtime'>('lastPlayed')
  const [loaderFilter, setLoaderFilter] = useState<'all' | Loader>('all')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [groupOpen, setGroupOpen] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupSelection, setGroupSelection] = useState<Set<string>>(new Set())
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    // Clear Running badges whose process already exited before this page mounted.
    window.api.instances
      .reconcile()
      .then(() => refreshInstances())
      .catch(() => undefined)
  }, [])

  const filtered = useMemo(() => {
    let list = instances.filter((instance) => {
      if (loaderFilter !== 'all' && instance.loader !== loaderFilter) return false
      if (query && !`${instance.name} ${instance.description} ${instance.group ?? ''}`.toLowerCase().includes(query.toLowerCase())) return false
      return true
    })
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'created') return b.created - a.created
      if (sort === 'playtime') return b.playtimeMs - a.playtimeMs
      return (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created)
    })
    return list
  }, [instances, loaderFilter, query, sort])

  const groups = useMemo(() => groupInstances(filtered), [filtered])

  const toggleGroup = (name: string): void => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const importInstance = async (): Promise<void> => {
    setImporting(true)
    try {
      const result = await window.api.instances.importFromFile()
      if (result.instances.length) {
        await refreshInstances()
        toast('success', result.message)
        navigate({ page: 'instance', instanceId: result.instances[0].id })
      }
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  const createGroup = async (): Promise<void> => {
    if (!groupName.trim()) {
      toast('error', 'Enter a group name')
      return
    }
    try {
      for (const id of groupSelection) await window.api.instances.setGroup(id, groupName.trim())
      await refreshInstances()
      setGroupOpen(false)
      setGroupName('')
      setGroupSelection(new Set())
      toast('success', `Group "${groupName.trim()}" saved`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create group')
    }
  }

  return (
    <div className="px-6 py-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">My Instances</h1>
          <p className="mt-0.5 text-xs text-neutral-500">
            {instances.length} instance{instances.length === 1 ? '' : 's'} · {Math.round(totalPlaytime(instances) / 3_600_000)} hours played
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={onCreate}>
            <Plus size={13} /> Create instance
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void importInstance()} disabled={importing}>
            <Import size={13} /> Import
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setGroupOpen(true)}>
            <FolderPlus size={13} /> Create group
          </Button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/5 bg-ink-850 p-2">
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
            <option value="legacyfabric">Legacy Fabric</option>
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
        </div>
      </div>

      {instances.length === 0 ? (
        <EmptyState
          icon={<Boxes size={30} />}
          title="No instances yet"
          description="Create your first instance with any Minecraft version and modloader, or import an existing CurseForge, Modrinth or Prism modpack."
          action={
            <div className="flex gap-2">
              <Button variant="primary" onClick={onCreate}>
                <Plus size={14} /> Create instance
              </Button>
              <Button variant="secondary" onClick={() => void importInstance()}>
                <Import size={14} /> Import modpack
              </Button>
            </div>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search size={26} />}
          title="No matching instances"
          description="Try clearing the search or loader filter."
        />
      ) : (
        <div className="space-y-5">
          {groups.map((group) => {
            const isCollapsed = collapsed.has(group.name)
            return (
              <section key={group.name}>
                <button
                  onClick={() => toggleGroup(group.name)}
                  className="mb-2.5 flex w-full items-center gap-2 text-left"
                >
                  <ChevronDown size={14} className={cn('text-neutral-500 transition-transform', isCollapsed && '-rotate-90')} />
                  <h2 className="text-[13px] font-semibold text-neutral-200">{group.name}</h2>
                  <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-neutral-500">{group.items.length}</span>
                  <span className="flex-1 border-t border-white/[0.04]" />
                </button>
                {!isCollapsed &&
                  (view === 'grid' ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                      {group.items.map((instance) => (
                        <InstanceCard key={instance.id} instance={instance} view="grid" />
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {group.items.map((instance) => (
                        <InstanceCard key={instance.id} instance={instance} view="list" />
                      ))}
                    </div>
                  ))}
              </section>
            )
          })}
        </div>
      )}

      <Modal open={groupOpen} onClose={() => setGroupOpen(false)} title="Create group" subtitle="Organize instances into collapsible groups." size="sm">
        <div className="space-y-4">
          <Field label="Group name">
            <TextInput value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="PVP" autoFocus />
          </Field>
          <div>
            <p className="mb-1.5 text-xs font-medium text-neutral-300">Add instances (optional)</p>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-white/5 bg-ink-800 p-1.5">
              {instances.length === 0 && <p className="p-2 text-[11px] text-neutral-600">No instances yet</p>}
              {instances.map((instance: Instance) => (
                <label key={instance.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[12px] text-neutral-300 hover:bg-white/5">
                  <input
                    type="checkbox"
                    checked={groupSelection.has(instance.id)}
                    onChange={(event) => {
                      setGroupSelection((current) => {
                        const next = new Set(current)
                        if (event.target.checked) next.add(instance.id)
                        else next.delete(instance.id)
                        return next
                      })
                    }}
                    className="accent-[rgb(var(--accent))]"
                  />
                  <span className="flex-1 truncate">{instance.name}</span>
                  <span className="text-[10px] text-neutral-600">MC {instance.mcVersion}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setGroupOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void createGroup()}>Create group</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
