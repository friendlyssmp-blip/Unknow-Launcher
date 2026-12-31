import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
  general: <SettingsIcon size={15} />,
  appearance: <Palette size={15} />,
  java: <Cpu size={15} />,
  game: <Gauge size={15} />,
  content: <Boxes size={15} />,
  storage: <HardDrive size={15} />,
  accounts: <User size={15} />,
  network: <Globe size={15} />,
  advanced: <Activity size={15} />,
  updates: <RefreshCw size={15} />,
  about: <Info size={15} />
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
  const navRef = useRef<HTMLDivElement>(null)
  const navButtons = useRef<Array<HTMLButtonElement | null>>([])
  const [navThumb, setNavThumb] = useState<{ top: number; height: number } | null>(null)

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

  // The category highlight slides from the old item to the new one.
  useLayoutEffect(() => {
    const measure = (): void => {
      const index = SETTINGS_SECTIONS.findIndex((entry) => entry.id === section)
      const el = navButtons.current[index]
      if (!el) return setNavThumb(null)
      setNavThumb({ top: el.offsetTop, height: el.offsetHeight })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [section])

  if (!settings) {
    return <div className="p-6 text-xs text-[#6B707C]">Loading settings...</div>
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
  const activeSection = SETTINGS_SECTIONS.find((entry) => entry.id === section) ?? SETTINGS_SECTIONS[0]

  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col px-10 pb-10">
      <div className="mb-5 mt-7 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-[28px] font-semibold leading-tight text-[#F4F5F7]">Settings</h1>
            <span
              className={cn(
                'text-[12px] text-[#4ADE80] transition-opacity duration-150',
                saved ? 'opacity-100' : 'opacity-0'
              )}
              role="status"
              aria-live="polite"
            >
              Saved
            </span>
          </div>
          <p className="mt-1 text-[13px] text-[#8B909C]">Changes are saved automatically</p>
        </div>

        <div className="relative w-[260px]">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8B909C]" />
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
            placeholder="Search settings"
            aria-label="Search settings"
            className="h-11 w-full rounded-[14px] border border-[#242832] bg-[#12151B] pl-10 pr-12 text-[14px] text-[#F4F5F7] placeholder:text-[#6B707C] focus:border-accent"
          />
          {searching ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8B909C] hover:text-[#F4F5F7]"
              aria-label="Clear settings search"
            >
              <X size={14} />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
              <Kbd>Ctrl F</Kbd>
            </span>
          )}
        </div>
      </div>

      {searching ? (
        <div className="w-full max-w-[760px] min-w-0">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-[19px] font-semibold text-[#F4F5F7]">Search results</h2>
              <p className="mt-1 text-[13px] text-[#8B909C]">
                {matches.length} option{matches.length === 1 ? '' : 's'} for “{search.trim()}”
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
              <X size={12} /> Clear
            </Button>
          </div>

          {matches.length === 0 ? (
            <div className="rounded-[14px] border border-[#242832] bg-[#12151B] p-7 text-center">
              <Search size={20} className="mx-auto text-[#6B707C]" />
              <p className="mt-2 text-[14px] font-medium text-[#F4F5F7]">No settings match “{search.trim()}”</p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#8B909C]">
                Try a simpler word, or jump to a category. RAM lives in Java &amp; memory, colours in Appearance,
                disk space in Storage and accounts in Accounts.
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion.label}
                    onClick={() => goTo(suggestion.section)}
                    className="h-9 rounded-[18px] border border-[#242832] px-3.5 text-[13px] text-[#A7ACB8] transition-colors hover:border-accent hover:text-accent"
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
                  <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.1em] text-[#8B909C]">
                    {group.section.label}
                  </p>
                  <div className="overflow-hidden rounded-[14px] border border-[#242832] bg-[#12151B]">
                    {group.matches.map((match) => (
                      <button
                        key={match.option.id}
                        onClick={() => goTo(match.option.section, match.option.id)}
                        className="flex w-full items-start gap-2 border-b border-[#1C1F26] px-4 py-3 text-left transition-colors last:border-0 hover:bg-[#1C1F26]"
                      >
                        <Search size={13} className="mt-0.5 shrink-0 text-[#6B707C]" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px] font-semibold text-[#F4F5F7]">
                            <Highlight text={match.option.title} query={search} />
                          </span>
                          {match.option.description && (
                            <span className="mt-0.5 block text-[12px] leading-relaxed text-[#8B909C]">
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
        <div className="flex min-h-0 items-start gap-6">
          <nav className="sticky top-0 w-[200px] shrink-0" aria-label="Settings categories">
            <div ref={navRef} className="relative flex flex-col gap-0.5 rounded-[14px] border border-[#242832] bg-[#12151B] p-1.5">
              {navThumb && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1.5 right-1.5 z-0 rounded-[10px] bg-[#1C1F26] transition-transform duration-200 ease-out"
                  style={{ height: navThumb.height, transform: `translateY(${navThumb.top}px)` }}
                />
              )}
              {SETTINGS_SECTIONS.map((entry, index) => (
                <button
                  key={entry.id}
                  ref={(el) => {
                    navButtons.current[index] = el
                  }}
                  type="button"
                  onClick={() => {
                    setSearch('')
                    setSection(entry.id)
                  }}
                  aria-current={section === entry.id ? 'page' : undefined}
                  className={cn(
                    'relative z-10 flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] font-medium transition-colors',
                    section === entry.id ? 'text-accent' : 'text-[#8B909C] hover:text-[#F4F5F7]'
                  )}
                >
                  <span className="shrink-0">{SECTION_ICONS[entry.id]}</span>
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {entry.id === 'updates' && (update.status === 'available' || update.status === 'downloaded') && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  )}
                </button>
              ))}
            </div>
          </nav>

          <div key={section} className="settings-stagger min-w-0 w-full max-w-[760px]">
            <div className="mb-3 hidden" aria-hidden="true" data-section-title={activeSection.label} />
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
        </div>
      )}
    </div>
  )
}
