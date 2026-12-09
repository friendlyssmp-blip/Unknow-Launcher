import net from 'node:net'
import dns from 'node:dns/promises'
import type { ServerInfo } from '../shared/types'

/**
 * One server, one socket, one answer. Nothing here touches the store, so a
 * slow or dead server can never hold the list: the caller runs these with a
 * small pool and every address settles on its own.
 */

export type ServerState = 'online' | 'offline' | 'timeout' | 'unknown'

export interface PingResult extends Partial<ServerInfo> {
  online: boolean
  state: ServerState
  checkedAt: number
  /** Address actually dialled, after the SRV record when there is one. */
  resolved?: string
}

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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ])
}

/**
 * Minecraft clients ask `_minecraft._tcp.<host>` first; without it, servers
 * hosted behind a proxy on a non-default port look offline.
 */
export async function resolveServerAddress(
  address: string
): Promise<{ host: string; port: number; srv: boolean }> {
  const [hostRaw, portRaw] = address.trim().split(':')
  const host = hostRaw?.trim() ?? ''
  const explicitPort = Number(portRaw)
  if (!host) return { host: '', port: 25565, srv: false }
  if (Number.isFinite(explicitPort) && explicitPort > 0) {
    return { host, port: explicitPort, srv: false }
  }
  try {
    const records = await withTimeout(dns.resolveSrv(`_minecraft._tcp.${host}`), 2500)
    const best = [...records].sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0]
    if (best?.name) {
      return { host: best.name.replace(/\.$/, ''), port: best.port || 25565, srv: true }
    }
  } catch {
    // No SRV record is the normal case, not an error.
  }
  return { host, port: 25565, srv: false }
}

function attempt(
  host: string,
  port: number,
  timeoutMs: number,
  family: 0 | 4
): Promise<{ result?: Partial<ServerInfo>; state: ServerState }> {
  return new Promise((resolve) => {
    const started = Date.now()
    const socket = new net.Socket()
    let settled = false
    let chunks = Buffer.alloc(0)
    let timedOut = false

    const finish = (result: Partial<ServerInfo> | undefined, state: ServerState): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve({ result, state })
    }

    socket.setTimeout(timeoutMs)
    socket.on('timeout', () => {
      timedOut = true
      finish(undefined, 'timeout')
    })
    socket.on('error', () => finish(undefined, timedOut ? 'timeout' : 'offline'))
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
        finish(
          {
            online: true,
            ping: Date.now() - started,
            version: json.version?.name,
            players: { online: json.players?.online ?? 0, max: json.players?.max ?? 0 },
            motd: flattenMotd(json.description).replace(/§[0-9a-fklmnor]/gi, '').trim(),
            icon: json.favicon
          },
          'online'
        )
      } catch {
        finish(undefined, 'offline')
      }
    })
    socket.connect({ host, port, family })
  })
}

/**
 * Pings one address. A timeout is retried once after a short pause; a refused
 * connection is final, so a dead server does not double the wait.
 */
export async function pingServer(address: string, timeoutMs = 4000): Promise<PingResult> {
  const checkedAt = Date.now()
  const resolved = await resolveServerAddress(address)
  if (!resolved.host) return { online: false, state: 'unknown', checkedAt }
  const dial = `${resolved.host}:${resolved.port}`
  let answer = await attempt(resolved.host, resolved.port, timeoutMs, 0)
  if (answer.state === 'timeout') {
    await new Promise((resolve) => setTimeout(resolve, 400))
    answer = await attempt(resolved.host, resolved.port, timeoutMs, 0)
  }
  // A broken IPv6 route answers ENETUNREACH; IPv4 is still worth one try.
  if (answer.state === 'offline') {
    const v4 = await attempt(resolved.host, resolved.port, timeoutMs, 4)
    if (v4.state === 'online') answer = v4
  }
  return {
    ...(answer.result ?? {}),
    online: answer.state === 'online',
    state: answer.state,
    checkedAt,
    resolved: dial
  }
}
