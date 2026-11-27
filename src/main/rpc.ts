import net from 'node:net'
import { mainLog } from './logger'

interface RpcActivity {
  details?: string
  state?: string
  startTimestamp?: number
}

const OP_HANDSHAKE = 0
const OP_FRAME = 1

class DiscordRpc {
  private socket: net.Socket | null = null
  private activity: RpcActivity | null = null
  private connected = false
  private connecting = false
  private retryTimer: NodeJS.Timeout | null = null

  private clientId(): string | null {
    const id = process.env.DISCORD_CLIENT_ID?.trim()
    return id || null
  }

  private frame(op: number, payload: unknown): Buffer {
    const json = Buffer.from(JSON.stringify(payload), 'utf-8')
    const header = Buffer.alloc(8)
    header.writeUInt32LE(op, 0)
    header.writeUInt32LE(json.length, 4)
    return Buffer.concat([header, json])
  }

  private tryPipe(index: number): boolean {
    if (process.platform === 'win32') {
      return this.connect(`\\\\?\\pipe\\discord-ipc-${index}`)
    }
    const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp'
    return this.connect(`${base}/discord-ipc-${index}`)
  }

  private connect(pipePath: string): boolean {
    try {
      const socket = net.createConnection(pipePath)
      socket.on('connect', () => {
        this.socket = socket
        this.connected = true
        this.connecting = false
        socket.write(this.frame(OP_HANDSHAKE, { v: 1, client_id: this.clientId() }))
        this.flush()
      })
      socket.on('error', () => {
        this.connected = false
        this.connecting = false
      })
      socket.on('close', () => {
        this.connected = false
        this.socket = null
        if (this.activity) this.scheduleRetry()
      })
      return true
    } catch {
      return false
    }
  }

  private ensureConnection(): void {
    if (this.connected || this.connecting || !this.clientId()) return
    this.connecting = true
    for (let index = 0; index < 10; index++) {
      if (this.tryPipe(index)) return
    }
    this.connecting = false
  }

  private flush(): void {
    if (!this.socket || !this.connected || !this.activity) return
    const payload = {
      cmd: 'SET_ACTIVITY',
      args: {
        pid: process.pid,
        activity: {
          details: this.activity.details?.slice(0, 128),
          state: this.activity.state?.slice(0, 128),
          timestamps: this.activity.startTimestamp ? { start: this.activity.startTimestamp } : undefined,
          assets: { large_image: 'logo', large_text: 'Unknow Launcher' },
          instance: false
        }
      },
      nonce: `${Date.now()}`
    }
    try {
      this.socket.write(this.frame(OP_FRAME, payload))
    } catch (error) {
      mainLog.warn('Discord RPC write failed', error)
    }
  }

  setActivity(activity: RpcActivity | null): void {
    this.activity = activity
    if (!activity) {
      if (this.socket && this.connected) {
        try {
          this.socket.write(
            this.frame(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: `${Date.now()}` })
          )
        } catch {
          // ignore
        }
      }
      return
    }
    this.ensureConnection()
    this.flush()
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (this.activity) {
        this.ensureConnection()
        this.flush()
      }
    }, 20000)
  }

  shutdown(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.socket?.destroy()
    this.socket = null
  }
}

export const discordRpc = new DiscordRpc()
