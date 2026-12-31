import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA_DIR, ensureDir } from './paths'
import { skinsStore } from './store'
import { fetchWithRetry } from './net'
import { mainLog } from './logger'
import { normalizeSkinDataUrl, normalizeSkinPng } from './skinImage'
import type { Account, SkinLibraryEntry } from '../shared/types'

const SKINS_DIR = path.join(DATA_DIR, 'skins')

export type SkinModel = 'classic' | 'slim'

/**
 * Every skin is normalized to 64x64 RGBA before it reaches the library, the
 * disk or the Minecraft API. Legacy 64x32 files are converted and HD sheets
 * are resized without smoothing.
 */
export function decodeSkinPng(dataUrl: string): Buffer {
  return normalizeSkinDataUrl(dataUrl).buffer
}

export function assertSkinPng(buffer: Buffer): void {
  normalizeSkinPng(buffer)
}

/** Skin texture for account avatars, cached per remote URL. */
const faceCache = new Map<string, string>()

/**
 * Drops a cached avatar after the skin changed. Without this the head kept
 * showing the previous texture until the launcher was restarted.
 */
export function invalidateFaceCache(url?: string): void {
  if (!url) {
    faceCache.clear()
    return
  }
  faceCache.delete(url)
}

export async function accountFaceData(account: Account): Promise<string | undefined> {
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

/** Writes exactly the 64x64 PNG Minecraft accepts, never the raw upload. */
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

function cleanName(name: string | undefined, fallback: string): string {
  return name?.trim().slice(0, 48) || fallback
}

/** Shared Microsoft skin library. */
export function accountSkinLibrary(account: Account | null): SkinLibraryEntry[] {
  if (!account) return []
  return skinsStore.get().filter((entry) => !entry.accountId)
}

export function renameSkin(id: string, name: string): SkinLibraryEntry[] {
  skinsStore.set(
    skinsStore.get().map((entry) => (entry.id === id ? { ...entry, name: cleanName(name, 'Untitled skin') } : entry))
  )
  return skinsStore.get().filter((item) => !item.accountId)
}

export function setSkinModel(id: string, model: SkinModel): void {
  skinsStore.set(skinsStore.get().map((entry) => (entry.id === id ? { ...entry, model } : entry)))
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
