import { useState } from 'react'
import { CircleHelp, Compass, Download, House, Package, Search, Server, Settings, Shirt } from 'lucide-react'
import { useApp } from '../store'
import { cn } from '../lib/utils'
import { Modal, Button, Kbd } from './ui'
import { BrandLogo } from './BrandLogo'

interface NavEntry {
  key: string
  label: string
  icon: React.ReactNode
  active: boolean
  dot?: boolean
  onClick: () => void
}

/**
 * Sidebar: 76 px icon-only by default, 220 px with icons and names when
 * "Keep the sidebar pinned" is on. The gold bar follows the active button.
 */
export function Sidebar(): React.JSX.Element {
  const route = useApp((state) => state.route)
  const navigate = useApp((state) => state.navigate)
  const activeAccount = useApp((state) => state.activeAccount)
  const downloads = useApp((state) => state.downloads)
  const instances = useApp((state) => state.instances)
  const tasks = useApp((state) => state.tasks)
  const pinned = useApp((state) => state.settings?.sidebarPinned ?? false)
  const [helpOpen, setHelpOpen] = useState(false)

  const activeDownloads = downloads.filter((task) => task.state === 'downloading' || task.state === 'queued').length
  const activeTasks = tasks.filter(
    (task) => task.state !== 'done' && task.state !== 'error' && task.state !== 'cancelled'
  ).length
  const page = route.page

  const top: NavEntry[] = [
    { key: 'home', label: 'Home', icon: <House size={20} strokeWidth={1.75} />, active: page === 'home', onClick: () => navigate({ page: 'home' }) },
    {
      key: 'instances',
      label: 'Instances',
      icon: <Package size={20} strokeWidth={1.75} />,
      active: page === 'instances' || page === 'instance',
      onClick: () => navigate({ page: 'instances' })
    },
    { key: 'discover', label: 'Discover', icon: <Compass size={20} strokeWidth={1.75} />, active: page === 'discover', onClick: () => navigate({ page: 'discover' }) },
    { key: 'browse', label: 'Browse', icon: <Search size={20} strokeWidth={1.75} />, active: page === 'browse', onClick: () => navigate({ page: 'browse' }) },
    { key: 'servers', label: 'Servers', icon: <Server size={20} strokeWidth={1.75} />, active: page === 'servers', onClick: () => navigate({ page: 'servers' }) },
    { key: 'skins', label: 'Skins', icon: <Shirt size={20} strokeWidth={1.75} />, active: page === 'skins', onClick: () => navigate({ page: 'skins' }) }
  ]

  const bottom: NavEntry[] = [
    {
      key: 'downloads',
      label: 'Downloads',
      icon: <Download size={20} strokeWidth={1.75} />,
      active: page === 'downloads',
      dot: activeDownloads > 0 || activeTasks > 0,
      onClick: () => navigate({ page: 'downloads' })
    },
    { key: 'settings', label: 'Settings', icon: <Settings size={20} strokeWidth={1.75} />, active: page === 'settings', onClick: () => navigate({ page: 'settings' }) },
    { key: 'help', label: 'Help', icon: <CircleHelp size={20} strokeWidth={1.75} />, active: false, onClick: () => setHelpOpen(true) }
  ]

  const renderButton = (item: NavEntry): React.JSX.Element => (
    <button
      key={item.key}
      type="button"
      onClick={item.onClick}
      title={item.label}
      aria-label={item.label}
      aria-current={item.active ? 'page' : undefined}
      className={cn(
        'relative z-10 flex h-11 items-center rounded-[12px] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        pinned ? 'w-full justify-start gap-3 px-3' : 'w-11 justify-center',
        item.active ? 'bg-[#1C1F26] text-[#F4F5F7]' : 'text-[#8B909C] hover:bg-[#1C1F26] hover:text-[#F4F5F7]'
      )}
    >
      {item.icon}
      {pinned && <span className="min-w-0 flex-1 truncate text-left text-[13px] font-medium">{item.label}</span>}
      {item.dot && (
        <span
          className={cn('absolute h-1.5 w-1.5 rounded-full bg-[#F2C14E]', pinned ? 'right-3 top-1/2 -translate-y-1/2' : 'right-2 top-2')}
          aria-hidden="true"
        />
      )}
    </button>
  )

  return (
    <aside
      className={cn(
        'relative z-30 flex shrink-0 flex-col border-r border-[#1C1F26] bg-[#0D0F13] py-5 transition-[width] duration-200',
        pinned ? 'w-[220px] items-stretch px-3' : 'w-[76px] items-center'
      )}
    >
      <button
        type="button"
        onClick={() => navigate({ page: 'home' })}
        className={cn(
          'mb-7 flex items-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          pinned ? 'h-10 gap-2.5 px-2' : 'h-10 w-9 justify-center'
        )}
        title="Unknow Launcher"
        aria-label="Unknow Launcher home"
      >
        <BrandLogo size={36} alt="" />
        {pinned && <span className="truncate text-[15px] font-semibold tracking-wide text-[#F4F5F7]">Unknow</span>}
      </button>

      <nav className={cn('relative flex flex-col gap-2', pinned ? 'w-full' : 'items-center')} aria-label="Main">
        <span
          aria-hidden="true"
          className="sidebar-indicator absolute left-0 top-2.5 h-6 w-[3px] rounded-r bg-accent"
          style={{
            transform: `translateY(${Math.max(0, top.findIndex((item) => item.active)) * 52}px)`,
            opacity: top.some((item) => item.active) ? 1 : 0
          }}
        />
        {top.map(renderButton)}
      </nav>

      <div className="flex-1" />

      <div className={cn('relative flex flex-col gap-2', pinned ? 'w-full' : 'items-center')}>
        <span
          aria-hidden="true"
          className="sidebar-indicator absolute left-0 top-2.5 h-6 w-[3px] rounded-r bg-accent"
          style={{
            transform: `translateY(${Math.max(0, bottom.findIndex((item) => item.active)) * 52}px)`,
            opacity: bottom.some((item) => item.active) ? 1 : 0
          }}
        />
        {bottom.map(renderButton)}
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
              <div key={String(label)} className="flex items-center justify-between rounded-[12px] border border-[#242832] bg-[#12151B] px-3 py-2">
                <span>{label}</span>
                {key}
              </div>
            ))}
          </div>
          <p className="leading-relaxed">
            Instances live in <strong className="text-[#F4F5F7]">%APPDATA%\UnknowLauncher\instances</strong>. Drag an
            instance card onto a group header to move it, and use the Downloads drawer to monitor large transfers.
          </p>
          <div className="flex flex-wrap gap-2">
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
            {activeAccount ? ` · ${activeAccount.username}` : ''}
          </p>
        </div>
      </Modal>
    </aside>
  )
}
