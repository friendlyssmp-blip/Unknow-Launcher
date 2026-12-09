/**
 * Every Play failure is described by the step that broke, the host it talked
 * to and the HTTP status, so the window can say "libraries.minecraft.net
 * (HTTP 403)" instead of "fetch failed". Pure functions only: the main process
 * builds them and the renderer renders them, both from this one definition.
 */

export type PlayStage =
  | 'manifest'
  | 'version'
  | 'client'
  | 'libraries'
  | 'assets'
  | 'logging'
  | 'java'
  | 'loader'
  | 'mods'
  | 'auth'
  | 'launch'
  | 'network'
  | 'unknown'

export type FailureCode =
  | 'http'
  | 'dns'
  | 'tls'
  | 'timeout'
  | 'connection'
  | 'cancelled'
  | 'hash'
  | 'size'
  | 'disk'
  | 'java'
  | 'spawn'
  | 'unknown'

export interface PlayFailure {
  stage: PlayStage
  code: FailureCode
  host?: string
  httpStatus?: number
  url?: string
  retryable: boolean
  hint: string
  message: string
}

/** The stage each host belongs to, taken from the hosts the code really calls. */
export const HOST_STAGES: Record<string, PlayStage> = {
  'piston-meta.mojang.com': 'version',
  'launchermeta.mojang.com': 'version',
  'piston-data.mojang.com': 'client',
  'libraries.minecraft.net': 'libraries',
  'resources.download.minecraft.net': 'assets',
  'meta.fabricmc.net': 'loader',
  'maven.fabricmc.net': 'libraries',
  'meta.legacyfabric.net': 'loader',
  'maven.legacyfabric.net': 'libraries',
  'meta.quiltmc.org': 'loader',
  'maven.quiltmc.org': 'libraries',
  'maven.neoforged.net': 'libraries',
  'maven.minecraftforge.net': 'libraries',
  'files.minecraftforge.net': 'loader',
  'api.adoptium.net': 'java',
  'api.modrinth.com': 'mods',
  'cdn.modrinth.com': 'mods',
  'api.curseforge.com': 'mods',
  'edge.forgecdn.net': 'mods',
  'reimagined-cf-proxy.onrender.com': 'mods',
  'login.microsoftonline.com': 'auth',
  'login.live.com': 'auth',
  'user.auth.xboxlive.com': 'auth',
  'xsts.auth.xboxlive.com': 'auth',
  'api.minecraftservices.com': 'auth',
  'sessionserver.mojang.com': 'auth',
  'github.com': 'network',
  'api.github.com': 'network',
  'launchercontent.mojang.com': 'network'
}

/** What the user was waiting for, per stage. */
export const STAGE_LABELS: Record<PlayStage, string> = {
  manifest: 'the version list',
  version: 'the version metadata',
  client: 'the game client',
  libraries: 'libraries',
  assets: 'game assets',
  logging: 'the logging configuration',
  java: 'the Java runtime',
  loader: 'the mod loader',
  mods: 'mod files',
  auth: 'the account service',
  launch: 'the game process',
  network: 'the launcher service',
  unknown: 'a file'
}

export function hostOf(url?: string): string | undefined {
  if (!url) return undefined
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

export function stageForHost(host?: string): PlayStage {
  if (!host) return 'unknown'
  const clean = host.replace(/^www\./, '').toLowerCase()
  const direct = HOST_STAGES[clean]
  if (direct) return direct
  // CDN and Maven mirrors use numbered or regional subdomains.
  for (const [known, stage] of Object.entries(HOST_STAGES)) {
    if (clean.endsWith(`.${known}`)) return stage
  }
  return 'unknown'
}

function causeCode(message: string, status?: number): FailureCode {
  if (status) return 'http'
  const text = message.toLowerCase()
  if (/enotfound|eai_again|getaddrinfo|dns/.test(text)) return 'dns'
  if (/cert|self[- ]signed|unable_to_verify|err_tls|eproto|ssl/.test(text)) return 'tls'
  if (/timeout|timed out|etimedout|aborted|aborterror/.test(text)) return 'timeout'
  if (/econnrefused|econnreset|enetunreach|ehostunreach|socket hang up|network/.test(text)) {
    return 'connection'
  }
  return 'unknown'
}

function hintFor(code: FailureCode, stage: PlayStage, status?: number): string {
  if (code === 'http' && status) {
    if (status === 401 || status === 403) {
      return stage === 'auth'
        ? 'Sign in again from Accounts.'
        : 'Check your antivirus, VPN or proxy: they often block these downloads.'
    }
    if (status === 404) return 'The file is missing on the server. Retry, or repair the instance.'
    if (status === 408) return 'The server timed out. Retry in a moment.'
    if (status === 429) return 'The service is rate limiting this network. Wait a minute and retry.'
    if (status === 416) return 'The partial download no longer matches. Retry to start it over.'
    if (status >= 500) return 'The server failed. Retry in a moment.'
    return 'The server refused this request. Retry, or check your network.'
  }
  switch (code) {
    case 'dns':
      return 'The name could not be resolved. Check your internet, VPN or hosts file.'
    case 'tls':
      return 'The secure connection failed. Check the Windows clock and antivirus HTTPS scanning.'
    case 'timeout':
      return 'The connection took too long. Check your proxy, VPN or firewall.'
    case 'connection':
      return 'The connection was refused or reset. Check your antivirus, VPN or firewall.'
    case 'hash':
      return 'The downloaded file was corrupted on the way. Retry.'
    case 'size':
      return 'The download stopped early. Retry to finish it.'
    case 'disk':
      return 'There is not enough free space on the data disk.'
    case 'java':
      return 'Java could not be started. Install a 64-bit Java 17 or 21 and pick it in Settings.'
    case 'spawn':
      return 'Windows refused to start Java. Check antivirus quarantine and the Java path.'
    case 'cancelled':
      return 'The operation was cancelled.'
    default:
      return 'Retry. If it keeps failing, copy the diagnostics from Settings > Advanced.'
  }
}

export function isRetryable(code: FailureCode, status?: number): boolean {
  if (code === 'cancelled' || code === 'java' || code === 'disk') return false
  if (code === 'http') return status === 408 || status === 425 || status === 429 || (status ?? 0) >= 500
  return code === 'dns' || code === 'timeout' || code === 'connection' || code === 'hash' || code === 'size'
}

export function friendlyMessage(failure: Omit<PlayFailure, 'message'>): string {
  const label = STAGE_LABELS[failure.stage]
  if (failure.code === 'http' && failure.host) {
    return `Couldn't download ${label} from ${failure.host} (HTTP ${failure.httpStatus}). ${failure.hint}`
  }
  if (failure.host) {
    return `Couldn't reach ${failure.host} while getting ${label}. ${failure.hint}`
  }
  return `Couldn't get ${label}. ${failure.hint}`
}

export function buildFailure(input: {
  message: string
  url?: string
  status?: number
  stage?: PlayStage
  code?: FailureCode
}): PlayFailure {
  const host = hostOf(input.url)
  const stage = input.stage ?? stageForHost(host)
  const code = input.code ?? causeCode(input.message, input.status)
  const hint = hintFor(code, stage, input.status)
  const base = {
    stage,
    code,
    host,
    url: input.url,
    httpStatus: input.status,
    retryable: isRetryable(code, input.status),
    hint
  }
  return { ...base, message: friendlyMessage(base) }
}

/** Error that carries a structured failure through the Play pipeline. */
export class PlayFailureError extends Error {
  readonly failure: PlayFailure

  constructor(failure: PlayFailure) {
    super(failure.message)
    this.name = 'PlayFailureError'
    this.failure = failure
  }
}

export function asPlayFailure(error: unknown, url?: string, stage?: PlayStage): PlayFailureError {
  if (error instanceof PlayFailureError) return error
  const message = error instanceof Error ? error.message : String(error)
  const status = (error as { status?: number } | undefined)?.status
  return new PlayFailureError(buildFailure({ message, url, status, stage }))
}

const SECRET_PATTERNS: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>'],
  [/(access[_-]?token|refresh[_-]?token|client[_-]?secret|authorization)["']?\s*[:=]\s*["']?[^"',\s}]+/gi, '$1=<redacted>'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer <redacted>'],
  // Any JWT-shaped value, whole or left behind by the rule above.
  [/\beyJ[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]+)*/g, '<token>'],
  [/\b[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}\b(?=[^\n]*session)/gi, '<session-id>']
]

/** Removes tokens, e-mails and the user's folder before text reaches a report. */
export function redactText(input: string, home?: string): string {
  let output = input
  if (home) {
    const escaped = home.replace(/\\/g, '\\\\')
    output = output.split(home).join('%USERPROFILE%').split(escaped).join('%USERPROFILE%')
  }
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    output = output.replace(pattern, replacement)
  }
  return output
}
