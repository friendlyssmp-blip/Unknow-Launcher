import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import { DATA_DIR, ensureDir } from './paths'
import { mainLog } from './logger'
import { fetchJson } from './net'
import { redactSecrets, validateInstanceCode, type InstanceCode } from '../shared/instanceCode'
import type { GithubDeviceInfo, GithubStatus } from '../shared/types'

/**
 * GitHub Device Flow for short codes.
 *
 * Only the `gist` scope is requested, so the token cannot read repositories,
 * push code or touch anything else in the account. The token is encrypted with
 * Electron safeStorage (DPAPI on Windows); when the OS cannot encrypt it, it
 * stays in memory for the current run instead of being written in clear text.
 *
 * A device-flow client id is public, so the app ships with one and works out of
 * the box; `GITHUB_CLIENT_ID` or `github-client.json` in the launcher data
 * folder override it for anyone who wants their own OAuth app.
 * Tokens are never logged or returned to the UI.
 */

const DEFAULT_CLIENT_ID = 'Ov23li5gsfIk7oMy7K6u'
const CLIENT_FILE = path.join(DATA_DIR, 'github-client.json')
const TOKEN_FILE = path.join(DATA_DIR, 'github-secrets.json')
/** Gists created with an expiry, deleted here once that date passes. */
const GIST_LOG = path.join(DATA_DIR, 'github-gists.json')
const GIST_FILE = 'unknow-instance.json'
const DEVICE_URL = 'https://github.com/login/device/code'
const TOKEN_URL = 'https://github.com/login/oauth/access_token'
const API = 'https://api.github.com'
const SCOPE = 'gist'

interface StoredToken {
  token: string
  login?: string
}

interface DeviceStart {
  device_code?: string
  user_code?: string
  verification_uri?: string
  expires_in?: number
  interval?: number
  error?: string
  error_description?: string
}

interface DevicePoll {
  access_token?: string
  error?: string
  error_description?: string
}

interface GistRecord {
  id: string
  /** Epoch ms after which the gist is deleted; no secrets are stored here. */
  expiresAt: number
}

let memory: StoredToken | null = null
let current: AbortController | null = null
let sink: ((info: GithubDeviceInfo) => void) | null = null

export function setGithubDeviceSink(fn: ((info: GithubDeviceInfo) => void) | null): void {
  sink = fn
}

export function clientId(): string {
  const fromEnv = process.env.GITHUB_CLIENT_ID?.trim()
  if (fromEnv) return fromEnv
  try {
    if (!fs.existsSync(CLIENT_FILE)) return DEFAULT_CLIENT_ID
    const parsed = JSON.parse(fs.readFileSync(CLIENT_FILE, 'utf-8')) as { clientId?: unknown }
    const value = typeof parsed.clientId === 'string' ? parsed.clientId.trim() : ''
    return value || DEFAULT_CLIENT_ID
  } catch {
    mainLog.warn('Could not read github-client.json; using the default client id')
    return DEFAULT_CLIENT_ID
  }
}

function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function readStored(): StoredToken | null {
  if (memory) return memory
  if (!encryptionAvailable()) return null
  try {
    if (!fs.existsSync(TOKEN_FILE)) return null
    const raw = fs.readFileSync(TOKEN_FILE, 'utf-8').trim()
    if (!raw) return null
    const parsed = JSON.parse(safeStorage.decryptString(Buffer.from(raw, 'base64'))) as StoredToken
    return typeof parsed.token === 'string' && parsed.token ? parsed : null
  } catch (error) {
    mainLog.warn(`Could not decrypt the GitHub token: ${redactSecrets(String(error))}`)
    return null
  }
}

function writeStored(value: StoredToken): void {
  memory = value
  if (!encryptionAvailable()) {
    mainLog.warn('OS encryption is unavailable; the GitHub token is kept in memory only')
    return
  }
  try {
    ensureDir(path.dirname(TOKEN_FILE))
    const encrypted = safeStorage.encryptString(JSON.stringify(value)).toString('base64')
    const tmp = `${TOKEN_FILE}.tmp`
    fs.writeFileSync(tmp, encrypted, 'utf-8')
    fs.renameSync(tmp, TOKEN_FILE)
  } catch (error) {
    mainLog.warn(`Could not save the GitHub token: ${redactSecrets(String(error))}`)
  }
}

export function githubStatus(): GithubStatus {
  const stored = readStored()
  return {
    connected: Boolean(stored?.token),
    login: stored?.login
  }
}

export function signOutGithub(): GithubStatus {
  memory = null
  try {
    if (fs.existsSync(TOKEN_FILE)) fs.rmSync(TOKEN_FILE, { force: true })
  } catch (error) {
    mainLog.warn(`Could not remove the GitHub token: ${redactSecrets(String(error))}`)
  }
  mainLog.info('GitHub account disconnected')
  return githubStatus()
}

export function cancelGithubSignIn(): void {
  current?.abort()
  current = null
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const done = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = (): void => {
      done()
      reject(new Error('GitHub sign-in was cancelled.'))
    }
    const timer = setTimeout(() => {
      done()
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort)
  })
}

function headers(token?: string, json = false): Record<string, string> {
  const result: Record<string, string> = {
    Accept: json ? 'application/vnd.github+json' : 'application/json',
    'User-Agent': 'UnknowLauncher'
  }
  if (json) result['X-GitHub-Api-Version'] = '2022-11-28'
  if (token) result.Authorization = `Bearer ${token}`
  return result
}

/**
 * Runs the Device Flow: GitHub shows a code, the user approves it in a browser
 * and the launcher polls until a token arrives, the code expires or the user
 * cancels. Nothing is requested beyond `gist`.
 */
export async function signInGithub(): Promise<GithubStatus> {
  const client = clientId()
  if (current) throw new Error('A GitHub sign-in is already running.')
  const controller = new AbortController()
  current = controller
  try {
    const start = await fetchJson<DeviceStart>(DEVICE_URL, {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: client, scope: SCOPE }),
      signal: controller.signal
    })
    if (!start.device_code || !start.user_code || !start.verification_uri) {
      throw new Error(start.error_description ?? 'GitHub did not start the sign-in.')
    }
    const expiresIn = Math.max(60, start.expires_in ?? 900)
    let interval = Math.max(5, start.interval ?? 5)
    sink?.({
      verificationUri: start.verification_uri,
      userCode: start.user_code,
      expiresIn,
      interval
    })
    mainLog.info('GitHub sign-in started; waiting for the device code to be approved')

    const deadline = Date.now() + expiresIn * 1000
    for (;;) {
      await sleep(interval * 1000, controller.signal)
      if (Date.now() > deadline) throw new Error('The GitHub code expired. Start the sign-in again.')
      const poll = await fetchJson<DevicePoll>(TOKEN_URL, {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: client,
          device_code: start.device_code,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
        }),
        signal: controller.signal
      })
      if (poll.access_token) {
        let login: string | undefined
        try {
          const user = await fetchJson<{ login?: string }>(`${API}/user`, {
            headers: headers(poll.access_token, true),
            signal: controller.signal
          })
          login = user.login
        } catch {
          // The token already works; a missing profile only hides the name.
        }
        writeStored({ token: poll.access_token, login })
        mainLog.info(`GitHub connected${login ? ` as ${login}` : ''}`)
        return githubStatus()
      }
      if (poll.error === 'authorization_pending') continue
      if (poll.error === 'slow_down') {
        interval += 5
        continue
      }
      if (poll.error === 'expired_token') {
        throw new Error('The GitHub code expired. Start the sign-in again.')
      }
      if (poll.error === 'access_denied') throw new Error('GitHub sign-in was denied.')
      throw new Error(poll.error_description ?? poll.error ?? 'GitHub sign-in failed.')
    }
  } finally {
    if (current === controller) current = null
  }
}

/**
 * Turns a rejected request into one clear message. Only 401 means the token is
 * dead: 403 also covers a secondary rate limit and a missing scope, and signing
 * the user out for those threw away a token that still worked.
 */
function authorizeFailure(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('(401)')) {
    signOutGithub()
    return new Error('GitHub rejected the token. Connect the account again.')
  }
  if (message.includes('(403)') || message.includes('(429)')) {
    return new Error('GitHub is limiting requests right now. Wait a minute and try again.')
  }
  return new Error(redactSecrets(message))
}

/** Short, single-line text safe to place in GitHub metadata. */
function gistName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

function readGistRecords(): GistRecord[] {
  try {
    if (!fs.existsSync(GIST_LOG)) return []
    const raw: unknown = JSON.parse(fs.readFileSync(GIST_LOG, 'utf-8'))
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (entry): entry is GistRecord =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as GistRecord).id === 'string' &&
        Number.isFinite((entry as GistRecord).expiresAt)
    )
  } catch {
    return []
  }
}

function writeGistRecords(records: GistRecord[]): void {
  try {
    ensureDir(path.dirname(GIST_LOG))
    const tmp = `${GIST_LOG}.tmp`
    // Keep the file small: an expired record that cannot be deleted is retried
    // on the next start, but it is never kept longer than two years.
    const limit = Date.now() + 2 * 365 * 86_400_000
    const unique = new Map<string, number>()
    for (const record of records) {
      if (record.expiresAt > limit) continue
      unique.set(record.id, record.expiresAt)
    }
    const list = [...unique].slice(-200).map(([id, expiresAt]) => ({ id, expiresAt }))
    fs.writeFileSync(tmp, JSON.stringify(list), 'utf-8')
    fs.renameSync(tmp, GIST_LOG)
  } catch (error) {
    mainLog.warn(`Could not save the gist expiry list: ${redactSecrets(String(error))}`)
  }
}

/** A delete answers 204 with no body, so the status is what counts. */
async function deleteGist(id: string, token: string): Promise<void> {
  const response = await fetch(`${API}/gists/${id}`, {
    method: 'DELETE',
    headers: headers(token, true)
  })
  if (!response.ok) throw new Error(`Request failed (${response.status}) for ${API}/gists/${id}`)
}

function rememberGist(id: string, expiresAt: number): void {
  const records = readGistRecords().filter((record) => record.id !== id)
  records.push({ id, expiresAt })
  writeGistRecords(records)
}

/**
 * Deletes the gists whose code expired. A gist never expires by itself, so
 * this runs when the launcher that created it starts and is still connected.
 * Without the token (or offline) the records stay and are retried later.
 */
export async function purgeExpiredGists(now = Date.now()): Promise<number> {
  const records = readGistRecords()
  const expired = records.filter((record) => record.expiresAt <= now)
  if (!expired.length) return 0
  const stored = readStored()
  if (!stored) {
    mainLog.info('Expired codes are kept until GitHub is connected again')
    return 0
  }
  let removed = 0
  const keep: GistRecord[] = records.filter((record) => record.expiresAt > now)
  for (const record of expired) {
    try {
      await deleteGist(record.id, stored.token)
      removed += 1
    } catch (error) {
      // Offline or a dead token: retry on the next start.
      keep.push(record)
      mainLog.warn(`Could not delete an expired gist: ${redactSecrets(String(error))}`)
    }
  }
  writeGistRecords(keep)
  if (removed) mainLog.info(`Deleted ${removed} expired short code(s)`)
  return removed
}

export async function createGist(code: InstanceCode): Promise<string> {
  const stored = readStored()
  if (!stored) throw new Error('Connect GitHub before creating a gist code.')
  try {
    const result = await fetchJson<{ id?: string }>(`${API}/gists`, {
      method: 'POST',
      headers: { ...headers(stored.token, true), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // The name is cleaned first: it comes from a free-text field and used
        // to reach GitHub metadata with its newlines and control characters.
        description: `Unknow Launcher — ${gistName(code.name)} (Minecraft ${gistName(code.mcVersion)})`,
        public: false,
        files: { [GIST_FILE]: { content: JSON.stringify(code) } }
      })
    })
    const id = typeof result.id === 'string' ? result.id.toLowerCase() : ''
    if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('GitHub did not return a gist id.')
    if (code.expiresAt) rememberGist(id, code.expiresAt)
    mainLog.info(`Short code created for ${code.name}`)
    return id
  } catch (error) {
    throw authorizeFailure(error)
  }
}

export async function readGist(id: string): Promise<InstanceCode> {
  const stored = readStored()
  if (!stored) {
    throw new Error(
      'This code was made by an older launcher and needs a GitHub account. Ask for a new code.'
    )
  }
  if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error('This short code is not valid.')
  try {
    const result = await fetchJson<{
      files?: Record<string, { content?: string; truncated?: boolean }>
    }>(`${API}/gists/${id}`, { headers: headers(stored.token, true) })
    const file = result.files?.[GIST_FILE]
    if (!file || typeof file.content !== 'string' || file.truncated) {
      throw new Error('This short code does not point at an Unknow Launcher instance.')
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(file.content)
    } catch {
      throw new Error('The short code data is damaged.')
    }
    const validation = validateInstanceCode(parsed)
    if (!validation.ok) throw new Error(validation.errors.join(' '))
    return validation.code
  } catch (error) {
    throw authorizeFailure(error)
  }
}
