import type { ExportPlan, ExportPlanItem, ExportPlanSection, ExportSelection } from './types'

export type ExportFormat = 'code' | 'zip' | 'mrpack'
export type ExportPart = ExportPlanSection['part']
export type ExportPreset = 'everything' | 'mods' | 'mods-configs' | 'custom'

/** Everything the picker keeps; the dialog turns it into the IPC payload. */
export interface ExportContentState {
  keys: Record<ExportPart, string[]>
  configs: boolean
  options: boolean
  /** Confirmed the licence warning for local jars. */
  localMods: boolean
  name: string
  version: string
  ram: boolean
}

export const EXPORT_PARTS: ExportPart[] = [
  'mods',
  'resourcepacks',
  'shaders',
  'datapacks',
  'worlds'
]

export function emptyKeys(): Record<ExportPart, string[]> {
  return { mods: [], resourcepacks: [], shaders: [], datapacks: [], worlds: [] }
}

export function sectionOf(plan: ExportPlan, part: ExportPart): ExportPlanSection | undefined {
  return plan.sections.find((section) => section.part === part)
}

/** A code and a .mrpack describe what to install, not a save. */
export function partsFor(format: ExportFormat): ExportPart[] {
  const parts: ExportPart[] = ['mods', 'resourcepacks', 'shaders', 'datapacks']
  if (format !== 'code') parts.push('worlds')
  return parts
}

/** A local jar needs the explicit tick in a .mrpack; a .zip already copies it. */
export function canTake(
  item: ExportPlanItem,
  format: ExportFormat,
  allowLocal = false
): boolean {
  return format === 'zip' || item.shareable || (format === 'mrpack' && allowLocal)
}

export function allKeys(
  plan: ExportPlan,
  format: ExportFormat
): Record<ExportPart, string[]> {
  const keys = emptyKeys()
  for (const section of plan.sections) {
    if (!partsFor(format).includes(section.part)) continue
    keys[section.part] = section.items
      .filter((item) => format === 'zip' || item.shareable)
      .map((item) => item.key)
  }
  return keys
}

export function defaultContent(plan: ExportPlan, format: ExportFormat): ExportContentState {
  return {
    keys: allKeys(plan, format),
    configs: true,
    options: plan.options,
    localMods: false,
    name: plan.name,
    version: plan.packVersion,
    ram: format !== 'zip'
  }
}

export function exportSelectionOf(state: ExportContentState): ExportSelection {
  return {
    mods: state.keys.mods,
    resourcepacks: state.keys.resourcepacks,
    shaders: state.keys.shaders,
    datapacks: state.keys.datapacks,
    worlds: state.keys.worlds,
    configs: state.configs,
    options: state.options
  }
}

export function presetOf(
  plan: ExportPlan,
  format: ExportFormat,
  state: ExportContentState
): ExportPreset {
  const everything = allKeys(plan, format)
  const parts = partsFor(format)
  const same = (part: ExportPart): boolean => {
    const a = [...state.keys[part]].sort().join('|')
    const b = [...everything[part]].sort().join('|')
    return a === b
  }
  const empty = (part: ExportPart): boolean => state.keys[part].length === 0
  // Nothing selected is not a preset; it used to read "Mods only" and picking it
  // again re-added every mod the user had just cleared.
  if (parts.every(empty) && !state.configs && !state.options) return 'custom'
  const onlyMods = same('mods') && parts.filter((part) => part !== 'mods').every(empty)
  if (onlyMods) {
    if (!state.configs && !state.options) return 'mods'
    if (state.configs && !state.options) return 'mods-configs'
    // Everything available was taken; the other sections are simply empty.
  }
  if (state.configs && state.options && parts.every(same)) return 'everything'
  return 'custom'
}

/** Live estimate: item sizes on disk plus the small text files in a code. */
export function sizeOf(plan: ExportPlan, state: ExportContentState): number {
  let bytes = 0
  for (const section of plan.sections) {
    const selected = new Set(state.keys[section.part])
    for (const item of section.items) {
      if (selected.has(item.key)) bytes += item.sizeBytes ?? 0
    }
  }
  return bytes
}

export function countOf(state: ExportContentState, format: ExportFormat): number {
  let count = partsFor(format).reduce((total, part) => total + state.keys[part].length, 0)
  if (state.configs) count += 1
  if (state.options) count += 1
  return count
}

export function matchesSearch(item: ExportPlanItem, search: string): boolean {
  const needle = search.trim().toLowerCase()
  if (!needle) return true
  return (
    item.name.toLowerCase().includes(needle) ||
    (item.version ?? '').toLowerCase().includes(needle)
  )
}

export function applyPreset(
  plan: ExportPlan,
  format: ExportFormat,
  state: ExportContentState,
  preset: ExportPreset
): ExportContentState {
  if (preset === 'custom') return state
  if (preset === 'everything') {
    return { ...state, keys: allKeys(plan, format), configs: true, options: plan.options }
  }
  return {
    ...state,
    keys: { ...emptyKeys(), mods: allKeys(plan, format).mods },
    configs: preset === 'mods-configs',
    options: false
  }
}

/** Every row a search can touch, so "Select all" never ignores the filter. */
export function visibleItems(
  section: ExportPlanSection,
  format: ExportFormat,
  allowLocal: boolean,
  search: string
): ExportPlanItem[] {
  return section.items.filter(
    (item) => canTake(item, format, allowLocal) && matchesSearch(item, search)
  )
}

export function selectEvery(
  plan: ExportPlan,
  format: ExportFormat,
  state: ExportContentState,
  search: string
): ExportContentState {
  const keys = { ...state.keys }
  for (const section of plan.sections) {
    if (!partsFor(format).includes(section.part)) continue
    const chosen = new Set(keys[section.part])
    for (const item of visibleItems(section, format, state.localMods, search)) {
      chosen.add(item.key)
    }
    keys[section.part] = [...chosen]
  }
  return { ...state, keys, configs: true, options: state.options || plan.options }
}

export function selectNone(state: ExportContentState): ExportContentState {
  return { ...state, keys: emptyKeys(), configs: false, options: false }
}

export function toggleKeys(
  keys: Record<ExportPart, string[]>,
  part: ExportPart,
  partKeys: string[],
  select: boolean
): Record<ExportPart, string[]> {
  const next = new Set(keys[part])
  for (const key of partKeys) {
    if (select) next.add(key)
    else next.delete(key)
  }
  return { ...keys, [part]: [...next] }
}

export function localModKeys(plan: ExportPlan): string[] {
  return plan.sections
    .filter((section) => section.part === 'mods')
    .flatMap((section) => section.items)
    .filter((item) => !item.shareable)
    .map((item) => item.key)
}

/** Ticking the licence box takes the local jars, clearing it drops them again. */
export function withLocalMods(
  plan: ExportPlan,
  format: ExportFormat,
  state: ExportContentState,
  include: boolean
): ExportContentState {
  if (format !== 'mrpack') return { ...state, localMods: include }
  return {
    ...state,
    localMods: include,
    keys: { ...state.keys, mods: toggleKeys(state.keys, 'mods', localModKeys(plan), include).mods }
  }
}

/** Shift+click range inside one section; a missing anchor falls back to one row. */
export function rangeKeys(visible: string[], anchor: string | null, target: string): string[] {
  if (!anchor) return [target]
  const from = visible.indexOf(anchor)
  const to = visible.indexOf(target)
  if (from < 0 || to < 0) return [target]
  const start = Math.min(from, to)
  const end = Math.max(from, to)
  return visible.slice(start, end + 1)
}
