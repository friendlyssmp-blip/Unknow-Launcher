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
 * The client id is configuration, not source: `GITHUB_CLIENT_ID` in the
 * environment, or a `github-client.json` file in the launcher data folder.
 * Tokens are never logged or returned to the UI.
 */

const CLIENT_FILE = path.join(DATA_DIR, 'github-client.json')
const TOKEN_FILE = path.join(DATA_DIR, 'github-secrets.json')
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

let memory: StoredToken | null = null
let current: AbortController | null = null
let sink: ((info: GithubDeviceInfo) => void) | null = null

export function setGithubDeviceSink(fn: ((info: GithubDeviceInfo) => void) | null): void {
  sink = fn
}

export function clientId(): string | null {
  const fromEnv = process.env.GITHUB_CLIENT_ID?.trim()
  if (fromEnv) return fromEnv
  try {
    if (!fs.existsSync(CLIENT_FILE)) return null
    const parsed = JSON.parse(fs.readFileSync(CLIENT_FILE, 'utf-8')) as { clientId?: unknown }
    const value = typeof parsed.clientId === 'string' ? parsed.clientId.trim() : ''
    return value || null
  } catch {
    mainLog.warn('Could not read github-client.json; short codes stay unavailable')
    return null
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
    configured: Boolean(clientId()),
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
  if (!client) {
    throw new Error(
      'GITHUB_CLIENT_ID is not configured. Add it to the environment or to github-client.json, then restart the launcher.'
    )
  }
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

/** Turns a stored 401/403 into one clear message and drops the dead token. */
function authorizeFailure(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('(401)') || message.includes('(403)')) {
    signOutGithub()
    return new Error('GitHub rejected the token. Connect the account again.')
  }
  return new Error(redactSecrets(message))
}

export async function createGist(code: InstanceCode): Promise<string> {
  const stored = readStored()
  if (!stored) throw new Error('Connect GitHub before creating a short code.')
  try {
    const result = await fetchJson<{ id?: string }>(`${API}/gists`, {
      method: 'POST',
      headers: { ...headers(stored.token, true), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: `Unknow Launcher — ${code.name} (Minecraft ${code.mcVersion})`,
        public: false,
        files: { [GIST_FILE]: { content: JSON.stringify(code) } }
      })
    })
    const id = typeof result.id === 'string' ? result.id.toLowerCase() : ''
    if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('GitHub did not return a gist id.')
    mainLog.info(`Short code created for ${code.name}`)
    return id
  } catch (error) {
    throw authorizeFailure(error)
  }
}

export async function readGist(id: string): Promise<InstanceCode> {
  const stored = readStored()
  if (!stored) throw new Error('Connect GitHub to read a short code.')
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
