import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, ensureDir } from './paths'
import { groupsStore, instancesStore } from './store'
import { importImage, removeImages } from './images'
import { mainLog } from './logger'
import { modernGroupColor } from '../shared/legacyColors'
import type { Instance, InstanceGroup } from '../shared/types'

const GROUPS_DIR = path.join(DATA_DIR, 'groups')

/** Colors offered in the Groups panel; also used for legacy group names. */
export const GROUP_COLORS = [
  '#4C7DFF',
  '#ef4444',
  '#7FA2FF',
  '#22c55e',
  '#0ea5e9',
  '#6C7BFF',
  '#A9C4FF',
  '#64748b'
]

function sanitizeName(name: string): string {
  const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, 40)
  if (!cleaned) throw new Error('Give the group a name.')
  return cleaned
}

function colorForName(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return GROUP_COLORS[hash % GROUP_COLORS.length]
}

function saveGroups(groups: InstanceGroup[]): InstanceGroup[] {
  const sorted = [...groups].sort((a, b) => a.order - b.order)
  groupsStore.set(sorted)
  return sorted
}

/**
 * Groups created by older builds were only a name on the instance. Turn every
 * such name into a real group once, so colors, icons and ordering apply.
 */
export function migrateGroups(): void {
  const groups = [...groupsStore.get()]
  const byName = new Map(groups.map((group) => [group.name.toLowerCase(), group]))
  let groupsChanged = false
  let instancesChanged = false
  const instances = instancesStore.get().map((instance) => {
    const name = instance.group?.trim()
    if (!name || instance.groupIds?.length) return instance
    let group = byName.get(name.toLowerCase())
    if (!group) {
      group = {
        id: crypto.randomUUID(),
        name,
        color: colorForName(name),
        order: groups.length,
        createdAt: Date.now()
      }
      groups.push(group)
      byName.set(name.toLowerCase(), group)
      groupsChanged = true
    }
    instancesChanged = true
    return { ...instance, groupIds: [group.id] }
  })
  if (groupsChanged) saveGroups(groups)
  if (instancesChanged) instancesStore.set(instances)
  syncInstanceGroups(groups)
}

/** Keeps the legacy `group` name in step with `groupIds` for search and badges. */
function syncInstanceGroups(groups = groupsStore.get()): void {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const instances = instancesStore.get()
  let changed = false
  const next = instances.map((instance) => {
    if (!instance.groupIds?.length) {
      // Deleted or removed groups must not leave a stale name behind.
      if (instance.group === undefined) return instance
      changed = true
      return { ...instance, group: undefined }
    }
    const first = instance.groupIds.map((id) => byId.get(id)).find(Boolean)
    const name = first?.name
    if (instance.group === name) return instance
    changed = true
    return { ...instance, group: name }
  })
  if (changed) instancesStore.set(next)
}

export function listGroups(): InstanceGroup[] {
  return [...groupsStore.get()]
    .sort((a, b) => a.order - b.order)
    .map((group) => ({ ...group, color: modernGroupColor(group.color, GROUP_COLORS[0]) }))
}

export function createGroup(input: { name: string; color?: string; icon?: string; banner?: string }): InstanceGroup {
  const name = sanitizeName(input.name)
  const groups = listGroups()
  if (groups.some((group) => group.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`A group named “${name}” already exists.`)
  }
  const group: InstanceGroup = {
    id: crypto.randomUUID(),
    name,
    color: input.color || GROUP_COLORS[groups.length % GROUP_COLORS.length],
    icon: input.icon?.trim().slice(0, 4) || undefined,
    banner: input.banner,
    order: groups.length,
    createdAt: Date.now()
  }
  saveGroups([...groups, group])
  mainLog.info(`Created group ${group.name}`)
  return group
}

export function updateGroup(
  id: string,
  patch: { name?: string; color?: string; icon?: string | null; banner?: string | null }
): InstanceGroup {
  const groups = listGroups()
  const group = groups.find((entry) => entry.id === id)
  if (!group) throw new Error('Group not found')
  const name = patch.name !== undefined ? sanitizeName(patch.name) : group.name
  if (groups.some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`A group named “${name}” already exists.`)
  }
  const updated: InstanceGroup = {
    ...group,
    name,
    color: patch.color ?? group.color,
    icon: patch.icon === null ? undefined : (patch.icon?.trim().slice(0, 4) || group.icon),
    banner: patch.banner === null ? undefined : (patch.banner ?? group.banner)
  }
  if (patch.banner === null && group.banner) removeImages(path.join(GROUPS_DIR, id))
  saveGroups(groups.map((entry) => (entry.id === id ? updated : entry)))
  syncInstanceGroups(groupsStore.get())
  return updated
}

/** Deleting a group never touches its instances; they become ungrouped. */
export function deleteGroup(id: string): InstanceGroup[] {
  const groups = listGroups().filter((group) => group.id !== id)
  const instances = instancesStore.get().map((instance) => {
    if (!instance.groupIds?.includes(id)) return instance
    const groupIds = instance.groupIds.filter((entry) => entry !== id)
    return { ...instance, groupIds } as Instance
  })
  instancesStore.set(instances)
  removeImages(path.join(GROUPS_DIR, id))
  const saved = saveGroups(groups)
  syncInstanceGroups(saved)
  return saved
}

export function assignInstances(instanceIds: string[], groupId: string | null, assign = true): Instance[] {
  const groups = groupsStore.get()
  if (groupId && !groups.some((group) => group.id === groupId)) throw new Error('Group not found')
  const wanted = new Set(instanceIds)
  const instances = instancesStore.get().map((instance) => {
    if (!wanted.has(instance.id)) return instance
    const current = instance.groupIds ?? []
    if (groupId === null) return { ...instance, groupIds: [] }
    if (assign) {
      return { ...instance, groupIds: current.includes(groupId) ? current : [...current, groupId] }
    }
    return { ...instance, groupIds: current.filter((entry) => entry !== groupId) }
  })
  instancesStore.set(instances)
  syncInstanceGroups(groups)
  return instancesStore.get()
}

/** Persists a new order; ids missing from the list keep their relative order. */
export function reorderGroups(orderedIds: string[]): InstanceGroup[] {
  const groups = listGroups()
  const byId = new Map(groups.map((group) => [group.id, group]))
  const next: InstanceGroup[] = []
  for (const id of orderedIds) {
    const group = byId.get(id)
    if (group) {
      next.push({ ...group, order: next.length })
      byId.delete(id)
    }
  }
  for (const group of byId.values()) next.push({ ...group, order: next.length })
  return saveGroups(next)
}

export function saveGroupBanner(id: string, sourcePath: string): InstanceGroup {
  const group = groupsStore.get().find((entry) => entry.id === id)
  if (!group) throw new Error('Group not found')
  const base = path.join(ensureDir(GROUPS_DIR), id)
  const banner = importImage(sourcePath, base)
  return updateGroup(id, { banner })
}

export function clearGroupBanner(id: string): InstanceGroup {
  return updateGroup(id, { banner: null })
}

export function groupBannerUrl(id: string): string | undefined {
  const group = groupsStore.get().find((entry) => entry.id === id)
  if (!group?.banner) return undefined
  return fs.existsSync(group.banner) ? `/media/${encodeURIComponent(path.resolve(group.banner))}` : undefined
}
