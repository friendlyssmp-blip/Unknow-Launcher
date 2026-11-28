import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import AdmZip from 'adm-zip'
import { DATA_DIR, ensureDir, instanceDir } from './paths'
import { offlineSkinsStore, skinsStore } from './store'
import { fetchWithRetry } from './net'
import { mainLog } from './logger'
import type { Account, Instance, SkinLibraryEntry, SkinProfile } from '../shared/types'

const SKINS_DIR = path.join(DATA_DIR, 'skins')
const OFFLINE_DIR = path.join(SKINS_DIR, 'offline')
const PACKS_DIR = path.join(SKINS_DIR, 'packs')
const PACK_FILE = 'unknow-offline-skin.zip'
const PNG_SIGNATURE = '89504e470d0a1a0a'

export type SkinModel = 'classic' | 'slim'

/** Decodes and size-checks a PNG so we never write junk into the library. */
export function decodeSkinPng(dataUrl: string): Buffer {
  const match = /^data:image\/png;base64,(.+)$/i.exec(dataUrl.trim())
  if (!match) throw new Error('Skins must be PNG images.')
  const buffer = Buffer.from(match[1], 'base64')
  assertSkinPng(buffer)
  return buffer
}

/** Validates PNG signature and the 64x64 / 64x32 player skin dimensions. */
export function assertSkinPng(buffer: Buffer): void {
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) {
    throw new Error('That file is not a PNG image.')
  }
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  if (width !== 64 || (height !== 64 && height !== 32)) {
    throw new Error('Skin files must be 64x64 or 64x32 PNGs.')
  }
}

/** Skin texture for account avatars, cached per remote URL. */
const faceCache = new Map<string, string>()

export async function accountFaceData(account: Account): Promise<string | undefined> {
  if (account.type === 'offline') {
    const skin = getEquippedOfflineSkin(account.id)
    if (!skin) return undefined
    return skin.file ? dataUrlFromFile(skin.file) : skin.dataUrl
  }
  if (!account.skinUrl) return undefined
  const cached = faceCache.get(account.skinUrl)
  if (cached) return cached
  try {
    const response = await fetchWithRetry(account.skinUrl, {}, 1, 8000)
    if (!response.ok) return undefined
    const buffer = Buffer.from(await response.arrayBuffer())
    const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`
    faceCache.set(account.skinUrl, dataUrl)
    return dataUrl
  } catch {
    return undefined
  }
}

/** Writes the texture the preview shows as a PNG on disk. */
export function saveSkinFile(dataUrl: string, target: string): void {
  fs.writeFileSync(target, decodeSkinPng(dataUrl))
}

export function mediaUrl(file: string): string {
  return `unknow://media/${encodeURIComponent(file)}`
}

function dataUrlFromFile(file: string): string | undefined {
  try {
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`
  } catch {
    return undefined
  }
}

function offlineDir(accountId: string): string {
  return ensureDir(path.join(OFFLINE_DIR, accountId))
}

function cleanName(name: string | undefined, fallback: string): string {
  return name?.trim().slice(0, 48) || fallback
}

export function listOfflineSkins(accountId: string): SkinLibraryEntry[] {
  return skinsStore.get().filter((entry) => entry.accountId === accountId)
}

function equippedId(accountId: string): string | undefined {
  return offlineSkinsStore.get()[accountId]
}

function offlineLibrary(accountId: string): SkinLibraryEntry[] {
  const active = equippedId(accountId)
  return listOfflineSkins(accountId).map((entry) => ({ ...entry, equipped: entry.id === active }))
}

/** Library for the active account: offline entries are per account, Microsoft ones are shared. */
export function accountSkinLibrary(account: Account | null): SkinLibraryEntry[] {
  if (!account) return []
  if (account.type === 'offline') return offlineLibrary(account.id)
  return skinsStore.get().filter((entry) => !entry.accountId)
}

export function saveOfflineSkin(
  accountId: string,
  input: { name?: string; model: SkinModel; dataUrl: string }
): SkinLibraryEntry[] {
  const buffer = decodeSkinPng(input.dataUrl)
  const id = `local-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  const file = path.join(offlineDir(accountId), `${id}.png`)
  fs.writeFileSync(file, buffer)
  const entry: SkinLibraryEntry = {
    id,
    name: cleanName(input.name, `Skin ${listOfflineSkins(accountId).length + 1}`),
    model: input.model,
    file,
    accountId,
    createdAt: Date.now()
  }
  skinsStore.set([entry, ...skinsStore.get()])
  // First skin becomes the equipped one so the account is never left blank.
  if (!equippedId(accountId)) offlineSkinsStore.set({ ...offlineSkinsStore.get(), [accountId]: id })
  return offlineLibrary(accountId)
}

export function deleteOfflineSkin(accountId: string, id: string): SkinLibraryEntry[] {
  const entry = skinsStore.get().find((item) => item.id === id && item.accountId === accountId)
  if (!entry) return offlineLibrary(accountId)
  if (entry.file) fs.rmSync(entry.file, { force: true })
  skinsStore.set(skinsStore.get().filter((item) => item.id !== id))
  if (equippedId(accountId) === id) {
    const next = listOfflineSkins(accountId)[0]
    const state = { ...offlineSkinsStore.get() }
    if (next) state[accountId] = next.id
    else delete state[accountId]
    offlineSkinsStore.set(state)
  }
  return offlineLibrary(accountId)
}

export function renameSkin(id: string, name: string): SkinLibraryEntry[] {
  skinsStore.set(
    skinsStore.get().map((entry) => (entry.id === id ? { ...entry, name: cleanName(name, 'Untitled skin') } : entry))
  )
  const entry = skinsStore.get().find((item) => item.id === id)
  return entry?.accountId ? offlineLibrary(entry.accountId) : skinsStore.get().filter((item) => !item.accountId)
}

export function setSkinModel(id: string, model: SkinModel): void {
  skinsStore.set(skinsStore.get().map((entry) => (entry.id === id ? { ...entry, model } : entry)))
}

export function equipOfflineSkin(accountId: string, id: string): SkinLibraryEntry[] {
  const entry = skinsStore.get().find((item) => item.id === id && item.accountId === accountId)
  if (!entry) throw new Error('That skin is not part of this account library.')
  offlineSkinsStore.set({ ...offlineSkinsStore.get(), [accountId]: id })
  return offlineLibrary(accountId)
}

export function getEquippedOfflineSkin(accountId: string): SkinLibraryEntry | null {
  const id = equippedId(accountId)
  if (!id) return null
  return skinsStore.get().find((entry) => entry.id === id && entry.accountId === accountId) ?? null
}

/** Texture as a data URL for skinview3d, avoiding tainted canvases entirely. */
export function skinEntryTexture(id: string): string | undefined {
  const entry = skinsStore.get().find((item) => item.id === id)
  if (!entry) return undefined
  if (entry.dataUrl) return entry.dataUrl
  if (entry.file) return dataUrlFromFile(entry.file)
  return undefined
}

export function skinEntryFile(id: string): string | undefined {
  return skinsStore.get().find((entry) => entry.id === id)?.file
}

export function getOfflineSkinProfile(account: Account): SkinProfile {
  const skin = getEquippedOfflineSkin(account.id)
  const texture = skin?.id ? skinEntryTexture(skin.id) : undefined
  return {
    skinUrl: skin?.file ? mediaUrl(skin.file) : undefined,
    textureDataUrl: texture,
    model: skin?.model ?? 'classic',
    source: 'local',
    capes: []
  }
}

/**
 * Offline accounts have no skin service, so the equipped skin is shipped as a
 * tiny resource pack that replaces the default Steve/Alex textures. It is
 * enabled in options.txt and only touches our own pack entry.
 */
export function applyOfflineSkin(instance: Instance, account: Account): void {
  if (account.type !== 'offline') return
  const skin = getEquippedOfflineSkin(account.id)
  if (!skin?.file || !fs.existsSync(skin.file)) return
  try {
    const pack = buildPack(account.id, skin)
    const gameDir = instanceDir(instance.folder ?? instance.id)
    const packsDir = ensureDir(path.join(gameDir, 'resourcepacks'))
    fs.copyFileSync(pack, path.join(packsDir, PACK_FILE))
    enablePack(gameDir)
  } catch (error) {
    mainLog.warn('Could not apply the offline skin pack', error)
  }
}

function buildPack(accountId: string, skin: SkinLibraryEntry): string {
  const target = path.join(ensureDir(PACKS_DIR), `${accountId}.zip`)
  const zip = new AdmZip()
  const meta = {
    pack: {
      pack_format: 15,
      description: 'Unknow Launcher offline skin',
      supported_formats: [1, 99]
    }
  }
  zip.addFile('pack.mcmeta', Buffer.from(JSON.stringify(meta)))
  const texture = fs.readFileSync(skin.file!)
  const targets =
    skin.model === 'slim'
      ? ['assets/minecraft/textures/entity/player/slim/alex.png', 'assets/minecraft/textures/entity/alex.png']
      : ['assets/minecraft/textures/entity/player/wide/steve.png', 'assets/minecraft/textures/entity/steve.png']
  for (const entry of targets) zip.addFile(entry, texture)
  zip.writeZip(target)
  return target
}

/** Adds our pack to resourcePacks without dropping the player's own packs. */
function enablePack(gameDir: string): void {
  const optionsFile = path.join(gameDir, 'options.txt')
  const lines = fs.existsSync(optionsFile) ? fs.readFileSync(optionsFile, 'utf-8').split(/\r?\n/) : []
  const key = 'resourcePacks:'
  const entry = `"file/${PACK_FILE}"`
  const index = lines.findIndex((line) => line.trimStart().startsWith(key))
  if (index < 0) {
    lines.push(`${key}[${entry}]`)
  } else {
    const value = lines[index].trimStart().slice(key.length)
    if (!value.includes(entry)) {
      const close = value.lastIndexOf(']')
      const inner = close >= 0 ? value.slice(0, close) : value
      const trimmed = inner.replace(/,\s*$/, '')
      lines[index] = `${key}${trimmed === '[' || trimmed === '' ? `[${entry}]` : `${trimmed},${entry}]`}`
    }
  }
  fs.writeFileSync(optionsFile, lines.join('\n'), 'utf-8')
}
