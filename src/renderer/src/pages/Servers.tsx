import { useEffect, useMemo, useState } from 'react'
import { Activity, Globe2, Plus, RefreshCw, Search, Server, Trash2, Users, Wifi, WifiOff } from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, EmptyState, Field, IconButton, Modal, Select, Skeleton, TextInput } from '../components/ui'
import { TaskProgress } from '../components/Progress'
import { cn } from '../lib/utils'
import type { FeaturedServer, ServerInfo } from '@shared/types'

type PingState = {
  online?: boolean
  state?: 'online' | 'offline' | 'timeout' | 'unknown'
  checkedAt?: number
  players?: { online: number; max: number }
  motd?: string
  ping?: number
  version?: string
  icon?: string
}

/** "updated 2 min ago": the cached answer is shown while the new one arrives. */
function updatedAgo(at?: number): string | null {
  if (!at) return null
  const minutes = Math.floor((Date.now() - at) / 60000)
  if (minutes < 1) return 'updated just now'
  if (minutes < 60) return `updated ${minutes} min ago`
  return `updated ${Math.floor(minutes / 60)} h ago`
}

/**
 * Server favicon with graceful fallbacks. The ping favicon is preferred, then a
 * public icon resolver, and finally a neutral glyph so a missing icon never
 * leaves a broken image or shifts the card layout.
 */
function ServerIcon({ address, icon, className }: { address: string; icon?: string; className?: string }): React.JSX.Element {
  const host = address.split(':')[0]?.trim() ?? ''
  const candidates = [icon, host ? `https://api.mcsrvstat.us/icon/${encodeURIComponent(host)}` : undefined].filter(
    (value): value is string => Boolean(value)
  )
  const [attempt, setAttempt] = useState(0)
  const src = candidates[attempt]
  // Servers without a favicon get their initial over a hue derived from the
  // address, so every card has a stable identity instead of an empty box.
  const letter = (host.replace(/^www\./i, '').split('.')[0] || '?').slice(0, 1).toUpperCase()
  let hash = 0
  for (const char of address) hash = (hash * 31 + char.charCodeAt(0)) % 360

  useEffect(() => {
    setAttempt(0)
  }, [icon, address])

  return (
    <div className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-ink-750', className)}>
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setAttempt((current) => current + 1)}
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center font-display text-[15px] font-semibold text-white/80"
          style={{ background: `hsl(${hash} 42% 24%)` }}
          aria-hidden
        >
          {letter}
        </span>
      )}
    </div>
  )
}

export function ServersPage(): React.JSX.Element {
  const instances = useApp((state) => state.instances)

  const toast = useApp((state) => state.toast)

  const refreshInstances = useApp((state) => state.refreshInstances)
  const [servers, setServers] = useState<ServerInfo[]>([])
  const [featured, setFeatured] = useState<FeaturedServer[]>([])
  const [pings, setPings] = useState<Record<string, PingState>>({})
  const [loading, setLoading] = useState(true)
  const [addOpen, setAddOpen] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [instanceId, setInstanceId] = useState<string>('')
  const [joinTarget, setJoinTarget] = useState<{ name: string; address: string } | null>(null)
  const [joinInstance, setJoinInstance] = useState<string>('')
  const [joining, setJoining] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [versionFilter, setVersionFilter] = useState('all')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [pingProgress, setPingProgress] = useState<{ done: number; total: number } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    setLoadError(null)
    try {
      const [saved, featuredList] = await Promise.all([window.api.servers.list(), window.api.servers.featured()])
      setServers(saved)
      setFeatured(featuredList)
      void pingAll(saved, featuredList)
    } catch (failure) {
      // Without this the skeleton stayed on screen forever: the rejection left
      // loading at true and no retry was possible.
      setLoadError(failure instanceof Error ? failure.message : 'Could not load your servers')
    } finally {
      setLoading(false)
    }
  }

  const pingAll = async (saved = servers, featuredList = featured): Promise<void> => {
    const addresses = [...new Set([...saved.map((server) => server.address), ...featuredList.map((server) => server.address)])]
    if (!addresses.length) return
    // Four at a time, six chunks: the main process caps concurrency too, but
    // the UI needs a counter, and a cached answer returns instantly.
    setPingProgress({ done: 0, total: addresses.length })
    try {
      for (let index = 0; index < addresses.length; index += 6) {
        const chunk = addresses.slice(index, index + 6)
        const answers = await window.api.servers.pingMany(chunk)
        setPings((current) => ({ ...current, ...(answers as Record<string, PingState>) }))
        setPingProgress({ done: Math.min(addresses.length, index + chunk.length), total: addresses.length })
      }
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not reach the server list right now')
    } finally {
      setPingProgress(null)
    }
  }

  useEffect(() => {
    void load()
    window.api.servers.featured().then((list) => setFeatured(list)).catch(() => undefined)
  }, [])

  useEffect(() => {
    setJoinInstance(instances[0]?.id ?? '')
  }, [instances, joinTarget])

  const addServer = async (): Promise<void> => {
    if (!name.trim() || !address.trim()) {
      toast('error', 'Enter a name and address')
      return
    }
    const server = await window.api.servers.add({ name: name.trim(), address: address.trim(), instanceId: instanceId || undefined })
    setServers((current) => [...current, server])
    setAddOpen(false)
    setName('')
    setAddress('')
    setInstanceId('')
    toast('success', 'Server saved')
    const result = await window.api.servers.ping(server.address)
    setPings((current) => ({ ...current, [server.address]: result as PingState }))
  }

  const remove = async (id: string): Promise<void> => {
    await window.api.servers.remove(id)
    setServers((current) => current.filter((server) => server.id !== id))
  }

  const join = async (): Promise<void> => {
    if (!joinTarget) return
    const target = instances.find((entry) => entry.id === joinInstance)
    if (!target) {
      toast('error', 'Create an instance first.')
      return
    }
    setJoining(true)
    try {
      await window.api.instances.update(target.id, { settings: { autoJoin: joinTarget.address } })
      await window.api.instances.play(target.id)
      await refreshInstances()
      toast('success', `Launching ${target.name} and joining ${joinTarget.name}`)
      setJoinTarget(null)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not launch the game')
    } finally {
      setJoining(false)
    }
  }

  const addFeatured = async (server: FeaturedServer): Promise<void> => {
    setSavingId(server.id)
    try {
      const saved = await window.api.servers.add({ name: server.name, address: server.address })
      setServers((current) => [...current, saved])
      toast('success', `${server.name} added to your servers`)
      const result = await window.api.servers.ping(saved.address)
      setPings((current) => ({ ...current, [saved.address]: result as PingState }))
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not add this server')
    } finally {
      setSavingId(null)
    }
  }

  const categories = useMemo(
    () => [...new Set(featured.map((server) => server.category).filter((value): value is string => Boolean(value)))].sort(),
    [featured]
  )

  const versionOptions = useMemo(
    () =>
      [...new Set(featured.flatMap((server) => server.versions ?? []))].sort(
        (a, b) => Number.parseFloat(a) - Number.parseFloat(b)
      ),
    [featured]
  )

  const visibleFeatured = useMemo(() => {
    const term = query.trim().toLowerCase()
    return featured.filter((server) => {
      if (category !== 'all' && server.category !== category) return false
      if (versionFilter !== 'all' && !(server.versions ?? []).includes(versionFilter)) return false
      if (!term) return true
      return `${server.name} ${server.address} ${server.description} ${server.category ?? ''}`
        .toLowerCase()
        .includes(term)
    })
  }, [featured, query, category, versionFilter])

  const renderCard = (server: { id: string; name: string; address: string }, saved: boolean, instanceName?: string): React.JSX.Element => {
    const ping = pings[server.address]
    const online = ping?.online
    return (
      <div key={server.id} className="flex items-center gap-3 rounded-xl border border-white/5 bg-ink-800 p-3">
        <div className="relative shrink-0">
          <ServerIcon address={server.address} icon={ping?.icon} className="h-12 w-12" />
          <span
            className={cn(
              'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-ink-800',
              online === true ? 'bg-emerald-500' : online === false ? 'bg-red-500' : 'bg-neutral-600'
            )}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[12.5px] font-semibold text-neutral-100">{server.name}</p>
            {instanceName && <Badge color="blue">{instanceName}</Badge>}
            {ping?.ping !== undefined && <Badge color={ping.ping < 80 ? 'green' : ping.ping < 180 ? 'yellow' : 'red'}>{ping.ping}ms</Badge>}
          </div>
          <p className="truncate text-[10.5px] text-neutral-500">{server.address}</p>
          <p className="truncate text-[10px] text-neutral-600">
            {online === undefined
              ? 'Checking status…'
              : online
                ? ping?.motd || 'Online'
                : ping?.state === 'timeout'
                  ? 'Timed out'
                  : 'Offline'}
            {updatedAgo(ping?.checkedAt) && (
              <span className="ml-1.5 text-[9px] text-neutral-600">{updatedAgo(ping?.checkedAt)}</span>
            )}
          </p>
        </div>
        <div className="hidden items-center gap-3 text-[10px] text-neutral-500 sm:flex">
          {ping?.players && (
            <span className="flex items-center gap-1"><Users size={10} /> {ping.players.online}/{ping.players.max}</span>
          )}
          {ping?.version && <span className="max-w-[100px] truncate">{ping.version}</span>}
        </div>
        <Button size="xs" variant="primary" onClick={() => setJoinTarget(server)}><Wifi size={11} /> Join</Button>
        {saved && (
          <IconButton onClick={() => void remove(server.id)} className="hover:text-red-400" title="Remove server">
            <Trash2 size={13} />
          </IconButton>
        )}
      </div>
    )
  }

  return (
    <div className="px-6 py-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-white">
            <Server size={19} className="text-accent" /> Servers
          </h1>
          <p className="mt-0.5 text-xs text-neutral-500">Save servers per instance and launch straight into them.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void pingAll()} disabled={Boolean(pingProgress)}>
            <RefreshCw size={12} className={pingProgress ? 'animate-spin' : ''} /> Refresh status
          </Button>
          <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}><Plus size={13} /> Add server</Button>
        </div>
      </div>

      <section className="mb-7">
        <h2 className="mb-3 text-[13px] font-semibold text-neutral-200">Your servers</h2>
        {loadError ? (
          <EmptyState
            icon={<WifiOff size={24} />}
            title="Could not load your servers"
            description={loadError}
            action={<Button variant="secondary" size="sm" onClick={() => void load()}><RefreshCw size={12} /> Retry</Button>}
          />
        ) : loading ? (
          <div className="space-y-2">{Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-[76px]" />)}</div>
        ) : servers.length === 0 ? (
          <EmptyState
            icon={<Globe2 size={24} />}
            title="No saved servers"
            description="Add the servers you play on to see live status and join with one click."
            action={<Button variant="primary" size="sm" onClick={() => setAddOpen(true)}><Plus size={12} /> Add your first server</Button>}
          />
        ) : (
          <div className="space-y-2">
            {servers.map((server) =>
              renderCard(server, true, instances.find((instance) => instance.id === server.instanceId)?.name)
            )}
          </div>
        )}
      </section>

      <section>
        {pingProgress && (
          <TaskProgress
            className="mb-3"
            label="Checking servers"
            current={pingProgress.done}
            total={pingProgress.total}
            compact
          />
        )}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-neutral-200">
            <Activity size={13} className="text-accent" /> Explore servers
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <Search size={11} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search servers..."
                className="h-8 w-[176px] rounded-lg border border-white/5 bg-ink-800 pl-7 pr-2 text-[11px] text-neutral-200 placeholder:text-neutral-600 focus:border-accent/50"
              />
            </div>
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-8 w-[132px] text-[11px]"
              aria-label="Server category"
            >
              <option value="all">All categories</option>
              {categories.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </Select>
            <Select
              value={versionFilter}
              onChange={(event) => setVersionFilter(event.target.value)}
              className="h-8 w-[124px] text-[11px]"
              aria-label="Server version"
            >
              <option value="all">All versions</option>
              {versionOptions.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </Select>
            <button
              onClick={() =>
                void window.api.servers.featured().then((list) => {
                  setFeatured(list)
                  return pingAll(servers, list)
                })
              }
              className="text-[10.5px] text-neutral-500 hover:text-accent"
            >
              Update status
            </button>
          </div>
        </div>
        {visibleFeatured.length === 0 && (
          <p className="rounded-xl border border-white/5 bg-ink-800 p-4 text-center text-[11px] text-neutral-500">
            No servers match these filters.
          </p>
        )}
        <div className="grid gap-2 md:grid-cols-2">
          {visibleFeatured.map((server) => (
            <div key={server.id} className="rounded-xl border border-white/5 bg-ink-800 p-3">
              <div className="flex items-start gap-2.5">
                <ServerIcon address={server.address} icon={pings[server.address]?.icon} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[12px] font-semibold text-neutral-100">{server.name}</p>
                    {pings[server.address]?.online === true ? (
                      <Wifi size={11} className="text-emerald-400" />
                    ) : pings[server.address]?.online === false ? (
                      <WifiOff size={11} className="text-red-400/70" />
                    ) : (
                      <span className="text-[9px] text-neutral-600">checking</span>
                    )}
                  </div>
                  <p className="text-[10px] text-neutral-600">{server.address}</p>
                  <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-neutral-500">
                    {pings[server.address]?.motd || server.description}
                  </p>
                  {(pings[server.address]?.players || pings[server.address]?.version) && (
                    <p className="mt-1 flex items-center gap-2 text-[9.5px] text-neutral-600">
                      {pings[server.address]?.players && (
                        <span className="flex items-center gap-1">
                          <Users size={9} /> {pings[server.address]!.players!.online}/{pings[server.address]!.players!.max}
                        </span>
                      )}
                      {pings[server.address]?.version && <span className="truncate">{pings[server.address]!.version}</span>}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <Button size="xs" variant="secondary" onClick={() => setJoinTarget(server)}>Join</Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => void addFeatured(server)}
                    disabled={savingId === server.id}
                  >
                    {savingId === server.id ? <RefreshCw size={10} className="animate-spin" /> : <Plus size={10} />} Add
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add server" size="sm">
        <div className="space-y-3">
          <Field label="Server name">
            <TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="My SMP" autoFocus />
          </Field>
          <Field label="Address" hint="hostname or hostname:port">
            <TextInput value={address} onChange={(event) => setAddress(event.target.value)} placeholder="play.example.net" />
          </Field>
          <Field label="Link to instance (optional)">
            <Select value={instanceId} onChange={(event) => setInstanceId(event.target.value)}>
              <option value="">All instances</option>
              {instances.map((instance) => <option key={instance.id} value={instance.id}>{instance.name}</option>)}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void addServer()}>Save server</Button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(joinTarget)} onClose={() => setJoinTarget(null)} title={`Join ${joinTarget?.name ?? ''}`} size="sm">
        <div className="space-y-4">
          <p className="text-xs text-neutral-400">
            Choose the instance to launch. The server is configured as an auto-join target for this launch.
          </p>
          <Field label="Instance">
            <Select value={joinInstance} onChange={(event) => setJoinInstance(event.target.value)}>
              {instances.length === 0 && <option value="">No instances</option>}
              {instances.map((instance) => (
                <option key={instance.id} value={instance.id}>
                  {instance.name} · {instance.mcVersion} {instance.loader}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setJoinTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void join()} disabled={joining || !joinInstance}>
              {joining ? <RefreshCw size={13} className="animate-spin" /> : <Wifi size={13} />} Launch & join
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
