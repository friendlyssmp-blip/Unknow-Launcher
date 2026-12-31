import { accountsStore, getActiveAccount } from './store'
import { fetchJson, fetchWithRetry } from './net'
import { mainLog } from './logger'
import { assertSkinPng, decodeSkinPng, invalidateFaceCache } from './skins'
import type { Account, DeviceCodeInfo, SkinProfile, SkinUploadResult } from '../shared/types'
import { DEFAULT_MS_CLIENT_ID } from '../shared/msClientId'
import { backoffDelay, classifyRefreshFailure, REFRESH_MARGIN_MS } from '../shared/sessionPolicy'
import { dropRefreshToken, readRefreshToken, saveRefreshToken } from './secrets'

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MC_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'
const MC_STORE_URL = 'https://api.minecraftservices.com/entitlements/mcstore'
const SCOPE = 'XboxLive.signin XboxLive.offline_access'
const REAUTH_MESSAGE = 'Session expired — sign in with Microsoft again.'

export const SESSION_EXPIRED_MESSAGE = REAUTH_MESSAGE

/** Env override first (dev), then the public client ID embedded at build time. */
function resolveClientId(): string {
  return process.env.MS_CLIENT_ID?.trim() || DEFAULT_MS_CLIENT_ID.trim()
}

function clientId(): string {
  const id = resolveClientId()
  if (!id) throw new Error('Microsoft sign-in is not configured in this build.')
  return id
}

interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
}

interface XstsResponse {
  Token: string
  DisplayClaims: { xui: { uhs: string }[] }
}

interface McProfile {
  id: string
  name: string
  skins?: { id: string; state: string; url: string; variant: string }[]
  capes?: { id: string; state: string; url: string; alias: string }[]
}

/** The refresh token is gone or revoked: only a new sign-in can fix it. */
class SessionExpiredError extends Error {
  constructor() {
    super(REAUTH_MESSAGE)
    this.name = 'SessionExpiredError'
  }
}

/** Microsoft or the network is unreachable right now; keep the account intact. */
class TransientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TransientError'
  }
}

/** The Minecraft service rejected the token; one silent renewal fixes it. */
class UnauthorizedError extends Error {
  constructor() {
    super('The Minecraft session needs to be renewed.')
    this.name = 'UnauthorizedError'
  }
}

export function hasMicrosoftConfig(): boolean {
  return Boolean(resolveClientId())
}

let signInCancelled = false
let expiredSink: ((account: Account) => void) | null = null

/** Lets the main process surface a single “sign in again” notice to the UI. */
export function setSessionExpiredSink(fn: ((account: Account) => void) | null): void {
  expiredSink = fn
}

/** Aborts an in-flight device code sign-in from the UI. */
export function cancelMicrosoftSignIn(): void {
  signInCancelled = true
}

function updateAccount(id: string, patch: Partial<Account>): Account | null {
  const file = accountsStore.get()
  const current = file.accounts.find((entry) => entry.id === id)
  if (!current) return null
  const updated: Account = { ...current, ...patch }
  accountsStore.set({
    accounts: file.accounts.map((entry) => (entry.id === id ? updated : entry)),
    activeId: file.activeId
  })
  return updated
}

/** Marks the account once and notifies the UI, so the toast is never repeated. */
function markNeedsReauth(account: Account): void {
  const alreadyMarked = Boolean(accountsStore.get().accounts.find((entry) => entry.id === account.id)?.needsReauth)
  updateAccount(account.id, { needsReauth: true, accessToken: undefined, expiresAt: undefined })
  // A revoked token cannot be retried; keeping it would only fail again.
  dropRefreshToken(account.id)
  if (!alreadyMarked) expiredSink?.({ ...account, needsReauth: true })
}

async function pollDeviceToken(deviceCode: string, intervalSeconds: number, expiresIn: number): Promise<TokenResponse> {
  const deadline = Date.now() + expiresIn * 1000
  let interval = Math.max(2, intervalSeconds)
  while (Date.now() < deadline) {
    if (signInCancelled) throw new Error('Sign-in cancelled.')
    await new Promise((resolve) => setTimeout(resolve, interval * 1000))
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId(),
      device_code: deviceCode
    })
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    })
    const data = (await response.json()) as Record<string, unknown>
    if (response.ok) return data as unknown as TokenResponse
    if (data.error === 'authorization_pending') continue
    if (data.error === 'slow_down') {
      interval += 2
      continue
    }
    throw new Error(String(data.error_description ?? data.error ?? 'Microsoft authentication failed'))
  }
  throw new Error('The Microsoft sign-in code expired. Please try again.')
}

async function authenticateXboxLive(msAccessToken: string): Promise<{ token: string; uhs: string }> {
  const data = await fetchJson<{ Token: string; DisplayClaims: { xui: { uhs: string }[] } }>(XBL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT'
    })
  })
  return { token: data.Token, uhs: data.DisplayClaims.xui[0].uhs }
}

async function authorizeXsts(xblToken: string): Promise<{ token: string; uhs: string }> {
  const response = await fetch(XSTS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT'
    })
  })
  const data = (await response.json()) as XstsResponse & { XErr?: number }
  if (!response.ok) {
    if (data.XErr === 2148916233) {
      throw new Error('This Microsoft account does not have an Xbox profile. Create one at xbox.com first.')
    }
    if (data.XErr === 2148916235) {
      throw new Error('Xbox Live is not available in your country or region.')
    }
    if (data.XErr === 2148916238) {
      throw new Error('This is a child account and must be added to a Microsoft Family group before it can play.')
    }
    throw new Error(`Xbox authorization failed${data.XErr ? ` (${data.XErr})` : ''}`)
  }
  return { token: data.Token, uhs: data.DisplayClaims.xui[0].uhs }
}

async function loginMinecraft(xsts: { token: string; uhs: string }): Promise<TokenResponse> {
  return fetchJson<TokenResponse>(MC_LOGIN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identityToken: `XBL3.0 x=${xsts.uhs};${xsts.token}` })
  })
}

async function fetchMcProfile(accessToken: string): Promise<McProfile> {
  // A profile read asks for nothing new: a 429 or a 5xx just waits for the
  // Retry-After and tries again, so the user never sees the raw failure.
  const response = await fetchWithRetry(
    MC_PROFILE_URL,
    { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } },
    2,
    20_000
  )
  if (response.status === 404) {
    throw new Error('This Microsoft account does not own Minecraft: Java Edition.')
  }
  if (response.status === 401 || response.status === 403) throw new UnauthorizedError()
  if (response.status === 429) {
    throw new Error('Minecraft is rate-limiting the launcher. Wait a minute and open Skins again.')
  }
  if (!response.ok) {
    throw new Error(
      `Could not load your Minecraft profile (HTTP ${response.status}). Try again in a moment.`
    )
  }
  return (await response.json()) as McProfile
}

function toAccount(profile: McProfile, tokens: TokenResponse, previousId?: string, msRefreshToken?: string): Account {
  const skin = profile.skins?.find((entry) => entry.state === 'ACTIVE') ?? profile.skins?.[0]
  const id = previousId ?? profile.id
  // The refresh token goes straight to the encrypted store; the account file
  // only keeps the profile, the access token and its expiry.
  const refresh = msRefreshToken?.trim()
  if (refresh) saveRefreshToken(id, refresh)
  return {
    id,
    type: 'microsoft',
    username: profile.name,
    uuid: profile.id,
    skinUrl: skin?.url,
    accessToken: tokens.access_token,
    expiresAt: Date.now() + tokens.expires_in * 1000 - 60_000,
    xuid: (tokens as unknown as { xuid?: string }).xuid,
    ownsMinecraft: true,
    needsReauth: false
  }
}

/** Minecraft Services lists owned products; game_minecraft is the game itself. */
async function fetchOwnsMinecraft(token: string): Promise<boolean> {
  const response = await fetchWithRetry(
    MC_STORE_URL,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    1,
    5_000
  )
  if (response.status === 401) throw new UnauthorizedError()
  if (!response.ok) throw new TransientError('Could not check this account’s Minecraft ownership right now.')
  const data = (await response.json().catch(() => ({}))) as { items?: { name?: string }[] }
  return (data.items ?? []).some((item) => item.name === 'game_minecraft' || item.name === 'product_minecraft')
}

/** Sign-in and session refresh must prove the account owns Minecraft. */
async function verifiedMcProfile(token: string): Promise<McProfile> {
  const owns = await fetchOwnsMinecraft(token)
  if (!owns) throw new Error('This account doesn’t own Minecraft.')
  return fetchMcProfile(token)
}

/**
 * Checks profile and entitlements before Play. A Microsoft account already
 * verified on this PC can still launch when the network is down; an account
 * that never signed in, or does not own the game, cannot.
 */
let offlineRemovalNotice = 0

export function consumeOfflineRemovalNotice(): number {
  const count = offlineRemovalNotice
  offlineRemovalNotice = 0
  return count
}

export async function verifyPlayAccount(account: Account): Promise<Account> {
  if (account.type !== 'microsoft') throw new Error('Sign in with Microsoft before playing.')
  if (account.needsReauth) throw new Error(REAUTH_MESSAGE)
  if (!account.accessToken || !account.uuid || !account.username) throw new Error(REAUTH_MESSAGE)
  try {
    const owns = await withUnauthorizedRetry(account, (token) => fetchOwnsMinecraft(token))
    if (!owns) {
      updateAccount(account.id, { ownsMinecraft: false })
      throw new Error('This account doesn’t own Minecraft.')
    }
    const profile = await withUnauthorizedRetry(account, (token) => fetchMcProfile(token))
    const updated = updateAccount(account.id, {
      ownsMinecraft: true,
      username: profile.name,
      uuid: profile.id,
      needsReauth: false
    })
    return updated ?? account
  } catch (error) {
    if (error instanceof Error && error.message === 'This account doesn’t own Minecraft.') throw error
    // A verified account can keep playing without internet on this PC.
    if (account.ownsMinecraft && account.uuid && account.username && account.accessToken) {
      mainLog.warn(`Ownership check skipped offline for ${account.username}`)
      return account
    }
    throw error
  }
}

async function textureDataUrl(url?: string): Promise<string | undefined> {
  if (!url) return undefined
  // Mojang still hands out http:// texture links; the renderer only allows https.
  const target = url.replace(/^http:\/\//i, 'https://')
  try {
    const response = await fetch(target, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) return undefined
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length || buffer.length > 1024 * 1024) return undefined
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    return undefined
  }
}

export async function signInMicrosoft(onDeviceCode: (info: DeviceCodeInfo) => void): Promise<Account> {
  const id = clientId()
  signInCancelled = false
  const codeResponse = await fetchJson<{
    device_code: string
    user_code: string
    verification_uri: string
    verification_uri_complete?: string
    expires_in: number
    interval: number
    message: string
  }>(DEVICE_CODE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, scope: SCOPE })
  })

  onDeviceCode({
    userCode: codeResponse.user_code,
    verificationUri: codeResponse.verification_uri,
    verificationUriComplete:
      codeResponse.verification_uri_complete ??
      `${codeResponse.verification_uri}?otc=${encodeURIComponent(codeResponse.user_code)}`,
    expiresIn: codeResponse.expires_in,
    message: codeResponse.message
  })

  const tokens = await pollDeviceToken(codeResponse.device_code, codeResponse.interval, codeResponse.expires_in)
  const xbl = await authenticateXboxLive(tokens.access_token)
  const xsts = await authorizeXsts(xbl.token)
  const mc = await loginMinecraft(xsts)
  const profile = await verifiedMcProfile(mc.access_token)
  const account = toAccount(profile, mc, undefined, tokens.refresh_token)

  const file = accountsStore.get()
  const existing = file.accounts.findIndex((entry) => entry.uuid === account.uuid)
  const accounts = [...file.accounts]
  if (existing >= 0) accounts[existing] = account
  else accounts.push(account)
  accountsStore.set({ accounts, activeId: account.id })
  mainLog.info(`Signed in as ${account.username}`)
  return account
}

async function grantRefreshToken(
  refreshToken: string
): Promise<{ access_token: string; refresh_token?: string; expires_in: number }> {
  let response: Response
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId(),
        refresh_token: refreshToken,
        scope: SCOPE
      }),
      signal: AbortSignal.timeout(30_000)
    })
  } catch {
    throw new TransientError('Could not reach Microsoft to renew your session. Check your connection and try again.')
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (response.ok && typeof data.access_token === 'string') {
    return {
      access_token: data.access_token,
      refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expires_in: Number(data.expires_in ?? 3600)
    }
  }
  const code = String(data.error ?? '')
  const failure = classifyRefreshFailure(response.status, code)
  if (failure === 'config') {
    throw new Error('Microsoft no longer accepts this launcher build. Update Unknow Launcher and try again.')
  }
  if (failure === 'reauth') throw new SessionExpiredError()
  throw new TransientError('Microsoft is not responding right now. Your session will renew automatically later.')
}

/** Rebuilds Xbox → XSTS → Minecraft tokens from a Microsoft access token. */
async function rebuildSession(account: Account, msAccessToken: string, msRefreshToken?: string): Promise<Account> {
  const xbl = await authenticateXboxLive(msAccessToken)
  const xsts = await authorizeXsts(xbl.token)
  const mc = await loginMinecraft(xsts)
  const profile = await verifiedMcProfile(mc.access_token)
  const updated = toAccount(profile, mc, account.id, msRefreshToken ?? readRefreshToken(account.id))
  const file = accountsStore.get()
  accountsStore.set({
    accounts: file.accounts.map((entry) => (entry.id === account.id ? updated : entry)),
    activeId: file.activeId
  })
  return updated
}

function tokenIsFresh(account: Account): boolean {
  return Boolean(account.accessToken) && Boolean(account.expiresAt) && account.expiresAt! > Date.now() + REFRESH_MARGIN_MS
}

const refreshInFlight = new Map<string, Promise<Account>>()

async function refreshMicrosoftSession(account: Account): Promise<Account> {
  // Older builds stored the token in accounts.json; adopt it on first use.
  const refreshToken = readRefreshToken(account.id) ?? account.refreshToken
  if (!refreshToken) {
    markNeedsReauth(account)
    throw new SessionExpiredError()
  }
  if (account.refreshToken) {
    saveRefreshToken(account.id, account.refreshToken)
    updateAccount(account.id, { refreshToken: undefined })
  }
  let tokens: { access_token: string; refresh_token?: string; expires_in: number }
  try {
    tokens = await grantRefreshToken(refreshToken)
  } catch (error) {
    if (error instanceof SessionExpiredError) {
      markNeedsReauth(account)
      throw error
    }
    mainLog.warn(`Could not renew the session for ${account.username} right now`)
    throw error
  }

  try {
    return await rebuildSession(account, tokens.access_token, tokens.refresh_token)
  } catch (error) {
    // The Microsoft token is fine, so a chain failure is temporary, not a sign-in problem.
    mainLog.warn(`Could not rebuild the Minecraft session for ${account.username}`, error)
    throw error
  }
}

/**
 * Guarantees a usable Minecraft session for an account.
 * Returns immediately when the token is fresh, otherwise refreshes silently and
 * keeps the stored refresh token valid so the user is never asked to sign in again.
 */
export async function ensureValidMinecraftSession(accountId?: string): Promise<Account> {
  const file = accountsStore.get()
  const account = accountId ? file.accounts.find((entry) => entry.id === accountId) : getActiveAccount()
  if (!account) throw new Error('Sign in with Microsoft before playing.')
  if (account.type !== 'microsoft') throw new Error('Sign in with Microsoft before playing.')
  if (tokenIsFresh(account)) return account

  const pending = refreshInFlight.get(account.id)
  if (pending) return pending
  const task = refreshMicrosoftSession(account).finally(() => refreshInFlight.delete(account.id))
  refreshInFlight.set(account.id, task)
  return task
}

/** Renews even a still-valid token; used after a Minecraft 401. */
function forceRefresh(account: Account): Promise<Account> {
  const pending = refreshInFlight.get(account.id)
  if (pending) return pending
  const task = refreshMicrosoftSession(account).finally(() => refreshInFlight.delete(account.id))
  refreshInFlight.set(account.id, task)
  return task
}

/**
 * Runs one Minecraft call and, if the service rejects the token, renews the
 * session once and retries. The user never sees a technical session error. Two
 * simultaneous calls share the same renewal through refreshInFlight.
 */
async function withUnauthorizedRetry<T>(account: Account, run: (token: string) => Promise<T>): Promise<T> {
  try {
    if (!account.accessToken) throw new UnauthorizedError()
    return await run(account.accessToken)
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error
    mainLog.info(`Minecraft rejected the token for ${account.username}; renewing once`)
    const renewed = await forceRefresh(account)
    if (!renewed.accessToken) throw new SessionExpiredError()
    return run(renewed.accessToken)
  }
}

/** Kept for existing call sites; resolves through the shared session cache. */
export function refreshAccount(account: Account): Promise<Account> {
  return ensureValidMinecraftSession(account.id)
}

/** Per-account backoff so an offline machine is not asked every few minutes. */
const nextAttempt = new Map<string, number>()
const failures = new Map<string, number>()

/** Refreshes every Microsoft account without blocking startup on failures. */
export async function refreshAllMicrosoftAccounts(): Promise<void> {
  for (const account of accountsStore.get().accounts) {
    if (account.type !== 'microsoft') continue
    if (Date.now() < (nextAttempt.get(account.id) ?? 0)) continue
    try {
      await ensureValidMinecraftSession(account.id)
      nextAttempt.delete(account.id)
      failures.delete(account.id)
    } catch (error) {
      const attempt = failures.get(account.id) ?? 0
      failures.set(account.id, attempt + 1)
      nextAttempt.set(account.id, Date.now() + backoffDelay(attempt))
      mainLog.warn(`Session check failed for ${account.username}: ${(error as Error).message}`)
    }
  }
}

let maintenanceStarted = false

/**
 * Background keep-alive: a token never reaches its expiry while the launcher is
 * open, and the check after resuming from sleep renews immediately.
 */
export function startSessionMaintenance(): void {
  if (maintenanceStarted) return
  maintenanceStarted = true
  const timer = setInterval(() => void refreshAllMicrosoftAccounts(), 5 * 60 * 1000)
  timer.unref?.()
}

/** Moves tokens written by older builds into the encrypted store. */
export function migrateAccountSecrets(): void {
  const file = accountsStore.get()
  let changed = false
  const accounts = file.accounts.map((account) => {
    if (account.type === 'microsoft' && account.refreshToken) {
      saveRefreshToken(account.id, account.refreshToken)
      changed = true
      return { ...account, refreshToken: undefined }
    }
    return account
  })
  if (changed) {
    accountsStore.set({ accounts, activeId: file.activeId })
    mainLog.info('Moved stored refresh tokens to the encrypted account store')
  }
}

/**
 * Removes offline accounts written by older builds. Instances, worlds, mods
 * and settings are not touched. Returns how many accounts were removed.
 */
export function purgeOfflineAccounts(): number {
  const file = accountsStore.get()
  const microsoft = file.accounts.filter((entry) => entry.type === 'microsoft')
  const removed = file.accounts.length - microsoft.length
  // Accounts saved by older builds are already verified with Microsoft.
  const accounts = microsoft.map((entry) =>
    entry.ownsMinecraft === undefined ? { ...entry, ownsMinecraft: Boolean(entry.uuid && entry.username) } : entry
  )
  if (removed === 0 && accounts.every((entry, index) => entry === microsoft[index])) return 0
  const activeId = accounts.some((entry) => entry.id === file.activeId)
    ? file.activeId
    : (accounts[0]?.id ?? null)
  accountsStore.set({ accounts, activeId })
  if (removed > 0) {
    offlineRemovalNotice += removed
    mainLog.info(`Removed ${removed} saved offline account${removed === 1 ? '' : 's'}`)
  }
  return removed
}

export function setActiveAccount(id: string): Account | null {
  const file = accountsStore.get()
  const account = file.accounts.find((entry) => entry.id === id) ?? null
  accountsStore.set({ accounts: file.accounts, activeId: account?.id ?? null })
  return account
}

export function removeAccount(id: string): void {
  dropRefreshToken(id)
  const file = accountsStore.get()
  const accounts = file.accounts.filter((entry) => entry.id !== id)
  accountsStore.set({ accounts, activeId: file.activeId === id ? (accounts[0]?.id ?? null) : file.activeId })
}

/** The last profile the service answered, so a rate limit keeps the capes. */
const lastSkinProfile = new Map<string, SkinProfile>()

export async function getSkinProfile(): Promise<SkinProfile> {
  const account = await ensureValidMinecraftSession()
  try {
    const profile = await withUnauthorizedRetry(account, (token) => fetchMcProfile(token))
    const skin = profile.skins?.find((entry) => entry.state === 'ACTIVE')
    const url = skin?.url ?? account.skinUrl
    const capes = profile.capes ?? []
    // Cape sheets are fetched here as data URLs so no CSP or http URL can break them.
    const capeTextures = await Promise.all(capes.map((cape) => textureDataUrl(cape.url)))
    const result: SkinProfile = {
      skinUrl: url,
      textureDataUrl: await textureDataUrl(url),
      model: skin?.variant === 'SLIM' ? 'slim' : 'classic',
      source: 'microsoft',
      needsReauth: false,
      capes: capes.map((cape, index) => ({
        id: cape.id,
        alias: cape.alias,
        url: cape.url.replace(/^http:\/\//i, 'https://'),
        textureDataUrl: capeTextures[index],
        active: cape.state === 'ACTIVE'
      }))
    }
    lastSkinProfile.set(account.id, result)
    return result
  } catch (error) {
    // A rate limit or a hiccup shows the capes the last read returned instead
    // of an empty panel that blames the account. A dead session still asks
    // for a new sign-in, because the cached capes would only be half true.
    const cached = lastSkinProfile.get(account.id)
    if (cached && !(error instanceof SessionExpiredError)) {
      mainLog.warn('Reusing the last Minecraft profile: the fresh read failed', error)
      return { ...cached, needsReauth: Boolean(account.needsReauth) }
    }
    throw error
  }
}

/**
 * One place decides what a failed Minecraft call means, so the UI can show a
 * sentence the user can act on. 401 is the only answer a token renewal can
 * fix: a 400 or a 403 from the skin and cape endpoints means the request
 * itself was refused, and renewing the session would hide the real reason.
 */
/** A refused skin or cape answer, with the status kept for the UI to explain. */
class MinecraftContentError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'MinecraftContentError'
    this.status = status
  }
}

async function assertMinecraftContent(response: Response, kind: 'skin' | 'cape'): Promise<void> {
  if (response.ok) return
  const detail = (await response.text().catch(() => '')).slice(0, 400)
  mainLog.warn(`Minecraft refused the ${kind} (${response.status}): ${detail}`)
  if (response.status === 401) throw new UnauthorizedError()
  if (response.status === 404) {
    throw new MinecraftContentError(
      kind === 'cape'
        ? 'That cape is no longer on this Microsoft account. Refresh the list and try again.'
        : 'Minecraft could not find the skin service for this account. Sign in again and retry.',
      response.status
    )
  }
  if (response.status === 429) {
    throw new MinecraftContentError(
      'Minecraft allows one skin or cape change per minute, and the limit is still running. Wait a minute and try again.',
      response.status
    )
  }
  if (response.status === 400 || response.status === 403) {
    throw new MinecraftContentError(
      kind === 'skin'
        ? `Minecraft refused this skin (HTTP ${response.status}). The launcher sends a 64x64 RGBA PNG, so try again with a plain skin file.`
        : `Minecraft refused that cape (HTTP ${response.status}). It may not be available on this account any more.`,
      response.status
    )
  }
  if (response.status >= 500) {
    throw new MinecraftContentError('Minecraft is not answering right now. Try again in a moment.', response.status)
  }
  throw new MinecraftContentError(
    `Minecraft refused this change (HTTP ${response.status}). Try again, and sign in again if it keeps happening.`,
    response.status
  )
}

/**
 * Reads the profile again after a change so the account carries the new
 * texture. A failure here must never turn a finished upload into an error.
 */
async function refreshStoredSkin(accountId: string): Promise<void> {
  try {
    const current = await ensureValidMinecraftSession(accountId)
    if (!current.accessToken) return
    const profile = await fetchMcProfile(current.accessToken)
    const skinUrl = profile.skins?.find((skin) => skin.state === 'ACTIVE')?.url
    const file = accountsStore.get()
    accountsStore.set({
      accounts: file.accounts.map((entry) =>
        entry.id === accountId ? { ...entry, skinUrl: skinUrl ?? entry.skinUrl } : entry
      ),
      activeId: file.activeId
    })
  } catch (error) {
    mainLog.warn('Could not refresh the skin URL after the upload', error)
  }
}

/**
 * Maps every way a skin upload can fail to one code the UI knows how to
 * explain, and never to a raw IPC string. 401 is the only answer a token
 * renewal fixes; the rest keep their own sentence.
 */
function skinFailure(failure: unknown): SkinUploadResult {
  const status = failure instanceof MinecraftContentError ? failure.status : undefined
  const message = failure instanceof Error ? failure.message : ''
  if (failure instanceof UnauthorizedError || failure instanceof SessionExpiredError || status === 401) {
    return {
      ok: false,
      code: 'session',
      message: 'Your Microsoft session expired. Sign in again from the account menu and retry.'
    }
  }
  if (failure instanceof TransientError) {
    return { ok: false, code: 'network', message: message || 'Microsoft is unreachable right now. Try again in a moment.' }
  }
  if (status === 429) {
    return {
      ok: false,
      code: 'rate-limit',
      message: 'Minecraft allows one skin change per minute. Wait a minute and try again.'
    }
  }
  if (status === 400) {
    return {
      ok: false,
      code: 'invalid-image',
      message: 'Minecraft refused this image. A skin has to be a 64x64 PNG with the full layout.'
    }
  }
  if (status === 403) {
    return {
      ok: false,
      code: 'refused',
      message: 'Minecraft refused this change for this account. Sign in again and retry.'
    }
  }
  if (status === 404) {
    return {
      ok: false,
      code: 'session',
      message: 'Minecraft could not find the skin service for this profile. Sign in again and retry.'
    }
  }
  if (status !== undefined && status >= 500) {
    return { ok: false, code: 'network', message: 'Minecraft is not answering right now. Try again in a moment.' }
  }
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EAI_AGAIN|fetch failed|network/i.test(message)) {
    return {
      ok: false,
      code: 'network',
      message: 'No internet connection. Check your network and try again.'
    }
  }
  return {
    ok: false,
    code: 'unknown',
    message: message || 'Minecraft did not accept this skin. Try again in a moment.'
  }
}

export async function uploadSkin(dataUrl: string, model: 'classic' | 'slim'): Promise<SkinUploadResult> {
  let account: Account
  try {
    account = await ensureValidMinecraftSession()
  } catch (failure) {
    return skinFailure(failure)
  }
  // Normalizing here means the API always receives a real 64x64 RGBA PNG and
  // an invalid file is refused before anything is sent.
  let buffer: Buffer
  try {
    buffer = decodeSkinPng(dataUrl)
  } catch {
    return {
      ok: false,
      code: 'invalid-image',
      message: 'That file is not a skin Minecraft accepts. Export it as a 64x64 PNG (64x32 and HD sheets are converted automatically).'
    }
  }
  if (!buffer.length) {
    return { ok: false, code: 'invalid-image', message: 'That skin file is empty.' }
  }
  const previous = account.skinUrl
  const send = async (token: string): Promise<void> => {
    // The skin service answers POST, not PUT: a PUT is refused with HTTP 405,
    // which is the error the renderer used to show as "Error invoking remote
    // method". Multipart `variant` + `file` is the documented upload form.
    const response = await fetchWithRetry(
      `${MC_PROFILE_URL}/skins`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        // A fresh FormData per attempt: a retried body is never reused.
        body: () => {
          const form = new FormData()
          form.append('variant', model)
          form.append('file', new Blob([buffer], { type: 'image/png' }), 'skin.png')
          return form
        }
      },
      2,
      20_000
    )
    await assertMinecraftContent(response, 'skin')
  }
  try {
    await withUnauthorizedRetry(account, send)
  } catch (failure) {
    mainLog.warn('Skin upload failed', failure)
    return skinFailure(failure)
  }
  // The avatar is cached by texture URL, so the old entry must go.
  invalidateFaceCache(previous)
  invalidateFaceCache(account.skinUrl)
  // Re-reads the profile so the account carries the new texture right away.
  await refreshStoredSkin(account.id)
  return { ok: true, code: 'ok', message: 'Skin applied to Minecraft' }
}

/** A null cape removes the equipped one: the API answers DELETE, not PUT. */
export async function setActiveCape(capeId: string | null): Promise<void> {
  const account = await ensureValidMinecraftSession()
  const send = async (token: string): Promise<void> => {
    const response = capeId
      ? await fetchWithRetry(
          `${MC_PROFILE_URL}/capes/active`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ capeId })
          },
          2,
          20_000
        )
      : await fetchWithRetry(
          `${MC_PROFILE_URL}/capes/active`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
          2,
          20_000
        )
    await assertMinecraftContent(response, 'cape')
  }
  await withUnauthorizedRetry(account, send)
}
