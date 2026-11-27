import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'

app.setName('UnknowLauncher')

export const DATA_DIR = app.getPath('userData')
export const CACHE_DIR = path.join(DATA_DIR, 'cache')
export const LOGS_DIR = path.join(DATA_DIR, 'logs')
export const RUNTIMES_DIR = path.join(DATA_DIR, 'java')
export const DEFAULT_INSTANCES_DIR = path.join(DATA_DIR, 'instances')
export const VERSIONS_DIR = path.join(DATA_DIR, 'minecraft', 'versions')
export const LIBRARIES_DIR = path.join(DATA_DIR, 'minecraft', 'libraries')
export const ASSETS_DIR = path.join(DATA_DIR, 'minecraft', 'assets')
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups')

let customInstancesDir: string | null = null
let customCacheDir: string | null = null

export function setInstancesDir(dir: string | null): void {
  customInstancesDir = dir || null
}

export function setCacheDir(dir: string | null): void {
  customCacheDir = dir || null
}

export function instancesDir(): string {
  return customInstancesDir || DEFAULT_INSTANCES_DIR
}

export function cacheDir(): string {
  return customCacheDir || CACHE_DIR
}

export function instanceDir(id: string): string {
  return path.join(instancesDir(), id)
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function ensureBaseDirs(): void {
  for (const dir of [
    DATA_DIR,
    cacheDir(),
    LOGS_DIR,
    RUNTIMES_DIR,
    instancesDir(),
    VERSIONS_DIR,
    LIBRARIES_DIR,
    ASSETS_DIR,
    BACKUPS_DIR
  ]) {
    ensureDir(dir)
  }
}

export function safeJoin(base: string, target: string): string {
  const resolved = path.resolve(base, target)
  const normalizedBase = path.resolve(base)
  if (!resolved.startsWith(normalizedBase)) throw new Error('Path escapes the target directory')
  return resolved
}
