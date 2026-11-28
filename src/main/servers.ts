import net from 'node:net'
import crypto from 'node:crypto'
import { serversStore } from './store'
import type { FeaturedServer, ServerInfo } from '../shared/types'

function writeVarInt(value: number): Buffer {
  const bytes: number[] = []
  let v = value
  do {
    let temp = v & 0x7f
    v >>>= 7
    if (v !== 0) temp |= 0x80
    bytes.push(temp)
  } while (v !== 0)
  return Buffer.from(bytes)
}

function writeString(value: string): Buffer {
  const data = Buffer.from(value, 'utf-8')
  return Buffer.concat([writeVarInt(data.length), data])
}

function readVarInt(buffer: Buffer, offset: number): { value: number; size: number } | null {
  let value = 0
  let position = 0
  let current = 0
  do {
    if (offset + position >= buffer.length) return null
    current = buffer[offset + position]
    value |= (current & 0x7f) << (7 * position)
    position++
    if (position > 5) return null
  } while ((current & 0x80) !== 0)
  return { value, size: position }
}

function flattenMotd(description: unknown): string {
  if (!description) return ''
  if (typeof description === 'string') return description
  if (Array.isArray(description)) return description.map(flattenMotd).join('')
  if (typeof description === 'object') {
    const record = description as { text?: string; extra?: unknown[] }
    return `${record.text ?? ''}${flattenMotd(record.extra ?? [])}`
  }
  return ''
}

export function pingServer(address: string, timeoutMs = 5000): Promise<Partial<ServerInfo>> {
  return new Promise((resolve) => {
    const [hostRaw, portRaw] = address.split(':')
    const host = hostRaw?.trim()
    const port = Number(portRaw ?? 25565)
    if (!host) {
      resolve({ online: false })
      return
    }
    const started = Date.now()
    const socket = new net.Socket()
    let settled = false
    let chunks = Buffer.alloc(0)

    const finish = (result: Partial<ServerInfo>): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(result)
    }

    socket.setTimeout(timeoutMs)
    socket.on('timeout', () => finish({ online: false }))
    socket.on('error', () => finish({ online: false }))
    socket.on('connect', () => {
      const handshakePayload = Buffer.concat([
        writeVarInt(0x00),
        writeVarInt(767),
        writeString(host),
        Buffer.from([(port >> 8) & 0xff, port & 0xff]),
        writeVarInt(1)
      ])
      socket.write(Buffer.concat([writeVarInt(handshakePayload.length), handshakePayload]))
      socket.write(Buffer.from([0x01, 0x00]))
    })

    socket.on('data', (data) => {
      chunks = Buffer.concat([chunks, data])
      const length = readVarInt(chunks, 0)
      if (!length) return
      const total = length.size + length.value
      if (chunks.length < total) return
      let offset = length.size
      const packetId = readVarInt(chunks, offset)
      if (!packetId) return
      offset += packetId.size
      const stringLength = readVarInt(chunks, offset)
      if (!stringLength) return
      offset += stringLength.size
      try {
        const json = JSON.parse(chunks.subarray(offset, offset + stringLength.value).toString('utf-8')) as {
          version?: { name?: string; protocol?: number }
          players?: { online?: number; max?: number }
          description?: unknown
          favicon?: string
        }
        finish({
          online: true,
          ping: Date.now() - started,
          version: json.version?.name,
          players: { online: json.players?.online ?? 0, max: json.players?.max ?? 0 },
          motd: flattenMotd(json.description).replace(/§[0-9a-fklmnor]/gi, '').trim(),
          icon: json.favicon
        })
      } catch {
        finish({ online: false })
      }
    })
  })
}

const pingCache = new Map<string, { at: number; value: Partial<ServerInfo> }>()
const PING_TTL_OK = 60_000
const PING_TTL_FAIL = 15_000

/**
 * Answers for a whole screen at once with a small worker pool. Twenty servers no
 * longer open twenty sockets at the same time, a dead address cannot hold the
 * list for five seconds, and repeated views reuse the last answer.
 */
export async function pingServers(
  addresses: string[],
  timeoutMs = 3000
): Promise<Record<string, Partial<ServerInfo>>> {
  const unique = [...new Set(addresses.map((address) => address.trim()).filter(Boolean))]
  const result: Record<string, Partial<ServerInfo>> = {}
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < unique.length) {
      const address = unique[cursor++]
      const cached = pingCache.get(address)
      const ttl = cached?.value.online ? PING_TTL_OK : PING_TTL_FAIL
      if (cached && Date.now() - cached.at < ttl) {
        result[address] = cached.value
        continue
      }
      const value = await pingServer(address, timeoutMs)
      pingCache.set(address, { at: Date.now(), value })
      result[address] = value
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, unique.length) }, worker))
  return result
}

/** Clears one address so "Refresh" can ask again immediately. */
export function forgetServerPing(address?: string): void {
  if (address) pingCache.delete(address.trim())
  else pingCache.clear()
}

export function listServers(instanceId?: string): ServerInfo[] {
  const all = serversStore.get()
  return instanceId ? all.filter((server) => !server.instanceId || server.instanceId === instanceId) : all
}

export function addServer(input: { name: string; address: string; instanceId?: string }): ServerInfo {
  const server: ServerInfo = {
    id: crypto.randomUUID(),
    name: input.name.trim() || input.address,
    address: input.address.trim(),
    instanceId: input.instanceId
  }
  serversStore.set([...serversStore.get(), server])
  forgetServerPing(server.address)
  return server
}

export function removeServer(id: string): void {
  serversStore.set(serversStore.get().filter((server) => server.id !== id))
}

export function featuredServers(): FeaturedServer[] {
  return [
    {
      id: 'hypixel',
      name: 'Hypixel',
      address: 'mc.hypixel.net',
      description: 'The largest Minecraft server with minigames for every player.',
      version: '1.8 - 1.21',
      category: 'Minigames',
      versions: ['1.8', '1.12', '1.16', '1.20', '1.21']
    },
    {
      id: 'cubecraft',
      name: 'CubeCraft',
      address: 'play.cubecraft.net',
      description: 'Team games, parkour and seasonal events.',
      version: '1.12 - 1.21',
      category: 'Minigames',
      versions: ['1.12', '1.16', '1.20', '1.21']
    },
    {
      id: 'purpleprison',
      name: 'Purple Prison',
      address: 'play.purpleprison.net',
      description: 'Prison, factions and skyblock in one network.',
      version: '1.20+',
      category: 'Prison',
      versions: ['1.20', '1.21']
    },
    {
      id: 'manacube',
      name: 'ManaCube',
      address: 'play.manacube.com',
      description: 'Long-running survival and skyblock network.',
      version: '1.20+',
      category: 'Survival',
      versions: ['1.20', '1.21']
    },
    {
      id: 'wyncraft',
      name: 'Wyncraft',
      address: 'play.wyncraft.net',
      description: 'Friendly SMP and creative community.',
      version: '1.20+',
      category: 'Survival',
      versions: ['1.20', '1.21']
    },
    {
      id: '2b2t',
      name: '2b2t',
      address: 'connect.2b2t.org',
      description: 'The oldest anarchy server in Minecraft.',
      version: '1.20+',
      category: 'Anarchy',
      versions: ['1.20', '1.21']
    },
    {
      id: 'gommehd',
      name: 'GommeHD.net',
      address: 'gommehd.net',
      description: 'German minigame network with BedWars, Survival Games and more.',
      version: '1.8 - 1.21',
      category: 'Minigames',
      versions: ['1.8', '1.16', '1.20', '1.21']
    },
    {
      id: 'pvplegacy',
      name: 'PvP Legacy',
      address: 'play.pvplegacy.net',
      description: 'Classic 1.8 PvP duels with modern client support.',
      version: '1.8 - 1.21',
      category: 'PvP',
      versions: ['1.8', '1.12', '1.16', '1.20', '1.21']
    },
    {
      id: 'thearchon',
      name: 'The Archon',
      address: 'thearchon.net',
      description: 'Team minigames and seasonal events.',
      version: '1.20+',
      category: 'Minigames',
      versions: ['1.20', '1.21']
    },
    {
      id: 'originrealms',
      name: 'Origin Realms',
      address: 'play.originrealms.com',
      description: 'Custom survival world with RPG progression.',
      version: '1.20+',
      category: 'Survival',
      versions: ['1.20', '1.21']
    },
    {
      id: 'skyblock',
      name: 'SkyBlock.net',
      address: 'skyblock.net',
      description: 'Long-running skyblock island progression.',
      version: '1.20+',
      category: 'Skyblock',
      versions: ['1.20', '1.21']
    }
  ]
}

export function featuredCategories(): string[] {
  return [...new Set(featuredServers().map((server) => server.category).filter((value): value is string => Boolean(value)))].sort()
}
