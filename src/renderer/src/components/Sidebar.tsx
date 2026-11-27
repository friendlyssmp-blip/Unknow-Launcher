import { useState } from 'react'
import {
  Boxes,
  CircleHelp,
  Crown,
  Download,
  Home,
  MessageCircle,
  Plus,
  Settings,
  Sparkles
} from 'lucide-react'
import { useApp } from '../store'
import { cn, skinHead } from '../lib/utils'
import { Modal, Button, Kbd, Badge } from './ui'

function NavButton({
  label,
  active,
  onClick,
  children,
  badge
}: {
  label: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
  badge?: number
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      className={cn(
        'group relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[9.5px] font-medium transition-colors',
        active ? 'bg-white/[0.06] text-white' : 'text-neutral-500 hover:bg-white/[0.04] hover:text-neutral-200'
      )}
      title={label}
    >
      {active && <span className="absolute left-0 top-2 h-6 w-[2px] rounded-r bg-accent" />}
      <span className={cn('relative', active ? 'text-accent' : 'text-neutral-400 group-hover:text-neutral-200')}>
        {children}
        {badge !== undefined && badge > 0 && (
          <span className="absolute -right-2 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-0.5 text-[8px] font-bold text-white">
            {badge > 99 ? '99' : badge}
          </span>
        )}
      </span>
      <span className="truncate">{label}</span>
    </button>
  )
}

export function Sidebar({ onCreate }: { onCreate: () => void }): React.JSX.Element {
  const { route, navigate, activeAccount, downloads, update, toggleDownloads, instances } = useApp()
  const [helpOpen, setHelpOpen] = useState(false)
  const [supportOpen, setSupportOpen] = useState(false)

  const activeDownloads = downloads.filter((task) => task.state === 'downloading' || task.state === 'queued').length
  const page = route.page
  const updateBadge = update.status === 'available' || update.status === 'downloaded'

  return (
    <aside className="relative z-30 flex w-[78px] shrink-0 flex-col items-center border-r border-white/5 bg-ink-850 py-2">
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl border border-accent/25 bg-gradient-to-br from-accent/25 to-accent/5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
        <Boxes size={18} className="text-accent" />
      </div>

      <div className="flex w-full flex-1 flex-col gap-0.5 px-2">
        <NavButton label="Home" active={page === 'home'} onClick={() => navigate({ page: 'home' })}>
          <Home size={18} />
        </NavButton>
        <NavButton
          label="Instances"
          active={page === 'instances' || page === 'instance'}
          onClick={() => navigate({ page: 'instances' })}
        >
          <Boxes size={18} />
        </NavButton>
        <button
          onClick={onCreate}
          className="mt-1 flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[9.5px] font-medium text-neutral-500 transition-colors hover:bg-white/[0.04] hover:text-white"
          title="Create instance"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-white shadow-[0_4px_14px_-4px_rgb(var(--accent)/0.8)]">
            <Plus size={15} />
          </span>
          <span>Create</span>
        </button>

        <div className="mt-2 flex flex-col gap-0.5 border-t border-white/5 pt-2">
          <NavButton label="Discover" active={page === 'discover'} onClick={() => navigate({ page: 'discover' })}>
            <Sparkles size={17} />
          </NavButton>
          <NavButton label="Browse" active={page === 'browse'} onClick={() => navigate({ page: 'browse' })}>
            <Download size={17} />
          </NavButton>
        </div>
      </div>

      <div className="flex w-full flex-col items-center gap-0.5 border-t border-white/5 px-2 pt-2">
        {updateBadge && (
          <button
            onClick={() => navigate({ page: 'settings', section: 'updates' })}
            className="mb-1 flex w-full flex-col items-center gap-0.5 rounded-lg bg-accent-soft py-1.5 text-[8.5px] font-semibold text-accent"
            title="Update available"
          >
            <Sparkles size={13} />
            Update
          </button>
        )}
        <button
          onClick={() => setSupportOpen(true)}
          className="flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[9px] text-amber-400/80 transition-colors hover:bg-amber-400/5 hover:text-amber-300"
          title="Supporter"
        >
          <Crown size={16} />
          <span>Supporter</span>
        </button>
        <button
          onClick={() => navigate({ page: 'settings', section: 'accounts' })}
          className="flex w-full flex-col items-center gap-1 rounded-xl py-1.5 text-[9px] text-neutral-500 transition-colors hover:text-white"
          title={activeAccount?.username ?? 'Account'}
        >
          {skinHead(activeAccount?.uuid, 36) ? (
            <img
              src={skinHead(activeAccount?.uuid, 36)}
              alt={activeAccount?.username ?? 'Account'}
              className="h-7 w-7 rounded-md border border-white/10 bg-ink-700 object-cover"
            />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-ink-700 text-[10px] font-bold text-neutral-300">
              {activeAccount?.username?.slice(0, 2).toUpperCase() ?? '?'}
            </span>
          )}
          <span className="max-w-full truncate">{activeAccount?.username ?? 'Account'}</span>
        </button>
        <button
          onClick={() => void window.api.app.openExternal('https://discord.gg/minecraft')}
          className="flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[9px] text-neutral-500 transition-colors hover:text-[#8b9eff]"
          title="Community Discord"
        >
          <MessageCircle size={15} />
          <span>Discord</span>
        </button>
        <button
          onClick={() => toggleDownloads(true)}
          className="relative flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[9px] text-neutral-500 transition-colors hover:text-white"
          title="Downloads"
        >
          <Download size={15} />
          {activeDownloads > 0 && (
            <span className="absolute right-3 top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 text-[8px] font-bold text-white">
              {activeDownloads}
            </span>
          )}
          <span>Downloads</span>
        </button>
        <button
          onClick={() => setHelpOpen(true)}
          className="flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[9px] text-neutral-500 transition-colors hover:text-white"
          title="Help"
        >
          <CircleHelp size={15} />
          <span>Help</span>
        </button>
        <button
          onClick={() => navigate({ page: 'settings' })}
          className={cn(
            'flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[9px] transition-colors',
            page === 'settings' ? 'text-accent' : 'text-neutral-500 hover:text-white'
          )}
          title="Settings"
        >
          <Settings size={15} />
          <span>Settings</span>
        </button>
      </div>

      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Help & shortcuts" subtitle="Everything you need to get around.">
        <div className="space-y-4 text-xs text-neutral-400">
          <div className="grid grid-cols-2 gap-2">
            {[
              ['Open command palette', <Kbd key="k">Ctrl</Kbd>],
              ['Global search', <Kbd key="s">Ctrl K</Kbd>],
              ['Go back', <Kbd key="b">Alt ←</Kbd>],
              ['Go forward', <Kbd key="f">Alt →</Kbd>],
              ['Close dialogs', <Kbd key="e">Esc</Kbd>],
              ['Refresh page data', <Kbd key="r">F5</Kbd>]
            ].map(([label, key]) => (
              <div key={String(label)} className="flex items-center justify-between rounded-lg border border-white/5 bg-ink-800 px-3 py-2">
                <span>{label}</span>
                {key}
              </div>
            ))}
          </div>
          <p className="leading-relaxed">
            Instances live in <strong className="text-neutral-200">%APPDATA%\UnknowLauncher\instances</strong>. Use the
            Repair action if a game version fails to validate, and the Downloads drawer to monitor large downloads.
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
          <p className="text-[11px] text-neutral-600">
            {instances.length} instances · {activeDownloads} active downloads ·{' '}
            {window.api ? 'launcher online' : 'launcher offline'}
          </p>
        </div>
      </Modal>

      <Modal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        title="Support Unknow Launcher"
        subtitle="No ads. No trackers. Just a fast launcher."
        size="sm"
      >
        <div className="space-y-3 text-xs leading-relaxed text-neutral-400">
          <div className="flex items-center gap-2">
            <Badge color="accent">Free forever</Badge>
            <Badge color="green">No ads</Badge>
          </div>
          <p>
            Unknow Launcher is an open-source project. You can support development by starring the repository, sharing it
            with friends, or sponsoring the maintainers.
          </p>
          <div className="rounded-lg border border-white/5 bg-ink-800 p-3">
            <p className="text-neutral-300">Supporter benefits</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-neutral-500">
              <li>A warm feeling and our gratitude</li>
              <li>Early access builds from the GitHub releases page</li>
              <li>Your name in the project credits</li>
            </ul>
          </div>
          <Button
            variant="primary"
            className="w-full"
            onClick={() => void window.api.app.openExternal('https://github.com/friendlyssmp-blip/Unknow-Launcher')}
          >
            <Crown size={14} /> Visit the project
          </Button>
        </div>
      </Modal>
    </aside>
  )
}
