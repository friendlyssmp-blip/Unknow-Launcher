import { useMemo, useState } from 'react'
import {
  ChevronDown,
  Database,
  Globe,
  Image,
  Package,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react'
import { Button, TextInput, Toggle } from './ui'
import { RemoteImage } from './RemoteImage'
import { cn, formatBytes } from '../lib/utils'
import type { ExportPlan, ExportPlanItem, ExportPlanSection, ExportSelection } from '@shared/types'

export type ExportFormat = 'code' | 'zip' | 'mrpack'

type SectionPart = ExportPlanSection['part']

/** Everything the picker keeps; the modal turns it into the IPC payload. */
export interface ExportContentState {
  keys: Record<SectionPart, string[]>
  configs: boolean
  options: boolean
  /** Confirmed the licence warning for local jars. */
  localMods: boolean
  name: string
  version: string
  ram: boolean
}

type Preset = 'everything' | 'mods' | 'mods-configs' | 'custom'

const SECTION_ICONS: Record<SectionPart, React.ReactNode> = {
  mods: <Package size={13} />,
  resourcepacks: <Image size={13} />,
  shaders: <Sparkles size={13} />,
  datapacks: <Database size={13} />,
  worlds: <Globe size={13} />
}

const SECTION_HINTS: Record<SectionPart, string> = {
  mods: 'Every mod the game loads.',
  resourcepacks: 'Textures and models.',
  shaders: 'Iris and OptiFine packs.',
  datapacks: 'Recipes, loot tables and functions.',
  worlds: 'Saves with their size. Never part of a code.'
}

function partsFor(format: ExportFormat): SectionPart[] {
  const parts: SectionPart[] = ['mods', 'resourcepacks', 'shaders', 'datapacks']
  // A code and a .mrpack describe what to install, not a save.
  if (format !== 'code') parts.push('worlds')
  return parts
}

function allKeys(plan: ExportPlan, format: ExportFormat): Record<SectionPart, string[]> {
  const keys: Record<SectionPart, string[]> = {
    mods: [],
    resourcepacks: [],
    shaders: [],
    datapacks: [],
    worlds: []
  }
  for (const section of plan.sections) {
    if (!partsFor(format).includes(section.part)) continue
    keys[section.part] = section.items
      .filter((item) => (format === 'zip' ? true : item.shareable))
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

function presetOf(plan: ExportPlan, format: ExportFormat, state: ExportContentState): Preset {
  const everything = allKeys(plan, format)
  const parts = partsFor(format)
  const same = (part: SectionPart): boolean => {
    const a = [...state.keys[part]].sort().join('|')
    const b = [...everything[part]].sort().join('|')
    return a === b
  }
  const empty = (part: SectionPart): boolean => state.keys[part].length === 0
  const onlyMods = same('mods') && parts.filter((part) => part !== 'mods').every(empty)
  if (onlyMods) {
    if (!state.configs && !state.options) return 'mods'
    if (state.configs && !state.options) return 'mods-configs'
    return 'custom'
  }
  if (state.configs && state.options && parts.every(same)) return 'everything'
  return 'custom'
}

/** Live estimate: item sizes on disk plus the small text files in a code. */
function estimate(plan: ExportPlan, state: ExportContentState): number {
  let bytes = 0
  for (const section of plan.sections) {
    const selected = new Set(state.keys[section.part])
    for (const item of section.items) {
      if (selected.has(item.key)) bytes += item.sizeBytes ?? 0
    }
  }
  return bytes
}

function selectedCount(state: ExportContentState, format: ExportFormat): number {
  let count = partsFor(format).reduce((total, part) => total + state.keys[part].length, 0)
  if (state.configs) count += 1
  if (state.options) count += 1
  return count
}

function Section({
  section,
  selected,
  format,
  allowLocal,
  search,
  onToggle,
  onToggleItem
}: {
  section: ExportPlanSection
  selected: string[]
  format: ExportFormat
  allowLocal: boolean
  search: string
  onToggle: (keys: string[], everything: boolean) => void
  onToggleItem: (key: string, checked: boolean) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(true)
  const chosen = useMemo(() => new Set(selected), [selected])
  const canTake = (item: ExportPlanItem): boolean =>
    format === 'zip' || item.shareable || (format === 'mrpack' && allowLocal)
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return section.items
    return section.items.filter(
      (item) =>
        item.name.toLowerCase().includes(needle) ||
        (item.version ?? '').toLowerCase().includes(needle)
    )
  }, [section.items, search])
  if (!visible.length) return <></>
  const selectable = visible.filter(canTake)
  const allChosen = selectable.length > 0 && selectable.every((item) => chosen.has(item.key))
  const chosenBytes = visible
    .filter((item) => chosen.has(item.key))
    .reduce((total, item) => total + (item.sizeBytes ?? 0), 0)

  return (
    <div className="overflow-hidden rounded-xl border border-white/5 bg-ink-800">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <input
          type="checkbox"
          checked={allChosen}
          disabled={!selectable.length}
          onChange={() => onToggle(visible.map((item) => item.key), !allChosen)}
          aria-label={`Select every ${section.title.toLowerCase()}`}
          className="accent-accent"
        />
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="text-accent/80">{SECTION_ICONS[section.part]}</span>
          <span className="truncate text-[12.5px] font-medium text-neutral-200">{section.title}</span>
          <span className="rounded bg-white/5 px-1.5 text-[10px] text-neutral-400">
            {selected.length}/{section.items.length}
          </span>
          <span className="ml-auto shrink-0 text-[10.5px] text-neutral-500">
            {chosenBytes > 0 ? formatBytes(chosenBytes) : SECTION_HINTS[section.part]}
          </span>
          <ChevronDown
            size={13}
            className={cn('shrink-0 text-neutral-500 transition-transform', !open && '-rotate-90')}
          />
        </button>
      </div>
      {open && (
        <ul className="max-h-56 overflow-y-auto border-t border-white/5">
          {visible.map((item) => {
            const canShare = canTake(item)
            const note = item.shareable || format === 'zip' ? '' : "Can't be shared by code"
            return (
              <li
                key={item.key}
                className={cn(
                  'flex items-center gap-2 border-b border-white/[0.03] px-3 py-2 last:border-b-0',
                  !canShare && 'opacity-60'
                )}
              >
                <input
                  type="checkbox"
                  checked={chosen.has(item.key)}
                  disabled={!canShare}
                  onChange={(event) => onToggleItem(item.key, event.target.checked)}
                  aria-label={`Select ${item.name}`}
                  className="accent-accent"
                />
                <ItemIcon item={item} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-neutral-200">{item.name}</p>
                  <p className="truncate text-[10px] text-neutral-500">
                    {[item.version, item.provider].filter(Boolean).join(' · ') || 'Local file'}
                    {note ? ` · ${note}` : ''}
                  </p>
                </div>
                <span className="shrink-0 tabular text-[10px] text-neutral-500">
                  {item.sizeBytes !== undefined ? formatBytes(item.sizeBytes) : ''}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function ItemIcon({ item }: { item: ExportPlanItem }): React.JSX.Element {
  if (!item.iconUrl) {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/5 text-neutral-500">
        <Package size={12} />
      </span>
    )
  }
  return (
    <RemoteImage
      src={item.iconUrl}
      seed={item.key}
      alt=""
      className="h-6 w-6 shrink-0 rounded-md"
    />
  )
}

export function ExportContentPicker({
  plan,
  format,
  state,
  onChange
}: {
  plan: ExportPlan
  format: ExportFormat
  state: ExportContentState
  onChange: (state: ExportContentState) => void
}): React.JSX.Element {
  const [search, setSearch] = useState('')
  const parts = partsFor(format)
  const preset = presetOf(plan, format, state)
  const total = estimate(plan, state)
  const count = selectedCount(state, format)
  const selectedLocal = plan.sections
    .filter((section) => section.part === 'mods')
    .flatMap((section) => section.items)
    .filter((item) => !item.shareable && state.keys.mods.includes(item.key))
  const localMods = plan.sections
    .filter((section) => section.part === 'mods')
    .flatMap((section) => section.items)
    .filter((item) => !item.shareable)
  const toggleSection = (part: SectionPart, keys: string[], everything: boolean): void => {
    const next = new Set(state.keys[part])
    if (everything) for (const key of keys) next.delete(key)
    else for (const key of keys) next.add(key)
    onChange({ ...state, keys: { ...state.keys, [part]: [...next] } })
  }

  const toggleItem = (part: SectionPart, key: string, checked: boolean): void => {
    const next = new Set(state.keys[part])
    if (checked) next.add(key)
    else next.delete(key)
    onChange({ ...state, keys: { ...state.keys, [part]: [...next] } })
  }

  const applyPreset = (value: Preset): void => {
    if (value === 'custom') return
    if (value === 'everything') {
      onChange({ ...state, keys: allKeys(plan, format), configs: true, options: plan.options })
      return
    }
    const mods = allKeys(plan, format).mods
    onChange({
      ...state,
      keys: { mods, resourcepacks: [], shaders: [], datapacks: [], worlds: [] },
      configs: value === 'mods-configs',
      options: false
    })
  }

  const selectAll = (): void => {
    const keys = { ...state.keys }
    for (const section of plan.sections) {
      if (!parts.includes(section.part)) continue
      const chosen = new Set(keys[section.part])
      for (const item of section.items) {
        if (!canTakeItem(item, format, state.localMods)) continue
        if (!matches(item, search)) continue
        chosen.add(item.key)
      }
      keys[section.part] = [...chosen]
    }
    onChange({ ...state, keys, configs: true })
  }

  const selectNone = (): void => {
    const keys = { ...state.keys }
    for (const part of parts) {
      keys[part] = keys[part].filter((key) => {
        const item = plan.sections
          .find((section) => section.part === part)
          ?.items.find((entry) => entry.key === key)
        return item ? !matches(item, search) : false
      })
    }
    onChange({ ...state, keys, configs: false, options: false })
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-neutral-400">Package name</span>
            <TextInput
              value={state.name}
              onChange={(event) => onChange({ ...state, name: event.target.value })}
              placeholder={plan.name}
              maxLength={80}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-neutral-400">Version</span>
            <TextInput
              value={state.version}
              onChange={(event) => onChange({ ...state, version: event.target.value })}
              placeholder="1.0.0"
              maxLength={32}
            />
          </label>
        </div>
        {format !== 'zip' && (
          <div className="mt-2 flex items-start gap-2 border-t border-white/5 pt-2">
            <Toggle checked={state.ram} onChange={(ram) => onChange({ ...state, ram })} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-neutral-300">
                Recommend RAM ({Math.round(plan.ramMb / 1024)} GB)
              </p>
              <p className="text-[10px] leading-relaxed text-neutral-500">
                Written into the {format === 'code' ? 'code' : '.mrpack'} for whoever imports it.
              </p>
            </div>
          </div>
        )}
        <p className="mt-2 border-t border-white/5 pt-2 text-[10px] leading-relaxed text-neutral-500">
          Launcher data always travels: Minecraft {plan.mcVersion}, {plan.loader}, Java arguments and
          RAM.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={preset}
          onChange={(event) => applyPreset(event.target.value as Preset)}
          aria-label="Preset"
          className="h-8 rounded-lg border border-white/5 bg-ink-800 px-2 text-[11px] text-neutral-300"
        >
          <option value="everything">Everything</option>
          <option value="mods">Mods only</option>
          <option value="mods-configs">Mods + configs</option>
          <option value="custom">Custom</option>
        </select>
        <div className="relative min-w-40 flex-1">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search content"
            className="h-8 pl-7 text-[11px]"
          />
        </div>
        <Button variant="ghost" size="xs" onClick={selectAll}>
          Select all
        </Button>
        <Button variant="ghost" size="xs" onClick={selectNone}>
          None
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-neutral-500">
        <span>{count} items selected</span>
        <span className="tabular">{formatBytes(total)}</span>
      </div>

      <div className="space-y-2">
        {plan.sections
          .filter((section) => parts.includes(section.part))
          .map((section) => (
            <Section
              key={section.part}
              section={section}
              format={format}
              selected={state.keys[section.part]}
              allowLocal={state.localMods}
              search={search}
              onToggle={(keys, everything) => toggleSection(section.part, keys, everything)}
              onToggleItem={(key, checked) => toggleItem(section.part, key, checked)}
            />
          ))}
      </div>

      <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
        <label className="flex items-start gap-2 text-[11px] text-neutral-300">
          <input
            type="checkbox"
            checked={state.configs}
            onChange={(event) => onChange({ ...state, configs: event.target.checked })}
            className="mt-0.5 accent-accent"
          />
          <span>
            Config files
            <span className="block text-[10px] text-neutral-500">
              {plan.configs} small text files under config/.
            </span>
          </span>
        </label>
        <label className="mt-2 flex items-start gap-2 border-t border-white/5 pt-2 text-[11px] text-neutral-300">
          <input
            type="checkbox"
            checked={state.options}
            disabled={!plan.options}
            onChange={(event) => onChange({ ...state, options: event.target.checked })}
            className="mt-0.5 accent-accent"
          />
          <span>
            Options
            <span className="block text-[10px] text-neutral-500">
              options.txt and servers.dat, without passwords.
            </span>
          </span>
        </label>
        <div className="mt-2 flex items-start gap-2 border-t border-white/5 pt-2">
          <SlidersHorizontal size={12} className="mt-0.5 shrink-0 text-accent/70" />
          <p className="text-[10px] leading-relaxed text-neutral-500">
            Always included and not switchable: Minecraft version, loader, Java arguments and RAM.
          </p>
        </div>
      </div>

      {(format === 'zip' || format === 'mrpack') && localMods.length > 0 && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3">
          <label className="flex items-start gap-2 text-[11px] text-amber-300">
            <input
              type="checkbox"
              checked={state.localMods}
              onChange={(event) => onChange({ ...state, localMods: event.target.checked })}
              className="mt-0.5 accent-accent"
            />
            <span>
              Include local mods ({localMods.length}), with no Modrinth or CurseForge id
            </span>
          </label>
          <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-amber-300/80">
            <ShieldAlert size={12} className="mt-0.5 shrink-0" />
            A local jar may not be redistributable. Check its licence before you share the file.
            {selectedLocal.length > 0 && !state.localMods
              ? ' Selected jars stay out until this box is ticked.'
              : ''}
          </p>
          {format === 'mrpack' && (
            <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
              Modrinth has no download for them, so they travel inside overrides/.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function canTakeItem(item: ExportPlanItem, format: ExportFormat, allowLocal: boolean): boolean {
  return format === 'zip' || item.shareable || (format === 'mrpack' && allowLocal)
}

function matches(item: ExportPlanItem, search: string): boolean {
  const needle = search.trim().toLowerCase()
  if (!needle) return true
  return (
    item.name.toLowerCase().includes(needle) || (item.version ?? '').toLowerCase().includes(needle)
  )
}
