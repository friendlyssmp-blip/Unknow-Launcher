import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import { DATA_DIR, ensureDir } from './paths'
import { mainLog } from './logger'

/**
 * Microsoft refresh tokens live here, encrypted with the OS keychain through
 * Electron safeStorage (DPAPI on Windows, Keychain on macOS). accounts.json
 * never holds a token in plain text: it only keeps the profile and the expiry.
 *
 * When the OS cannot encrypt, the token is kept in memory for the current run
 * instead of being written unprotected; the user simply signs in again next
 * time, which is the safe failure.
 */

const FILE = path.join(DATA_DIR, 'account-secrets.json')
const memory = new Map<string, string>()

function readFile(): Record<string, string> {
  try {
    if (!fs.existsSync(FILE)) return {}
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf-8')) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed as Record<string, string>
  } catch (error) {
    mainLog.warn('Could not read the encrypted account store', error)
    return {}
  }
}

function writeFile(value: Record<string, string>): void {
  try {
    ensureDir(path.dirname(FILE))
    const tmp = `${FILE}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8')
    fs.renameSync(tmp, FILE)
  } catch (error) {
    mainLog.warn('Could not write the encrypted account store', error)
  }
}

function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function saveRefreshToken(accountId: string, token: string): void {
  if (!token) return
  if (!encryptionAvailable()) {
    memory.set(accountId, token)
    mainLog.warn('OS encryption is unavailable; the refresh token is kept in memory for this session only')
    return
  }
  try {
    const encrypted = safeStorage.encryptString(token).toString('base64')
    writeFile({ ...readFile(), [accountId]: encrypted })
    memory.delete(accountId)
  } catch (error) {
    memory.set(accountId, token)
    mainLog.warn('Could not encrypt the refresh token; keeping it in memory', error)
  }
}

export function readRefreshToken(accountId: string): string | undefined {
  const cached = memory.get(accountId)
  if (cached) return cached
  if (!encryptionAvailable()) return undefined
  const stored = readFile()[accountId]
  if (!stored) return undefined
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch (error) {
    mainLog.warn('Could not decrypt the stored refresh token; a new sign-in is required', error)
    return undefined
  }
}

export function dropRefreshToken(accountId: string): void {
  memory.delete(accountId)
  const file = readFile()
  if (!(accountId in file)) return
  delete file[accountId]
  writeFile(file)
}
