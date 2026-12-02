import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Boxes,
  Command,
  Compass,
  Download,
  Eraser,
  FileArchive,
  PackageOpen,
  Plus,
  Search,
  Server,
  Settings,
  Shirt,
  Sparkles
} from 'lucide-react'
import { useApp } from '../store'
import { Kbd } from './ui'
import { SETTINGS_OPTIONS, SETTINGS_SECTIONS } from '../lib/settingsIndex'
import { cn, instanceIcon, loaderLabel } from '../lib/utils'

interface Item {
  id: string
  label: string
  hint?: string
  /** Extra words that match without being shown. */
  keywords?: string
  icon: React.ReactNode
  run: () => void
  group: string
}

export function CommandPalette({ onCreate }: { onCreate: () => void }): React.JSX.Element | null {
  const { paletteOpen, togglePalette, navigate, instances, toggleDownloads } = useApp()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (paletteOpen) {
      setQuery('')
      setIndex(0)
      setTimeout(() => inputRef.current?.focus(), 20)
    }
  }, [paletteOpen])

  const items = useMemo<Item[]>(() => {
    const actions: Item[] = [
      { id: 'home', label: 'Go to Home', icon: <Command size={14} />, group: 'Navigation', run: () => navigate({ page: 'home' }) },
      { id: 'instances', label: 'My Instances', icon: <Boxes size={14} />, group: 'Navigation', run: () => navigate({ page: 'instances' }) },
      { id: 'discover', label: 'Discover mods and modpacks', icon: <Compass size={14} />, group: 'Navigation', run: () => navigate({ page: 'discover' }) },
      { id: 'browse', label: 'Browse all content', icon: <Search size={14} />, group: 'Navigation', run: () => navigate({ page: 'browse' }) },
      { id: 'servers', label: 'Servers', icon: <Server size={14} />, group: 'Navigation', run: () => navigate({ page: 'servers' }) },
      { id: 'skins', label: 'Skins', icon: <Shirt size={14} />, group: 'Navigation', run: () => navigate({ page: 'skins' }) },
      { id: 'settings', label: 'Open Settings', icon: <Settings size={14} />, group: 'Actions', run: () => navigate({ page: 'settings' }) },
      { id: 'create', label: 'Create a new instance', icon: <Plus size={14} />, group: 'Actions', run: onCreate },
      { id: 'downloads', label: 'Open Downloads', icon: <Download size={14} />, group: 'Actions', run: () => toggleDownloads(true) },
      {
        id: 'updates',
        label: 'Check for updates',
        icon: <Sparkles size={14} />,
        group: 'Actions',
        run: () => {
          void window.api.updater.check()
          navigate({ page: 'settings', section: 'updates' })
        }
      }
    ]

    // Every settings option is searchable from here; picking one opens its
    // category and highlights the row.
    const sectionLabel = new Map(SETTINGS_SECTIONS.map((section) => [section.id, section.label]))
    const settingItems: Item[] = SETTINGS_OPTIONS.map((option) => ({
      id: `setting-${option.id}`,
      label: option.title,
      hint: sectionLabel.get(option.section),
      keywords: `${option.description ?? ''} ${option.keywords.join(' ')}`,
      icon: <Settings size={14} />,
      group: 'Settings',
      run: () => navigate({ page: 'settings', section: option.section, focus: option.id })
    }))
    // One pair of mod actions per instance, searchable by name.
    const modToolItems: Item[] = instances.flatMap((instance) => [
      {
        id: `clean-${instance.id}`,
        label: `Mod Manager — ${instance.name}`,
        hint: `Clean duplicates and outdated builds · Minecraft ${instance.mcVersion}`,
        keywords: 'mods clean duplicates outdated incompatible mod manager limpiar duplicados desactualizados',
        icon: <Eraser size={14} />,
        group: 'Mod tools',
        run: () => navigate({ page: 'instance', instanceId: instance.id, action: 'clean' })
      },
      {
        id: `update-pack-${instance.id}`,
        label: `Mod Manager — ${instance.name} (updates)`,
        hint: `Updates, compatibility and modpack · Minecraft ${instance.mcVersion}`,
        keywords: 'update modpack migrate version mod manager actualizar migrar',
        icon: <PackageOpen size={14} />,
        group: 'Mod tools',
        run: () => navigate({ page: 'instance', instanceId: instance.id, action: 'update-pack' })
      }
    ])
    // Export opens the same three steps the instance menu does.
    const exportItems: Item[] = instances.map((instance) => ({
      id: `export-${instance.id}`,
      label: `Export — ${instance.name}`,
      hint: 'Code, .zip or .mrpack',
      keywords: 'export code zip mrpack share gist exportar codigo compartir',
      icon: <FileArchive size={14} />,
      group: 'Export',
      run: () => navigate({ page: 'instance', instanceId: instance.id, action: 'export' })
    }))
    const instanceItems: Item[] = instances.map((instance) => ({
      id: `instance-${instance.id}`,
      label: instance.name,
      hint: `Minecraft ${instance.mcVersion} · ${instance.loader}`,
      icon: instanceIcon(instance) ? (
        <img src={instanceIcon(instance)} alt="" className="h-5 w-5 rounded object-cover" />
      ) : (
        <Boxes size={14} />
      ),
      group: 'Instances',
      run: () => navigate({ page: 'instance', instanceId: instance.id })
    }))
    const trimmed = query.trim()
    // Projects are searched on the Browse page, which already talks to both
    // providers; this keeps the palette instant instead of rate-limited.
    const projectSearch: Item[] =
      trimmed.length >= 2
        ? [
            {
              id: 'project-search',
              label: `Search projects for “${trimmed}”`,
              hint: 'CurseForge + Modrinth',
              icon: <Search size={14} />,
              group: 'Search',
              run: () => navigate({ page: 'browse', query: trimmed })
            }
          ]
        : []

    const all = [
      ...actions,
      ...modToolItems,
      ...exportItems,
      ...settingItems,
      ...instanceItems,
      ...projectSearch
    ]
    const value = trimmed.toLowerCase()
    if (!value) return actions.concat(instanceItems)
    return all.filter((item) => `${item.label} ${item.hint ?? ''} ${item.keywords ?? ''}`.toLowerCase().includes(value))
  }, [instances, navigate, onCreate, query, toggleDownloads])

  if (!paletteOpen) return null

  const grouped = items.reduce<Record<string, Item[]>>((acc, item) => {
    acc[item.group] = acc[item.group] ?? []
    acc[item.group].push(item)
    return acc
  }, {})

  let flatIndex = -1

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/65 px-4 pt-[12vh] animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) togglePalette(false)
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/10 bg-ink-850 shadow-2xl animate-slide-up">
        <div className="flex items-center gap-2.5 border-b border-white/5 px-4">
          <Search size={15} className="text-neutral-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') togglePalette(false)
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setIndex((value) => Math.min(items.length - 1, value + 1))
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                setIndex((value) => Math.max(0, value - 1))
              }
              if (event.key === 'Enter') {
                const item = items[index]
                if (item) {
                  item.run()
                  togglePalette(false)
                }
              }
            }}
            placeholder="Search instances, pages and actions..."
            className="h-12 flex-1 bg-transparent text-[13px] text-neutral-100 placeholder:text-neutral-600"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="max-h-[45vh] overflow-y-auto p-2">
          {Object.entries(grouped).map(([group, groupItems]) => (
            <div key={group} className="mb-1">
              <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-600">{group}</p>
              {groupItems.map((item) => {
                flatIndex++
                const active = flatIndex === index
                return (
                  <button
                    key={item.id}
                    onMouseEnter={() => setIndex(items.indexOf(item))}
                    onClick={() => {
                      item.run()
                      togglePalette(false)
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                      active ? 'bg-accent/10 text-white' : 'text-neutral-400 hover:bg-white/5'
                    )}
                  >
                    <span className={active ? 'text-accent' : 'text-neutral-500'}>{item.icon}</span>
                    <span className="flex-1 truncate text-[12.5px]">{item.label}</span>
                    {item.hint && <span className="text-[10px] text-neutral-600">{item.hint}</span>}
                  </button>
                )
              })}
            </div>
          ))}
          {items.length === 0 && <p className="px-3 py-8 text-center text-xs text-neutral-500">No results found</p>}
        </div>
        <div className="flex items-center gap-3 border-t border-white/5 px-4 py-2 text-[10px] text-neutral-600">
          <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span className="flex items-center gap-1"><Kbd>Enter</Kbd> open</span>
          <span className="flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
        </div>
      </div>
    </div>
  )
}
