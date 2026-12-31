import { useEffect, useState } from 'react'
import {
  ChevronLeft,
  CircleHelp,
  Compass,
  Download,
  House,
  LibraryBig,
  Plus,
  Search,
  Server,
  Settings2,
  Shirt,
  Sparkles
} from 'lucide-react'
import { useApp } from '../store'
import { cn } from '../lib/utils'
import { SkinFace } from './SkinFace'
import { Modal, Button, IconButton, Kbd } from './ui'
import { BrandLogo } from './BrandLogo'

function GithubMark({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

interface NavEntry {
  key: string
  label: string
  icon: React.ReactNode
  active: boolean
  badge?: number
  onClick: () => void
}

/**
 * One collapsible sidebar owns navigation: Play / Explore / Personalize /
 * System. Flat surfaces, hairline borders, gold marks the active row.
 */
export function Sidebar({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const route = useApp((state) => state.route)
  const navigate = useApp((state) => state.navigate)
  const activeAccount = useApp((state) => state.activeAccount)
  const faces = useApp((state) => state.faces)
  const downloads = useApp((state) => state.downloads)
  const update = useApp((state) => state.update)
  const instances = useApp((state) => state.instances)
  const settings = useApp((state) => state.settings)
  const setSettings = useApp((state) => state.setSettings)
  const [helpOpen, setHelpOpen] = useState(false)
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1120)

  useEffect(() => {
    const onResize = (): void => setNarrow(window.innerWidth < 1120)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const collapsed = narrow || !(settings?.sidebarPinned ?? true)
  const toggleCollapsed = (): void => {
    if (narrow) return
    void setSettings({ sidebarPinned: !(settings?.sidebarPinned ?? true) }).catch(() => undefined)
  }

  const activeDownloads = downloads.filter((task) => task.state === 'downloading' || task.state === 'queued').length
  const page = route.page
  const updateBadge = update.status === 'available' || update.status === 'downloaded'

  const groups: { label: string; items: NavEntry[] }[] = [
    {
      label: 'Play',
      items: [
        { key: 'home', label: 'Home', icon: <House size={16} />, active: page === 'home', onClick: () => navigate({ page: 'home' }) },
        {
          key: 'instances',
          label: 'Instances',
          icon: <LibraryBig size={16} />,
          active: page === 'instances' || page === 'instance',
          badge: instances.length,
          onClick: () => navigate({ page: 'instances' })
        }
      ]
    },
    {
      label: 'Explore',
      items: [
        { key: 'discover', label: 'Discover', icon: <Compass size={16} />, active: page === 'discover', onClick: () => navigate({ page: 'discover' }) },
        { key: 'browse', label: 'Browse', icon: <Search size={16} />, active: page === 'browse', onClick: () => navigate({ page: 'browse' }) },
        { key: 'servers', label: 'Servers', icon: <Server size={16} />, active: page === 'servers', onClick: () => navigate({ page: 'servers' }) }
      ]
    },
    {
      label: 'Personalize',
      items: [
        { key: 'skins', label: 'Skins', icon: <Shirt size={16} />, active: page === 'skins', onClick: () => navigate({ page: 'skins' }) }
      ]
    },
    {
      label: 'System',
      items: [
        {
          key: 'downloads',
          label: 'Downloads',
          icon: <Download size={16} />,
          active: page === 'downloads',
          badge: activeDownloads,
          onClick: () => navigate({ page: 'downloads' })
        },
        {
          key: 'settings',
          label: 'Settings',
          icon: <Settings2 size={16} />,
          active: page === 'settings',
          onClick: () => navigate({ page: 'settings' })
        },
        { key: 'help', label: 'Help', icon: <CircleHelp size={16} />, active: false, onClick: () => setHelpOpen(true) }
      ]
    }
  ]

  return (
    <aside
      className={cn(
        'relative z-30 flex shrink-0 flex-col border-r border-[#1C1F26] bg-ink-950/75 transition-[width] duration-150 ease-out motion-reduce:transition-none',
        collapsed ? 'w-[64px]' : 'w-[224px]'
      )}
    >
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <button
          onClick={() => navigate({ page: 'home' })}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.04]"
          title="Unknow Launcher"
          aria-label="Unknow Launcher home"
        >
          <BrandLogo size={24} alt="" />
        </button>
        {!collapsed && (
          <div className="min-w-0 flex-1 leading-none">
            <p className="truncate font-display text-[12px] font-semibold tracking-[0.12em] text-[#F4F5F7]">UNKNOW</p>
            <p className="mt-1 truncate text-[10px] text-[#8B909C]">Launcher</p>
          </div>
        )}
        <IconButton
          onClick={toggleCollapsed}
          disabled={narrow}
          className="h-7 w-7 shrink-0 rounded-lg disabled:opacity-30"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ChevronLeft size={14} className={cn('transition-transform duration-150 motion-reduce:transition-none', collapsed && 'rotate-180')} />
        </IconButton>
      </div>

      <div className="mt-3 px-3">
        <button
          onClick={onCreate}
          className={cn(
            'press-scale flex h-9 items-center gap-2 rounded-xl bg-[#F4F5F7] text-[13px] font-semibold text-[#0D0F13] transition-colors hover:bg-white',
            collapsed ? 'w-9 justify-center' : 'w-full px-3'
          )}
          title="Create instance"
        >
          <Plus size={16} strokeWidth={2.5} />
          {!collapsed && <span>New instance</span>}
        </button>
      </div>

      <nav className="no-scrollbar mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label="Main">
        {groups.map((group) => (
          <div key={group.label} className="mb-4">
            {collapsed ? (
              <div className="mx-2 mb-2 h-px bg-[#1C1F26]" />
            ) : (
              <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B707C]">{group.label}</p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <button
                  key={item.key}
                  onClick={item.onClick}
                  aria-current={item.active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'group relative flex h-9 w-full items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none',
                    collapsed ? 'justify-center' : 'px-2.5',
                    item.active
                      ? 'bg-white/[0.06] text-[#F4F5F7]'
                      : 'text-[#8B909C] hover:bg-white/[0.04] hover:text-[#F4F5F7]'
                  )}
                >
                  {item.active && (
                    <span className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-accent" />
                  )}
                  <span className={cn('relative', item.active ? 'text-accent' : 'text-[#8B909C] group-hover:text-[#F4F5F7]')}>
                    {item.icon}
                    {collapsed && (item.badge ?? 0) > 0 && (
                      <span className="absolute -right-1.5 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-[#0D0F13]">
                        {(item.badge ?? 0) > 99 ? '99' : item.badge}
                      </span>
                    )}
                  </span>
                  {!collapsed && <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>}
                  {!collapsed && (item.badge ?? 0) > 0 && (
                    <span className="rounded-md border border-[#242832] px-1.5 py-0.5 text-[11px] text-[#8B909C]">{item.badge}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-[#1C1F26] p-3">
        {updateBadge && (
          <button
            onClick={() => navigate({ page: 'settings', section: 'updates' })}
            className={cn(
              'mb-2 flex h-8 items-center gap-2 rounded-lg border border-accent/30 text-[12px] font-medium text-accent transition-colors hover:bg-accent/10',
              collapsed ? 'w-full justify-center' : 'w-full px-2.5'
            )}
            title={update.version ? `Update available — v${update.version}` : 'Update available'}
          >
            <Sparkles size={13} />
            {!collapsed && <span className="truncate">Update available</span>}
          </button>
        )}

        <button
          onClick={() => navigate({ page: 'settings', section: 'accounts' })}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-lg py-1.5 text-[#8B909C] transition-colors hover:bg-white/[0.04] hover:text-[#F4F5F7]',
            collapsed ? 'justify-center' : 'px-1.5'
          )}
          title={activeAccount?.username ?? 'Account'}
        >
          <SkinFace
            texture={activeAccount ? faces[activeAccount.id] : undefined}
            size={28}
            label={activeAccount?.username}
            className="rounded-lg border border-[#242832] bg-[#12151B]"
          />
          {!collapsed && (
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-[13px] font-medium text-[#F4F5F7]">{activeAccount?.username ?? 'Add account'}</span>
              <span className="block truncate text-[11px] text-[#8B909C]">
                {activeAccount ? (activeAccount.type === 'microsoft' ? 'Microsoft account' : 'Offline account') : 'Not signed in'}
              </span>
            </span>
          )}
        </button>

        <div className={cn('mt-1.5 flex items-center gap-1', collapsed ? 'justify-center' : 'px-0.5')}>
          <IconButton
            className="h-7 w-7 rounded-lg"
            onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher')}
            title="GitHub"
            aria-label="GitHub"
          >
            <GithubMark className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton className="h-7 w-7 rounded-lg" onClick={() => setHelpOpen(true)} title="Help" aria-label="Help">
            <CircleHelp size={14} />
          </IconButton>
        </div>
      </div>

      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Help & shortcuts" subtitle="Everything you need to get around.">
        <div className="space-y-4 text-[13px] text-[#A7ACB8]">
          <div className="grid grid-cols-2 gap-2">
            {[
              ['Open command palette', <Kbd key="k">Ctrl K</Kbd>],
              ['Search settings', <Kbd key="f">Ctrl F</Kbd>],
              ['Go back', <Kbd key="b">Alt ←</Kbd>],
              ['Go forward', <Kbd key="f2">Alt →</Kbd>],
              ['Close dialogs', <Kbd key="e">Esc</Kbd>],
              ['Refresh page data', <Kbd key="r">F5</Kbd>]
            ].map(([label, key]) => (
              <div key={String(label)} className="flex items-center justify-between rounded-xl border border-[#242832] bg-[#12151B] px-3 py-2">
                <span>{label}</span>
                {key}
              </div>
            ))}
          </div>
          <p className="leading-relaxed">
            Instances live in <strong className="text-[#F4F5F7]">%APPDATA%\UnknowLauncher\instances</strong>. Drag an
            instance card onto a group header to move it, and use the Downloads drawer to monitor large transfers.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('logs')}>
              Open logs
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('data')}>
              Open data folder
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher')}
            >
              GitHub & docs
            </Button>
          </div>
          <p className="text-[12px] text-[#8B909C]">
            {instances.length} instances · {activeDownloads} active downloads ·{' '}
            {window.api ? 'launcher online' : 'launcher offline'}
          </p>
        </div>
      </Modal>
    </aside>
  )
}
