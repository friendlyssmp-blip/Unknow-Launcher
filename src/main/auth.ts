import crypto from 'node:crypto'
import { accountsStore, getActiveAccount } from './store'
import { offlineUuid } from './minecraft'
import { fetchJson } from './net'
import { mainLog } from './logger'
import type { Account, DeviceCodeInfo, SkinProfile } from '../shared/types'
import { DEFAULT_MS_CLIENT_ID } from '../shared/msClientId'

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MC_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'
const SCOPE = 'XboxLive.signin offline_access'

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

export function hasMicrosoftConfig(): boolean {
  return Boolean(resolveClientId())
}

let signInCancelled = false

/** Aborts an in-flight device code sign-in from the UI. */
export function cancelMicrosoftSignIn(): void {
  signInCancelled = true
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
  const response = await fetch(MC_PROFILE_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }
  })
  if (response.status === 404) {
    throw new Error('This Microsoft account does not own Minecraft: Java Edition.')
  }
  if (!response.ok) throw new Error('Could not load your Minecraft profile.')
  return (await response.json()) as McProfile
}

function toAccount(profile: McProfile, tokens: TokenResponse, previousId?: string): Account {
  const skin = profile.skins?.find((entry) => entry.state === 'ACTIVE') ?? profile.skins?.[0]
  return {
    id: previousId ?? profile.id,
    type: 'microsoft',
    username: profile.name,
    uuid: profile.id,
    skinUrl: skin?.url,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000 - 60_000,
    xuid: (tokens as unknown as { xuid?: string }).xuid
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
  const profile = await fetchMcProfile(mc.access_token)
  const account = toAccount(profile, { ...mc, refresh_token: tokens.refresh_token })

  const file = accountsStore.get()
  const existing = file.accounts.findIndex((entry) => entry.uuid === account.uuid)
  const accounts = [...file.accounts]
  if (existing >= 0) accounts[existing] = account
  else accounts.push(account)
  accountsStore.set({ accounts, activeId: account.id })
  mainLog.info(`Signed in as ${account.username}`)
  return account
}

export async function refreshAccount(account: Account): Promise<Account> {
  if (account.type === 'offline') return account
  if (account.expiresAt && account.expiresAt > Date.now() + 30_000) return account
  if (!account.refreshToken) throw new Error('Your session expired. Please sign in again.')

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId(),
      refresh_token: account.refreshToken,
      scope: SCOPE
    })
  })
  if (!response.ok) throw new Error('Your Microsoft session expired. Please sign in again.')
  const tokens = (await response.json()) as TokenResponse
  const xbl = await authenticateXboxLive(tokens.access_token)
  const xsts = await authorizeXsts(xbl.token)
  const mc = await loginMinecraft(xsts)
  const profile = await fetchMcProfile(mc.access_token)
  const updated = toAccount(profile, { ...mc, refresh_token: tokens.refresh_token ?? account.refreshToken }, account.id)

  const file = accountsStore.get()
  accountsStore.set({
    accounts: file.accounts.map((entry) => (entry.id === account.id ? updated : entry)),
    activeId: file.activeId
  })
  return updated
}

export function addOfflineAccount(username: string): Account {
  const name = username.trim()
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    throw new Error('Offline username must be 3-16 characters (letters, numbers and underscores).')
  }
  const account: Account = {
    id: `offline-${crypto.randomUUID()}`,
    type: 'offline',
    username: name,
    uuid: offlineUuid(name)
  }
  const file = accountsStore.get()
  accountsStore.set({ accounts: [...file.accounts, account], activeId: account.id })
  return account
}

export function setActiveAccount(id: string): Account | null {
  const file = accountsStore.get()
  const account = file.accounts.find((entry) => entry.id === id) ?? null
  accountsStore.set({ accounts: file.accounts, activeId: account?.id ?? null })
  return account
}

export function removeAccount(id: string): void {
  const file = accountsStore.get()
  const accounts = file.accounts.filter((entry) => entry.id !== id)
  accountsStore.set({ accounts, activeId: file.activeId === id ? (accounts[0]?.id ?? null) : file.activeId })
}

export async function getValidAccount(): Promise<Account> {
  const account = getActiveAccount()
  if (!account) throw new Error('No account selected. Add an account in the top bar first.')
  return refreshAccount(account)
}

export async function getSkinProfile(): Promise<SkinProfile> {
  const account = await getValidAccount()
  if (account.type === 'offline') {
    const fallback: SkinProfile = { model: 'classic', capes: [] }
    return fallback
  }
  const profile = await fetchMcProfile(account.accessToken!)
  const skin = profile.skins?.find((entry) => entry.state === 'ACTIVE')
  return {
    skinUrl: skin?.url ?? account.skinUrl,
    model: skin?.variant === 'SLIM' ? 'slim' : 'classic',
    capes: (profile.capes ?? []).map((cape) => ({
      id: cape.id,
      alias: cape.alias,
      url: cape.url,
      active: cape.state === 'ACTIVE'
    }))
  }
}

export async function uploadSkin(dataUrl: string, model: 'classic' | 'slim'): Promise<void> {
  const account = await getValidAccount()
  if (account.type === 'offline') throw new Error('Skins require a Microsoft account.')
  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '')
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.length > 24 * 1024) throw new Error('Skin files must be smaller than 24 KB.')
  const form = new FormData()
  form.append('variant', model)
  form.append('file', new Blob([buffer], { type: 'image/png' }), 'skin.png')
  const response = await fetch(`${MC_PROFILE_URL}/skins`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${account.accessToken}` },
    body: form
  })
  if (!response.ok) throw new Error('Minecraft rejected this skin file. Use a valid 64x64 PNG.')
  const profile = await fetchMcProfile(account.accessToken!)
  const file = accountsStore.get()
  accountsStore.set({
    accounts: file.accounts.map((entry) =>
      entry.id === account.id
        ? { ...entry, skinUrl: profile.skins?.find((skin) => skin.state === 'ACTIVE')?.url ?? entry.skinUrl }
        : entry
    ),
    activeId: file.activeId
  })
}

export async function setActiveCape(capeId: string): Promise<void> {
  const account = await getValidAccount()
  if (account.type === 'offline') throw new Error('Capes require a Microsoft account.')
  const response = await fetch(`${MC_PROFILE_URL}/capes/active`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ capeId })
  })
  if (!response.ok) throw new Error('Could not equip that cape.')
}
