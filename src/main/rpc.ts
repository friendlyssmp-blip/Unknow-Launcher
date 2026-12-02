import fs from 'node:fs'
import path from 'node:path'
import { Client, type SetActivity } from '@xhayper/discord-rpc'
import type { AppSettings, Loader, RpcStatus } from '@shared/types'
import { DATA_DIR } from './paths'
import { mainLog } from './logger'
import { settingsStore } from './store'

/**
 * Discord Rich Presence for the main process.
 *
 * `@xhayper/discord-rpc` talks to the local Discord client over its named pipe,
 * so nothing leaves the PC except what Discord itself puts on the profile. The
 * launcher keeps one state (what the window shows, what the game is doing, what
 * a task is downloading) and a single timer turns it into at most one activity
 * update every 15 seconds: Discord drops faster sends and they cost frames.
 *
 * Privacy: the activity carries a section label, an instance name, the
 * Minecraft version and the loader. Never a path, an account, a token, a
 * username of the player, a server address or a list of mods.
 */

/** Public application id of the launcher; an override can replace it. */
const DEFAULT_CLIENT_ID = '1577789853297414256'
const REPO_URL = 'https://github.com/friendlyssmp-blip/Unknow-Launcher'
/** Discord ignores updates quicker than this, so the last state waits its turn. */
const SEND_INTERVAL_MS = 15_000
const CONNECT_TIMEOUT_MS = 8_000
/** Discord closed at startup is normal: wait, then try less and less often. */
const RETRY_DELAYS = [30_000, 60_000, 120_000, 300_000]

const LOADER_LABEL: Record<Loader, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  // The legacy flavour reads as Fabric on the profile; nobody needs the split.
  legacyfabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt'
}

/** Art asset keys; a key Discord does not know is replaced by the app logo. */
const LOADER_ASSET: Record<Loader, string> = {
  vanilla: 'vanilla',
  fabric: 'fabric',
  legacyfabric: 'fabric',
  forge: 'forge',
  neoforge: 'neoforge',
  quilt: 'quilt'
}

const SECTION_LABEL: Record<string, string> = {
  home: 'Home',
  instances: 'Instances',
  instance: 'Instances',
  discover: 'Discover',
  browse: 'Browse',
  servers: 'Servers',
  skins: 'Skins',
  downloads: 'Downloads',
  settings: 'Settings'
}

export interface PresenceGame {
  name: string
  mcVersion: string
  loader: Loader
  startedAt: number
}

interface PresenceProgress {
  label: string
  done: number
  total: number
}

/** The section a route maps to, or the route itself when it is unknown. */
export function presenceSection(route: string): string {
  return SECTION_LABEL[route] ?? 'Home'
}

class DiscordPresence {
  private client: Client | null = null
  private connectedAs: string | null = null
  private enabled = false
  private stopped = true
  private section = 'Home'
  private game: PresenceGame | null = null
  private progress: PresenceProgress | null = null
  private launching: string | null = null
  private sendTimer: NodeJS.Timeout | null = null
  private retryTimer: NodeJS.Timeout | null = null
  private retryIndex = 0
  private lastSentAt = 0
  private lastPayload = ''
  /** False while the last state never reached Discord, so `ready` resends once. */
  private delivered = false
  /** One send at a time, so a burst can never overtake the 15 s rule. */
  private sending = false

  /** `DISCORD_CLIENT_ID`, then `discord-client.json`, then the built-in id. */
  private clientId(): string {
    const fromEnv = process.env.DISCORD_CLIENT_ID?.trim()
    if (fromEnv && /^\d{17,20}$/.test(fromEnv)) return fromEnv
    try {
      const file = path.join(DATA_DIR, 'discord-client.json')
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as { clientId?: unknown }
        const value = typeof parsed.clientId === 'string' ? parsed.clientId.trim() : ''
        if (/^\d{17,20}$/.test(value)) return value
      }
    } catch {
      mainLog.warn('Could not read discord-client.json; using the built-in application id')
    }
    return DEFAULT_CLIENT_ID
  }

  /** Reads the settings: off means disconnected and no timers at all. */
  refresh(): void {
    const settings = settingsStore.get()
    if (!settings.discordRpc) {
      this.stop('turned off in settings')
      return
    }
    this.enabled = true
    this.stopped = false
    this.schedule()
  }

  start(section = 'Home'): void {
    this.section = section
    this.refresh()
  }

  /** A route change in the renderer; ignored while a game is on screen. */
  setSection(route: string): void {
    const section = presenceSection(route)
    if (section === this.section && !this.game) return
    this.section = section
    this.schedule()
  }

  setLaunching(name: string | null): void {
    this.launching = name
    if (name) {
      this.game = null
      this.progress = null
    }
    this.schedule()
  }

  /** The game is running: the presence shows it with a timer, if allowed. */
  setGame(game: PresenceGame | null): void {
    this.game = game
    if (game) {
      this.launching = null
      this.progress = null
    } else {
      this.lastPayload = ''
    }
    this.schedule(true)
  }

  setProgress(label: string, done: number, total: number): void {
    this.progress = { label, done, total }
    this.schedule()
  }

  clearProgress(): void {
    if (!this.progress) return
    this.progress = null
    this.schedule()
  }

  status(): RpcStatus {
    const settings = settingsStore.get()
    const activity = this.activity(settings)
    return {
      enabled: Boolean(settings.discordRpc),
      connected: Boolean(this.client?.isConnected),
      account: this.connectedAs,
      activity: activity
        ? [activity.details, activity.state].filter(Boolean).join(' · ') || null
        : null
    }
  }

  /** The Settings button: publish the current state now and report the link. */
  async test(): Promise<RpcStatus> {
    const settings = settingsStore.get()
    if (!settings.discordRpc) return this.status()
    this.enabled = true
    this.stopped = false
    await this.send(true)
    return this.status()
  }

  /** Launcher closing, or the setting turned off: wipe the profile first. */
  stop(reason = 'stopped'): void {
    const wasActive = this.enabled || this.client !== null
    this.enabled = false
    this.stopped = true
    if (this.sendTimer) clearTimeout(this.sendTimer)
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.sendTimer = null
    this.retryTimer = null
    this.retryIndex = 0
    this.lastPayload = ''
    this.delivered = false
    const client = this.client
    this.client = null
    this.connectedAs = null
    if (client) {
      try {
        void Promise.resolve(client.user?.clearActivity()).catch(() => undefined)
        void Promise.resolve(client.destroy()).catch(() => undefined)
      } catch {
        // Discord may have closed first; nothing to release then.
      }
    }
    if (wasActive) mainLog.info(`Discord Rich Presence stopped (${reason})`)
  }

  shutdown(): void {
    this.game = null
    this.progress = null
    this.launching = null
    this.stop('launcher closing')
  }

  /** One pending timer, always sending the newest state when it fires. */
  private schedule(force = false): void {
    if (!this.enabled || this.stopped) return
    if (!settingsStore.get().discordRpc) return
    if (this.sendTimer) {
      if (!force) return
      clearTimeout(this.sendTimer)
      this.sendTimer = null
    }
    const wait = force ? 0 : Math.max(0, SEND_INTERVAL_MS - (Date.now() - this.lastSentAt))
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null
      void this.send(false)
    }, wait)
  }

  private activity(settings: AppSettings): SetActivity | null {
    const base: SetActivity = {
      largeImageKey: 'app_logo',
      largeImageText: 'Unknow Launcher',
      buttons: [{ label: 'Get Unknow Launcher', url: REPO_URL }],
      instance: false
    }
    if (this.game) {
      const loader = LOADER_LABEL[this.game.loader] ?? 'Vanilla'
      return {
        ...base,
        details: (settings.discordShowInstance ? `Playing ${this.game.name}` : 'Playing Minecraft').slice(
          0,
          128
        ),
        state: `Minecraft ${this.game.mcVersion} · ${loader}`.slice(0, 128),
        startTimestamp: settings.discordShowTime ? this.game.startedAt : undefined,
        smallImageKey: LOADER_ASSET[this.game.loader] ?? 'app_logo',
        smallImageText: loader
      }
    }
    if (!settings.discordShowActivity) return null
    if (this.launching) {
      return {
        ...base,
        details: 'Launching Minecraft…',
        state: settings.discordShowInstance ? this.launching.slice(0, 128) : undefined
      }
    }
    if (this.progress && this.progress.total > 0) {
      const done = Math.min(this.progress.done, this.progress.total)
      return {
        ...base,
        details: this.progress.label.slice(0, 128),
        state: `${done} of ${this.progress.total}`
      }
    }
    return { ...base, details: 'Browsing the launcher', state: this.section }
  }

  private async send(force: boolean): Promise<void> {
    if (!this.enabled || this.stopped || this.sending) return
    const settings = settingsStore.get()
    if (!settings.discordRpc) return
    const activity = this.activity(settings)
    const payload = activity ? JSON.stringify(activity) : 'off'
    if (!force && payload === this.lastPayload) return
    this.sending = true
    try {
      if (!activity) {
        this.lastSentAt = Date.now()
        this.lastPayload = payload
        this.delivered = true
        await this.clearActivity()
        return
      }
      this.lastSentAt = Date.now()
      const client = await this.ensureClient()
      if (!client?.user) {
        // Connected but not announced yet: `ready` resends this state.
        this.lastPayload = ''
        return
      }
      try {
        await client.user.setActivity(activity)
        this.lastPayload = payload
        this.delivered = true
        this.retryIndex = 0
        mainLog.info('Discord Rich Presence: activity sent')
      } catch (error) {
        mainLog.warn('Discord Rich Presence could not send the activity', error)
        this.connectedAs = null
        this.delivered = false
        this.scheduleRetry()
      }
    } finally {
      this.sending = false
      // The fallback for a state that missed the client: still throttled, so
      // this is never a second update inside the 15 s window.
      if (!this.delivered && this.client?.user && this.enabled && !this.stopped) this.schedule()
    }
  }

  /** Connects on demand, with a timeout so the UI thread never waits on Discord. */
  private async ensureClient(): Promise<Client | null> {
    if (this.client?.isConnected) return this.client
    if (!this.client) {
      const client = new Client({ clientId: this.clientId() })
      client.on('ready', () => {
        this.connectedAs = client.user?.username ?? null
        this.retryIndex = 0
        // `login()` resolves before Discord announces the client, so a state
        // that never reached it is sent once from here. A state that already
        // arrived is not sent again: the 15 s rule holds from the first send.
        if (!this.delivered && !this.sending) {
          this.lastPayload = ''
          this.schedule(true)
        }
        mainLog.info('Discord Rich Presence connected')
      })
      client.on('disconnected', () => {
        this.connectedAs = null
        mainLog.warn('Discord Rich Presence lost the connection; Discord may have closed')
        this.scheduleRetry()
      })
      this.client = client
    }
    const client = this.client
    try {
      await Promise.race([
        client.login(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Discord did not answer')), CONNECT_TIMEOUT_MS)
        )
      ])
      return client
    } catch {
      // Discord closed is the common case: stay quiet and try again later.
      this.connectedAs = null
      this.scheduleRetry()
      return null
    }
  }

  private async clearActivity(): Promise<void> {
    const user = this.client?.user
    if (!user) return
    try {
      await user.clearActivity()
      mainLog.info('Discord Rich Presence cleared')
    } catch (error) {
      mainLog.warn('Discord Rich Presence could not be cleared', error)
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.stopped) return
    const delay = RETRY_DELAYS[Math.min(this.retryIndex, RETRY_DELAYS.length - 1)]
    this.retryIndex += 1
    mainLog.info(`Discord Rich Presence will retry in ${Math.round(delay / 1000)}s`)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (this.stopped || !this.enabled) return
      this.lastPayload = ''
      this.schedule(true)
    }, delay)
  }
}

export const discordRpc = new DiscordPresence()
