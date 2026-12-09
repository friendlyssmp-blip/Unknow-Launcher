import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Boxes,
  Cpu,
  Gauge,
  Globe,
  HardDrive,
  Info,
  Palette,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  User,
  X
} from 'lucide-react'
import { useApp } from '../../store'
import { Button, Kbd } from '../../components/ui'
import { cn } from '../../lib/utils'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import {
  SETTINGS_SECTIONS,
  groupSettingsMatches,
  searchSettings,
  type SettingsSectionId
} from '../../lib/settingsIndex'
import type { AppSettings } from '@shared/types'
import { Highlight, type SectionProps } from './parts'
import { GeneralSection } from './general'
import { AppearanceSection } from './appearance'
import { JavaSection } from './java'
import { GameSection } from './game'
import { ContentSection } from './content'
import { StorageSection } from './storage'
import { AccountsSection } from './accounts'
import { NetworkSection } from './network'
import { AdvancedSection } from './advanced'
import { UpdatesSection } from './updates'
import { AboutSection } from './about'

const SECTION_ICONS: Record<string, React.ReactNode> = {
  general: <SettingsIcon size={14} />,
  appearance: <Palette size={14} />,
  java: <Cpu size={14} />,
  game: <Gauge size={14} />,
  content: <Boxes size={14} />,
  storage: <HardDrive size={14} />,
  accounts: <User size={14} />,
  network: <Globe size={14} />,
  advanced: <Activity size={14} />,
  updates: <RefreshCw size={14} />,
  about: <Info size={14} />
}

/** Old routes and palette entries still point at the merged categories. */
const LEGACY_SECTIONS: Record<string, SettingsSectionId> = {
  downloads: 'content',
  instances: 'content',
  modtools: 'content',
  privacy: 'network'
}

function normalizeSection(value: string | undefined): SettingsSectionId {
  const mapped = LEGACY_SECTIONS[value ?? ''] ?? (value as SettingsSectionId | undefined) ?? 'general'
  return SETTINGS_SECTIONS.some((section) => section.id === mapped) ? mapped : 'general'
}

const SUGGESTIONS: { label: string; section: SettingsSectionId }[] = [
  { label: 'Java & memory', section: 'java' },
  { label: 'Appearance', section: 'appearance' },
  { label: 'Storage', section: 'storage' },
  { label: 'Accounts', section: 'accounts' }
]

export function SettingsPage(): React.JSX.Element {
  const settings = useApp((state) => state.settings)

  const setSettings = useApp((state) => state.setSettings)

  const route = useApp((state) => state.route)

  const settingsSavedAt = useApp((state) => state.settingsSavedAt)

  const update = useApp((state) => state.update)

  const toast = useApp((state) => state.toast)
  const [section, setSection] = useState<SettingsSectionId>(normalizeSection(route.section))
  const [search, setSearch] = useState('')
  const [focusId, setFocusId] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  const matches = useMemo(() => searchSettings(search), [search])
  const resultGroups = useMemo(() => groupSettingsMatches(matches), [matches])
  const searching = search.trim().length > 0

  useEffect(() => {
    setSection(normalizeSection(route.section))
    if (route.focus) setFocusId(route.focus)
  }, [route.section, route.focus])

  // Ctrl+F focuses the settings search, the same way Ctrl+K opens the palette.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // "Saved" is a whisper: it appears when a write lands and leaves on its own.
  useEffect(() => {
    if (!settingsSavedAt) return
    setSaved(true)
    const timer = window.setTimeout(() => setSaved(false), 1500)
    return () => window.clearTimeout(timer)
  }, [settingsSavedAt])

  // Scroll to and briefly highlight the option behind a search result.
  useEffect(() => {
    if (!focusId) return
    const timer = window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(`[data-setting-id="${focusId}"]`)
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' })
        target.classList.add('setting-flash')
        window.setTimeout(() => target.classList.remove('setting-flash'), 1900)
      }
      setFocusId(null)
    }, 90)
    return () => window.clearTimeout(timer)
  }, [focusId, section])

  const goTo = (target: SettingsSectionId, focus?: string): void => {
    setSection(normalizeSection(target))
    setSearch('')
    setFocusId(focus ?? null)
  }

  if (!settings) {
    return <div className="p-6 text-xs text-neutral-600">Loading settings...</div>
  }

  const patch = (value: Partial<AppSettings>): void => {
    void setSettings(value).catch((error) => {
      toast('error', error instanceof Error ? error.message : 'That option could not be saved.')
    })
  }

  const reset = (key: keyof AppSettings): void => {
    patch({ [key]: DEFAULT_SETTINGS[key] } as Partial<AppSettings>)
  }

  const sectionProps: SectionProps = { settings, patch, reset, goTo }

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 flex h-screen w-[214px] shrink-0 flex-col border-r border-white/[0.05] px-2.5 py-5">
        <div className="mb-4 flex items-baseline justify-between px-1.5">
          <h1 className="font-display text-[15px] font-semibold text-neutral-50">Settings</h1>
          <span
            className={cn(
              'text-[10px] text-accent/80 transition-opacity duration-200',
              saved ? 'opacity-100' : 'opacity-0'
            )}
            role="status"
            aria-live="polite"
          >
            Saved
          </span>
        </div>

        <div className="relative mb-3 px-0.5">
          <Search size={12} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600" />
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setSearch('')
                searchRef.current?.blur()
              }
              if (event.key === 'Enter') {
                const first = matches[0]
                if (first) {
                  event.preventDefault()
                  goTo(first.option.section, first.option.id)
                }
              }
            }}
            placeholder="Search settings..."
            aria-label="Search settings"
            className="h-8 w-full rounded-lg border border-white/[0.06] bg-ink-800 pl-8 pr-10 text-[11.5px] text-neutral-200 placeholder:text-neutral-700 focus:border-accent/50"
          />
          {searching ? (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-600 hover:text-white"
              aria-label="Clear settings search"
            >
              <X size={11} />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
              <Kbd>Ctrl F</Kbd>
            </span>
          )}
        </div>

        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {SETTINGS_SECTIONS.map((entry) => (
            <button
              key={entry.id}
              onClick={() => {
                setSearch('')
                setSection(entry.id)
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors',
                !searching && section === entry.id
                  ? 'bg-white/[0.06] text-neutral-50'
                  : 'text-neutral-500 hover:bg-white/[0.03] hover:text-neutral-200'
              )}
            >
              <span className={!searching && section === entry.id ? 'text-accent' : 'text-neutral-600'}>
                {SECTION_ICONS[entry.id]}
              </span>
              {entry.label}
              {entry.id === 'updates' && (update.status === 'available' || update.status === 'downloaded') && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" />
              )}
            </button>
          ))}
        </nav>

        <p className="mt-3 px-2 text-[9.5px] leading-relaxed text-neutral-800">Changes apply as you make them.</p>
      </aside>

      <div className="min-w-0 flex-1 px-7 py-6">
        {searching ? (
          <div className="max-w-3xl">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-[17px] font-semibold text-neutral-50">Search results</h2>
                <p className="mt-1 text-[11px] text-neutral-500">
                  {matches.length} option{matches.length === 1 ? '' : 's'} for “{search.trim()}”
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
                <X size={12} /> Clear
              </Button>
            </div>

            {matches.length === 0 ? (
              <div className="rounded-xl border border-white/[0.06] bg-ink-800/60 p-7 text-center">
                <Search size={20} className="mx-auto text-neutral-700" />
                <p className="mt-2 text-[12.5px] font-medium text-neutral-300">No settings match “{search.trim()}”</p>
                <p className="mt-1 text-[11px] leading-relaxed text-neutral-600">
                  Try a simpler word, or jump to a category. RAM lives in Java &amp; memory, colours in Appearance,
                  disk space in Storage and accounts in Accounts.
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion.label}
                      onClick={() => goTo(suggestion.section)}
                      className="rounded-md border border-white/10 px-2 py-1 text-[10.5px] text-neutral-400 transition-colors hover:border-accent/40 hover:text-accent"
                    >
                      {suggestion.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {resultGroups.map((group) => (
                  <section key={group.section.id}>
                    <p className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-neutral-600">
                      {SECTION_ICONS[group.section.id]} {group.section.label}
                      <span className="rounded bg-white/5 px-1 text-[9.5px] text-neutral-600">{group.matches.length}</span>
                    </p>
                    <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-ink-800/60">
                      {group.matches.map((match) => (
                        <button
                          key={match.option.id}
                          onClick={() => goTo(match.option.section, match.option.id)}
                          className="flex w-full items-start gap-2 border-b border-white/[0.04] px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-white/[0.03]"
                        >
                          <Search size={12} className="mt-0.5 shrink-0 text-neutral-700" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[12px] font-medium text-neutral-200">
                              <Highlight text={match.option.title} query={search} />
                            </span>
                            {match.option.description && (
                              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-neutral-500">
                                <Highlight text={match.option.description} query={search} />
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-3xl">
            {section === 'general' && <GeneralSection {...sectionProps} />}
            {section === 'appearance' && <AppearanceSection {...sectionProps} />}
            {section === 'java' && <JavaSection {...sectionProps} />}
            {section === 'game' && <GameSection {...sectionProps} />}
            {section === 'content' && <ContentSection {...sectionProps} />}
            {section === 'storage' && <StorageSection {...sectionProps} />}
            {section === 'accounts' && <AccountsSection {...sectionProps} />}
            {section === 'network' && <NetworkSection {...sectionProps} />}
            {section === 'advanced' && <AdvancedSection {...sectionProps} />}
            {section === 'updates' && <UpdatesSection {...sectionProps} />}
            {section === 'about' && <AboutSection {...sectionProps} />}
          </div>
        )}
      </div>
    </div>
  )
}
