import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import { app } from 'electron'
import { mainLog } from './logger'
import type { LiveApply } from '../shared/types'

/**
 * Launcher side of the in-game bridge.
 *
 * The launcher listens on a random loopback port and hands the game a one-time
 * token at launch. The agent inside the game connects back and must prove the
 * token before any command is accepted. Nothing is ever exposed beyond
 * 127.0.0.1 and the token dies with the process.
 */

interface AgentLaunch {
  jar: string
  port: number
  token: string
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

interface AgentSession {
  instanceId: string
  jar: string
  port: number
  token: string
  server: net.Server
  socket: net.Socket | null
  capabilities: string[]
  handshake: { loader?: string; mcVersion?: string } | null
  nextId: number
  pending: Map<number, PendingRequest>
  ready: Promise<boolean>
  markReady: (ok: boolean) => void
  closed: boolean
}

const sessions = new Map<string, AgentSession>()
const READY_TIMEOUT_MS = 25_000
const REQUEST_TIMEOUT_MS = 15_000

/** The agent jar ships with the app, never inside an instance's mods folder. */
export function agentJarPath(): string | null {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'agent', 'unknow-agent.jar')]
    : [path.join(app.getAppPath(), 'resources', 'agent', 'unknow-agent.jar')]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null
}

export async function openAgentSession(instanceId: string): Promise<AgentLaunch | null> {
  const existing = sessions.get(instanceId)
  if (existing) return { jar: existing.jar, port: existing.port, token: existing.token }

  const jar = agentJarPath()
  if (!jar) {
    mainLog.warn('Live update agent is missing; the game will start without it')
    return null
  }

  const token = crypto.randomBytes(24).toString('hex')
  const server = net.createServer()
  let resolveReady: (ok: boolean) => void = () => undefined
  const ready = new Promise<boolean>((resolve) => {
    resolveReady = resolve
  })
  const session: AgentSession = {
    instanceId,
    jar,
    port: 0,
    token,
    server,
    socket: null,
    capabilities: [],
    handshake: null,
    nextId: 1,
    pending: new Map(),
    ready,
    markReady: resolveReady,
    closed: false
  }

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
  } catch (error) {
    mainLog.warn('Could not open the live update port', error)
    return null
  }

  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    return null
  }
  session.port = address.port
  server.on('connection', (socket) => attach(session, socket))
  server.on('error', (error) => mainLog.warn('Live update port error', error))
  sessions.set(instanceId, session)
  return { jar, port: session.port, token }
}

function attach(session: AgentSession, socket: net.Socket): void {
  if (session.closed) {
    socket.destroy()
    return
  }
  if (session.socket) {
    // Only one game process per instance may hold the bridge.
    socket.destroy()
    return
  }
  socket.setEncoding('utf8')
  socket.setNoDelay(true)
  let buffer = ''
  let authenticated = false

  socket.on('data', (chunk: string) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
      if (!line) continue
      let message: Record<string, unknown>
      try {
        message = JSON.parse(line) as Record<string, unknown>
      } catch {
        continue
      }
      if (!authenticated) {
        if (message.event !== 'hello' || !sameToken(String(message.token ?? ''), session.token)) {
          mainLog.warn('Rejected an unexpected connection on the live update port')
          socket.destroy()
          return
        }
        authenticated = true
        session.socket = socket
        session.handshake = {
          loader: typeof message.loader === 'string' ? message.loader : undefined,
          mcVersion: typeof message.mcVersion === 'string' ? message.mcVersion : undefined
        }
        // Ready only once the agent told us what it can actually do.
        void refreshCapabilities(session).finally(() => session.markReady(true))
        continue
      }
      const id = typeof message.id === 'number' ? message.id : null
      if (id === null) continue
      const waiter = session.pending.get(id)
      if (!waiter) continue
      session.pending.delete(id)
      clearTimeout(waiter.timer)
      if (message.ok) waiter.resolve(message.result)
      else waiter.reject(new Error(String(message.error ?? 'The game rejected the request.')))
    }
  })

  socket.on('error', () => undefined)
  socket.on('close', () => {
    if (session.socket !== socket) return
    session.socket = null
    session.markReady(false)
    for (const [id, waiter] of session.pending) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('The connection to the game closed.'))
      session.pending.delete(id)
    }
  })
}

function sameToken(candidate: string, expected: string): boolean {
  if (candidate.length !== expected.length) return false
  try {
    return crypto.timingSafeEqual(Buffer.from(candidate, 'utf8'), Buffer.from(expected, 'utf8'))
  } catch {
    return false
  }
}

async function refreshCapabilities(session: AgentSession): Promise<void> {
  try {
    const result = (await send(session, 'status', {}, 6000)) as { capabilities?: unknown }
    session.capabilities = Array.isArray(result.capabilities)
      ? result.capabilities.filter((entry): entry is string => typeof entry === 'string')
      : []
  } catch {
    session.capabilities = []
  }
}

function send(session: AgentSession, cmd: string, args: Record<string, unknown>, timeout: number): Promise<unknown> {
  const socket = session.socket
  if (!socket || socket.destroyed) return Promise.reject(new Error('The launcher is not connected to the game yet.'))
  const id = session.nextId++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pending.delete(id)
      reject(new Error('The game did not answer in time.'))
    }, timeout)
    timer.unref?.()
    session.pending.set(id, { resolve, reject, timer })
    socket.write(`${JSON.stringify({ id, cmd, args })}\n`)
  })
}

async function connect(session: AgentSession): Promise<boolean> {
  if (session.socket) return true
  return Promise.race([
    session.ready,
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), READY_TIMEOUT_MS)
      timer.unref?.()
    })
  ])
}

/** Loader capabilities the agent reported, empty when there is no bridge. */
export async function liveCapabilities(instanceId: string): Promise<string[]> {
  const session = sessions.get(instanceId)
  if (!session) return []
  if (!(await connect(session))) return []
  return session.capabilities
}

export async function liveLoadMod(instanceId: string, filePath: string, modId: string): Promise<LiveApply> {
  const session = sessions.get(instanceId)
  if (!session) return { state: 'restart', reason: 'This game was started without the live update agent.' }
  if (!(await connect(session))) {
    return { state: 'restart', reason: 'The launcher could not reach the running game.' }
  }
  try {
    const result = (await send(session, 'load_mod', { path: filePath, modId }, REQUEST_TIMEOUT_MS)) as {
      state?: string
      reason?: string
    }
    return normalize(result, 'The game did not confirm the mod was loaded.')
  } catch (error) {
    return { state: 'restart', reason: error instanceof Error ? error.message : 'The game refused the mod.' }
  }
}

export async function reloadResourcesLive(instanceId: string): Promise<LiveApply> {
  const session = sessions.get(instanceId)
  if (!session) return { state: 'restart', reason: 'This game was started without the live update agent.' }
  if (!(await connect(session))) {
    return { state: 'restart', reason: 'The launcher could not reach the running game.' }
  }
  try {
    const result = (await send(session, 'reload_resources', {}, REQUEST_TIMEOUT_MS)) as {
      state?: string
      reason?: string
    }
    return normalize(result, 'The game did not confirm the resource reload.')
  } catch (error) {
    return { state: 'restart', reason: error instanceof Error ? error.message : 'The reload failed.' }
  }
}

function normalize(result: { state?: string; reason?: string }, fallback: string): LiveApply {
  const state = result.state === 'live' || result.state === 'partial' ? result.state : 'restart'
  return { state, reason: result.reason?.trim() || fallback }
}

/** Detaches the bridge when the game exits; the next launch opens a fresh one. */
export function closeAgentSession(instanceId: string): void {
  const session = sessions.get(instanceId)
  if (!session) return
  session.closed = true
  session.markReady(false)
  session.socket?.destroy()
  session.socket = null
  try {
    session.server.close()
  } catch {
    // already closed
  }
  for (const [id, waiter] of session.pending) {
    clearTimeout(waiter.timer)
    waiter.reject(new Error('The game closed.'))
    session.pending.delete(id)
  }
  sessions.delete(instanceId)
}
