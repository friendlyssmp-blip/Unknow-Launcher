import { useMemo, useRef, useState } from 'react'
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
import { Button, Checkbox, TextInput, Toggle } from './ui'
import { RemoteImage } from './RemoteImage'
import { cn, formatBytes, mediaUrl } from '../lib/utils'
import {
  applyPreset,
  emptyKeys,
  localModKeys,
  partsFor,
  presetOf,
  selectEvery,
  selectNone,
  sectionOf,
  toggleKeys,
  visibleItems,
  withLocalMods,
  rangeKeys
} from '@shared/exportSelection'
import type {
  ExportContentState,
  ExportFormat,
  ExportPart,
  ExportPreset
} from '@shared/exportSelection'
import { defaultContent, exportSelectionOf } from '@shared/exportSelection'
import type { ExportPlan, ExportPlanItem, ExportPlanSection } from '@shared/types'

// The dialog imports these from here; they live in the shared rules so the node
// tests can read them without a browser.
export { defaultContent, exportSelectionOf }
export type { ExportContentState, ExportFormat }

const SECTION_ICONS: Record<ExportPart, React.ReactNode> = {
  mods: <Package size={13} />,
  resourcepacks: <Image size={13} />,
  shaders: <Sparkles size={13} />,
  datapacks: <Database size={13} />,
  worlds: <Globe size={13} />
}

const SECTION_HINTS: Record<ExportPart, string> = {
  mods: 'Every mod the game loads.',
  resourcepacks: 'Textures and models.',
  shaders: 'Iris and OptiFine packs.',
  datapacks: 'Recipes, loot tables and functions.',
  worlds: 'Saves with their size. Never part of a code.'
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
      src={mediaUrl(item.iconUrl)}
      seed={item.key}
      alt=""
      className="h-6 w-6 shrink-0 rounded-md"
    />
  )
}

function Section({
  section,
  format,
  selected,
  allowLocal,
  search,
  onToggleSection,
  onToggleItem
}: {
  section: ExportPlanSection
  format: ExportFormat
  selected: string[]
  allowLocal: boolean
  search: string
  onToggleSection: (keys: string[], select: boolean) => void
  onToggleItem: (key: string, select: boolean, shift: boolean) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(true)
  const chosen = useMemo(() => new Set(selected), [selected])
  const visible = useMemo(
    () => visibleItems(section, format, allowLocal, search),
    [section, format, allowLocal, search]
  )
  if (!visible.length) return <></>
  const picked = visible.filter((item) => chosen.has(item.key))
  const all = picked.length > 0 && picked.length === visible.length
  const some = picked.length > 0 && !all
  const pickedBytes = picked.reduce((total, item) => total + (item.sizeBytes ?? 0), 0)

  return (
    <div className="overflow-hidden rounded-xl border border-white/5 bg-ink-800">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Checkbox
          checked={all}
          indeterminate={some}
          label={`Select every ${section.title.toLowerCase()}`}
          onChange={(_checked, _shift) => onToggleSection(visible.map((item) => item.key), !all)}
        />
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="text-accent/80">{SECTION_ICONS[section.part]}</span>
          <span className="truncate text-[12.5px] font-medium text-neutral-200">
            {section.title}
          </span>
          <span className="rounded bg-white/5 px-1.5 text-[10px] text-neutral-400">
            {selected.length}/{section.items.length}
          </span>
          <span className="ml-auto shrink-0 text-[10.5px] text-neutral-500">
            {pickedBytes > 0 ? formatBytes(pickedBytes) : SECTION_HINTS[section.part]}
          </span>
          <ChevronDown
            size={13}
            className={cn(
              'shrink-0 text-neutral-500 transition-transform duration-200 motion-reduce:transition-none',
              !open && '-rotate-90'
            )}
          />
        </button>
      </div>
      {open && (
        <ul className="max-h-56 overflow-y-auto border-t border-white/5">
          {visible.map((item) => {
            const checked = chosen.has(item.key)
            return (
              <li
                key={item.key}
                className="flex items-center gap-2 border-b border-white/[0.03] px-3 py-2 last:border-b-0"
              >
                <Checkbox
                  checked={checked}
                  label={`Select ${item.name}`}
                  onChange={(next, shift) => onToggleItem(item.key, next, shift)}
                />
                <ItemIcon item={item} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-neutral-200">{item.name}</p>
                  <p className="truncate text-[10px] text-neutral-500">
                    {[item.version, item.provider].filter(Boolean).join(' · ') || 'Local file'}
                    {!item.shareable && format !== 'zip'
                      ? allowLocal
                        ? ' · goes in overrides/'
                        : " · local file, can't travel by code"
                      : ''}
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
  // Shift+click extends from the last row the user touched in the same section.
  const anchor = useRef<{ part: ExportPart; key: string } | null>(null)
  const parts = partsFor(format)
  const preset = presetOf(plan, format, state)
  const localMods = localModKeys(plan)

  const toggleSection = (part: ExportPart, keys: string[], select: boolean): void => {
    onChange({ ...state, keys: toggleKeys(state.keys, part, keys, select) })
  }

  const toggleItem = (
    part: ExportPart,
    key: string,
    select: boolean,
    shift: boolean
  ): void => {
    const section = sectionOf(plan, part)
    const visible = section
      ? visibleItems(section, format, state.localMods, search).map((item) => item.key)
      : []
    const keys =
      shift && anchor.current?.part === part
        ? rangeKeys(visible, anchor.current.key, key)
        : [key]
    anchor.current = { part, key }
    onChange({ ...state, keys: toggleKeys(state.keys, part, keys, select) })
  }

  const changeFormat = (value: string): void => {
    applyPresetOf(value as ExportPreset)
  }

  const applyPresetOf = (value: ExportPreset): void => {
    onChange(applyPreset(plan, format, state, value))
  }

  const localLicence = (include: boolean): void => {
    onChange(withLocalMods(plan, format, state, include))
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-neutral-400">
              Package name
            </span>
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
          Launcher data always travels: Minecraft {plan.mcVersion}, {plan.loader}, Java arguments
          and RAM.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={preset}
          onChange={(event) => changeFormat(event.target.value)}
          aria-label="Preset"
          className="h-8 rounded-lg border border-white/5 bg-ink-800 px-2 text-[11px] text-neutral-300"
        >
          <option value="everything">Everything</option>
          <option value="mods">Mods only</option>
          <option value="mods-configs">Mods + configs</option>
          <option value="custom">Custom</option>
        </select>
        <div className="relative min-w-40 flex-1">
          <Search
            size={12}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
          />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search content"
            className="h-8 pl-7 text-[11px]"
          />
        </div>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => onChange(selectEvery(plan, format, state, search))}
        >
          Select all
        </Button>
        <Button variant="ghost" size="xs" onClick={() => onChange(selectNone(state))}>
          None
        </Button>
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
              onToggleSection={(keys, select) => toggleSection(section.part, keys, select)}
              onToggleItem={(key, select, shift) =>
                toggleItem(section.part, key, select, shift)
              }
            />
          ))}
      </div>

      <div className="rounded-xl border border-white/5 bg-ink-800 p-3">
        <label className="flex items-start gap-2 text-[11px] text-neutral-300">
          <Checkbox
            checked={state.configs}
            label="Include config files"
            onChange={(configs) => onChange({ ...state, configs })}
          />
          <span>
            Config files
            <span className="block text-[10px] text-neutral-500">
              {plan.configs} small text files under config/.
            </span>
          </span>
        </label>
        <label className="mt-2 flex items-start gap-2 border-t border-white/5 pt-2 text-[11px] text-neutral-300">
          <Checkbox
            checked={state.options}
            disabled={!plan.options}
            label="Include options.txt and servers.dat"
            onChange={(options) => onChange({ ...state, options })}
          />
          <span>
            Options
            <span className="block text-[10px] text-neutral-500">
              options.txt and servers.dat, without passwords.
              {plan.options ? '' : ' This instance has none.'}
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

      {format === 'mrpack' && localMods.length > 0 && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3">
          <label className="flex items-start gap-2 text-[11px] text-amber-300">
            <Checkbox
              checked={state.localMods}
              label="Include local mods without a Modrinth or CurseForge id"
              onChange={localLicence}
            />
            <span>
              Include local mods ({localMods.length}), with no Modrinth or CurseForge id
            </span>
          </label>
          <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-amber-300/80">
            <ShieldAlert size={12} className="mt-0.5 shrink-0" />
            A local jar may not be redistributable. Check its licence before you share the file.
            {localMods.length > 0 && !state.localMods
              ? ' Local jars stay out until this box is ticked.'
              : ''}
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
            Modrinth has no download for them, so they travel inside overrides/.
          </p>
        </div>
      )}

      {format === 'zip' && (
        <p className="text-[10px] leading-relaxed text-neutral-500">
          A .zip copies the files themselves, so it also opens without an internet connection. If a
          local jar must not be shared, clear it in the list.
        </p>
      )}

      {format === 'code' && (
        <p className="text-[10px] leading-relaxed text-neutral-500">
          Only content with a Modrinth or CurseForge id travels by code; the importer downloads it
          again. Local files and worlds are left out.
        </p>
      )}
    </div>
  )
}

/** Kept for callers that built a state by hand before the shared rules. */
export function emptyContent(plan: ExportPlan): ExportContentState {
  return {
    keys: emptyKeys(),
    configs: false,
    options: false,
    localMods: false,
    name: plan.name,
    version: plan.packVersion,
    ram: false
  }
}
