import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react'
import { useApp } from '../store'
import { AnimatedImage } from './AnimatedImage'
import { Badge, Button, Field, IconButton, Modal, Spinner, TextInput } from './ui'
import { cn, mediaUrl } from '../lib/utils'
import type { Instance, InstanceGroup } from '@shared/types'

const COLORS = ['#4C7DFF', '#7FA2FF', '#3560E0', '#6C7BFF', '#3E8EF7', '#A9C4FF', '#2E4573', '#667496']
const ICONS = ['🎮', '⚔️', '🏗️', '🧪', '🌍', '🚀', '🧱', '🐝', '🛠️', '💎']

/**
 * Full group manager: create, rename, color, emoji, banner, ordering and
 * assigning any number of instances. Deleting a group never deletes instances.
 */
export function GroupsPanel({
  open,
  onClose,
  groups,
  instances,
  onChanged
}: {
  open: boolean
  onClose: () => void
  groups: InstanceGroup[]
  instances: Instance[]
  onChanged: () => Promise<void> | void
}): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [icon, setIcon] = useState('')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [filter, setFilter] = useState('')

  const selected = groups.find((group) => group.id === selectedId) ?? null

  useEffect(() => {
    if (!open) return
    setCreating(false)
    setConfirmDelete(false)
    setQuery('')
    setFilter('')
  }, [open])

  useEffect(() => {
    if (!selected) return
    setName(selected.name)
    setColor(selected.color)
    setIcon(selected.icon ?? '')
  }, [selected?.id, selected?.name, selected?.color, selected?.icon])

  const filteredGroups = useMemo(
    () => groups.filter((group) => group.name.toLowerCase().includes(filter.toLowerCase())),
    [groups, filter]
  )

  const visibleInstances = useMemo(() => {
    const term = query.trim().toLowerCase()
    return instances.filter((instance) =>
      term ? `${instance.name} ${instance.mcVersion} ${instance.description}`.toLowerCase().includes(term) : true
    )
  }, [instances, query])

  const assigned = (instance: Instance): boolean =>
    Boolean(selectedId && instance.groupIds?.includes(selectedId))

  const startCreate = (): void => {
    setCreating(true)
    setSelectedId(null)
    setName('')
    setColor(COLORS[groups.length % COLORS.length])
    setIcon('')
    setConfirmDelete(false)
  }

  const saveGroup = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed) {
      toast('error', 'Give the group a name.')
      return
    }
    setBusy(true)
    try {
      if (selectedId) {
        await window.api.groups.update(selectedId, { name: trimmed, color, icon: icon || null })
        toast('success', 'Group updated')
      } else {
        const created = await window.api.groups.create({ name: trimmed, color, icon: icon || undefined })
        setSelectedId(created.id)
        setCreating(false)
        toast('success', `Group “${created.name}” created`)
      }
      await onChanged()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the group')
    } finally {
      setBusy(false)
    }
  }

  const removeGroup = async (): Promise<void> => {
    if (!selectedId) return
    setBusy(true)
    try {
      await window.api.groups.remove(selectedId)
      setSelectedId(null)
      setCreating(false)
      setConfirmDelete(false)
      toast('success', 'Group deleted. Its instances are still here.')
      await onChanged()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the group')
    } finally {
      setBusy(false)
    }
  }

  const toggleInstance = async (instance: Instance): Promise<void> => {
    if (!selectedId) return
    setBusy(true)
    try {
      await window.api.groups.assign([instance.id], selectedId, !assigned(instance))
      await onChanged()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not update the group')
    } finally {
      setBusy(false)
    }
  }

  const move = async (group: InstanceGroup, direction: -1 | 1): Promise<void> => {
    const index = groups.findIndex((entry) => entry.id === group.id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= groups.length) return
    const ids = groups.map((entry) => entry.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    setBusy(true)
    try {
      await window.api.groups.reorder(ids)
      await onChanged()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not reorder groups')
    } finally {
      setBusy(false)
    }
  }

  const pickBanner = async (): Promise<void> => {
    if (!selectedId) {
      toast('info', 'Save the group first, then add a banner.')
      return
    }
    setBusy(true)
    try {
      await window.api.groups.setBanner(selectedId)
      await onChanged()
      toast('success', 'Group banner updated')
    } catch (error) {
      if (error instanceof Error && error.message !== 'No image selected') {
        toast('error', error.message)
      }
    } finally {
      setBusy(false)
    }
  }

  const removeBanner = async (): Promise<void> => {
    if (!selectedId) return
    setBusy(true)
    try {
      await window.api.groups.update(selectedId, { banner: null })
      await onChanged()
      toast('info', 'Group banner removed')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not remove the banner')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Groups"
      subtitle="Color, icon and banner per group. One instance can live in several groups."
      size="xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="secondary" size="sm" onClick={startCreate}>
            <Plus size={12} /> New group
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-[240px_1fr]">
        <div className="space-y-2">
          <div className="relative">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8B909C]" />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search groups..."
              className="h-8 w-full rounded-lg border border-[#242832] bg-[#12151B] pl-8 pr-2 text-[11.5px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-accent/50"
            />
          </div>
          <div className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
            {filteredGroups.length === 0 && (
              <p className="rounded-lg border border-dashed border-[#242832] px-3 py-6 text-center text-[11px] text-[#8B909C]">
                No groups yet. Create one to start organizing.
              </p>
            )}
            {filteredGroups.map((group) => {
              const count = instances.filter((instance) => instance.groupIds?.includes(group.id)).length
              return (
                <div
                  key={group.id}
                  className={cn(
                    'flex items-center gap-1 rounded-lg border px-1.5 py-1 transition-colors',
                    selectedId === group.id
                      ? 'border-accent/40 bg-accent/[0.06]'
                      : 'border-[#242832] bg-[#12151B] hover:border-[#242832]'
                  )}
                >
                  <button
                    onClick={() => {
                      setCreating(false)
                      setSelectedId(group.id)
                      setConfirmDelete(false)
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px]"
                      style={{ background: `${group.color}26`, color: group.color }}
                    >
                      {group.icon || <Layers size={12} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] text-[#F4F5F7]">{group.name}</span>
                      <span className="block text-[9.5px] text-[#6B707C]">
                        {count} instance{count === 1 ? '' : 's'}
                      </span>
                    </span>
                  </button>
                  <IconButton
                    className="h-6 w-6"
                    onClick={() => void move(group, -1)}
                    title="Move up"
                    aria-label={`Move ${group.name} up`}
                  >
                    <ArrowUp size={11} />
                  </IconButton>
                  <IconButton
                    className="h-6 w-6"
                    onClick={() => void move(group, 1)}
                    title="Move down"
                    aria-label={`Move ${group.name} down`}
                  >
                    <ArrowDown size={11} />
                  </IconButton>
                </div>
              )
            })}
          </div>
        </div>

        <div className="min-w-0">
          {!selected && !creating ? (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-[14px] border border-dashed border-[#242832] px-6 text-center">
              <Layers size={26} className="text-[#6B707C]" />
              <p className="mt-2 text-[12px] font-medium text-[#F4F5F7]">Pick a group to edit</p>
              <p className="mt-1 max-w-xs text-[10.5px] leading-relaxed text-[#8B909C]">
                Or create a new one. Groups are collapsible on My Instances and keep their color and banner there.
              </p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={startCreate}>
                <Plus size={12} /> New group
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-semibold text-[#F4F5F7]">
                  {creating ? 'New group' : `Editing “${selected?.name}”`}
                </p>
                {!creating && selected && (
                  <button
                    onClick={() => {
                      setCreating(false)
                      setSelectedId(null)
                    }}
                    className="flex items-center gap-1 text-[10.5px] text-[#8B909C] hover:text-[#F4F5F7]"
                  >
                    <ChevronLeft size={11} /> All groups
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <Field label="Name">
                  <TextInput value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="PVP" />
                </Field>
                <Field label="Icon" hint="Emoji or 1–2 characters.">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={icon}
                      onChange={(event) => setIcon(event.target.value.slice(0, 4))}
                      className="h-9 w-14 rounded-lg border border-[#242832] bg-[#12151B] text-center text-[15px] text-[#F4F5F7] focus:border-accent/60"
                      aria-label="Group icon"
                    />
                    <div className="flex max-w-[190px] flex-wrap gap-1">
                      {ICONS.slice(0, 10).map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => setIcon(emoji)}
                          className={cn(
                            'h-6 w-6 rounded border text-[12px] leading-none',
                            icon === emoji ? 'border-accent/60 bg-accent/10' : 'border-[#242832] hover:bg-[#1C1F26]'
                          )}
                          aria-label={`Use ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                </Field>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-[#F4F5F7]">Color</p>
                <div className="flex flex-wrap gap-1.5">
                  {COLORS.map((value) => (
                    <button
                      key={value}
                      onClick={() => setColor(value)}
                      className={cn('h-7 w-7 rounded-lg border-2', color === value ? 'border-white' : 'border-transparent')}
                      style={{ background: value }}
                      aria-label={`Color ${value}`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <p className="text-xs font-medium text-[#F4F5F7]">Banner</p>
                  <div className="flex gap-1.5">
                    <Button size="xs" variant="secondary" onClick={() => void pickBanner()} disabled={busy}>
                      <ImagePlus size={10} /> {selected?.banner ? 'Change' : 'Upload'}
                    </Button>
                    {selected?.banner && (
                      <Button size="xs" variant="ghost" onClick={() => void removeBanner()} disabled={busy}>
                        <X size={10} /> Remove
                      </Button>
                    )}
                  </div>
                </div>
                <div className="flex h-[86px] items-center justify-center overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
                  {selected?.banner ? (
                    <AnimatedImage src={mediaUrl(selected.banner)} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <p className="text-[10px] text-[#6B707C]">Optional wide image. GIF and WebP animate.</p>
                  )}
                </div>
              </div>

              {selected && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="text-xs font-medium text-[#F4F5F7]">Instances in this group</p>
                    <Badge>{instances.filter(assigned).length}</Badge>
                  </div>
                  <div className="relative mb-1.5">
                    <Search size={11} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8B909C]" />
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search instances..."
                      className="h-7 w-full rounded-lg border border-[#242832] bg-[#12151B] pl-7 pr-2 text-[11px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-accent/50"
                    />
                  </div>
                  <div className="max-h-52 space-y-0.5 overflow-y-auto rounded-lg border border-[#242832] bg-[#12151B] p-1">
                    {visibleInstances.length === 0 && (
                      <p className="p-2 text-[11px] text-[#6B707C]">No instances match.</p>
                    )}
                    {visibleInstances.map((instance) => (
                      <label
                        key={instance.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[11.5px] text-[#F4F5F7] hover:bg-[#1C1F26]"
                      >
                        <input
                          type="checkbox"
                          checked={assigned(instance)}
                          disabled={busy}
                          onChange={() => void toggleInstance(instance)}
                          className="accent-[rgb(var(--accent))]"
                        />
                        <span className="min-w-0 flex-1 truncate">{instance.name}</span>
                        <span className="text-[10px] text-[#6B707C]">MC {instance.mcVersion}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242832] pt-3">
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" onClick={() => void saveGroup()} disabled={busy || !name.trim()}>
                    {busy ? <Spinner size={12} /> : <Check size={12} />} {creating ? 'Create group' : 'Save changes'}
                  </Button>
                  {!creating && (
                    <Button variant="ghost" size="sm" onClick={startCreate}>
                      <Pencil size={12} /> New
                    </Button>
                  )}
                </div>
                {!creating && selected && (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[10.5px] text-[#8B909C]">Instances stay in your library.</span>
                      <Button variant="danger" size="sm" onClick={() => void removeGroup()} disabled={busy}>
                        <Trash2 size={12} /> Delete group
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button variant="ghost" size="sm" className="text-[#F87171]" onClick={() => setConfirmDelete(true)}>
                      <Trash2 size={12} /> Delete group
                    </Button>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
