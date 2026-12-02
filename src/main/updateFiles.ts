import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import semver from 'semver'

/**
 * Helpers for the self-update path. They are pure enough to run in the test
 * suite (no electron import) so the parts that must never fail silently --
 * verifying the downloaded installer, deciding whether an update landed and
 * relaunching the app -- are covered without installing anything.
 */

/** What the launcher remembers about an update it is about to install. */
export interface PendingUpdate {
  /** Version that requested the update. */
  from: string
  /** Version the installer should leave in place. */
  to: string
  at: number
}

export function parsePendingUpdate(raw: string | undefined): PendingUpdate | null {
  if (!raw?.trim()) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PendingUpdate>
    if (typeof parsed.to !== 'string' || !semver.valid(parsed.to)) return null
    if (typeof parsed.from !== 'string' || !semver.valid(parsed.from)) return null
    return { from: parsed.from, to: parsed.to, at: typeof parsed.at === 'number' ? parsed.at : 0 }
  } catch {
    return null
  }
}

export function serializePendingUpdate(pending: PendingUpdate): string {
  return JSON.stringify(pending, null, 2)
}

/**
 * True while the running build is older than the version an attempt targeted,
 * which means the installer never replaced the files.
 */
export function isUpdateStillPending(current: string, target: string): boolean {
  if (!semver.valid(current) || !semver.valid(target)) return false
  return semver.lt(current, target)
}

export interface InstallerExpectation {
  size?: number
  sha512?: string
}

export interface InstallerCheck {
  ok: boolean
  reason?: string
}

async function sha512File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512')
    const stream = fs.createReadStream(file)
    stream.on('error', reject)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('base64')))
  })
}

/**
 * A truncated or corrupt download is the classic reason an update fails in
 * silence: the setup starts, half the files are missing and nothing explains
 * why. Size and sha512 from `latest.yml` must match before anything is closed.
 */
export async function verifyInstaller(file: string, expected: InstallerExpectation): Promise<InstallerCheck> {
  let stat: fs.Stats
  try {
    stat = await fs.promises.stat(file)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { ok: false, reason: code === 'ENOENT' ? 'the installer is missing' : `the installer cannot be read (${code ?? 'unknown error'})` }
  }
  if (!stat.isFile() || stat.size === 0) return { ok: false, reason: 'the installer file is empty' }
  if (expected.size && stat.size !== expected.size) {
    return { ok: false, reason: `the installer is ${stat.size} bytes, latest.yml says ${expected.size}` }
  }
  if (!expected.sha512) return { ok: true }
  let actual: string
  try {
    actual = await sha512File(file)
  } catch (error) {
    return { ok: false, reason: `the checksum could not be read (${error instanceof Error ? error.message : 'unknown error'})` }
  }
  if (actual !== expected.sha512) return { ok: false, reason: 'the installer checksum does not match latest.yml' }
  return { ok: true }
}

/**
 * Relaunch guard. It is the launcher binary itself in a headless mode
 * (`--watchdog-run`): no generated batch script, no process-list polling
 * through a shell and nothing that can allocate a console window. Every wait
 * is bounded, so the guard always ends with a logged reason instead of
 * retrying forever.
 */
export const WATCHDOG_FLAG = '--watchdog-run'
/** A relaunch of the same version blocks another guard for this long. */
export const WATCHDOG_STATE_WINDOW = 10 * 60_000
/** A lock older than this is abandoned, even if its pid was reused. */
export const WATCHDOG_LOCK_WINDOW = 30 * 60_000
const WATCHDOG_POLL_MS = 1000
const WATCHDOG_LAUNCHER_WAIT_MS = 120_000
const WATCHDOG_SETUP_WAIT_MS = 10 * 60_000
const WATCHDOG_SETTLE_MS = 2500

export interface WatchdogState {
  target: string
  at: number
  launched: boolean
}

export interface WatchdogLock {
  pid: number
  target: string
  at: number
}

export interface WatchdogRequest {
  /** Launcher process the guard waits for. */
  launcherPid: number
  /** Installed launcher to reopen. */
  exePath: string
  /** Setup process to wait for; 0 when it could not be started. */
  setupPid: number
  target: string
  userData: string
  logsDir: string
  /** Executable hosting the guard: the launcher binary in headless mode. */
  host: string
}

export interface WatchdogDecision {
  arm: boolean
  reason?: string
}

function watchdogLockPath(userData: string): string {
  return path.join(userData, 'update-watchdog.lock')
}

function watchdogStatePath(userData: string): string {
  return path.join(userData, 'update-watchdog.json')
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T
  } catch {
    return null
  }
}

export function appendWatchdogLog(dir: string, line: string): void {
  try {
    fs.appendFileSync(path.join(dir, 'watchdog.log'), `${new Date().toISOString()} ${line}\n`, 'utf-8')
  } catch {
    // The guard must never fail on its own log.
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function readWatchdogState(userData: string): WatchdogState | null {
  const parsed = readJson<Partial<WatchdogState>>(watchdogStatePath(userData))
  if (!parsed || typeof parsed.target !== 'string' || typeof parsed.at !== 'number') return null
  return { target: parsed.target, at: parsed.at, launched: Boolean(parsed.launched) }
}

export function readWatchdogLock(userData: string): WatchdogLock | null {
  const parsed = readJson<Partial<WatchdogLock>>(watchdogLockPath(userData))
  if (!parsed || typeof parsed.pid !== 'number' || typeof parsed.target !== 'string') return null
  return { pid: parsed.pid, target: parsed.target, at: typeof parsed.at === 'number' ? parsed.at : 0 }
}

function writeWatchdogState(userData: string, state: WatchdogState, log: (line: string) => void): void {
  try {
    fs.writeFileSync(watchdogStatePath(userData), JSON.stringify(state, null, 2), 'utf-8')
  } catch (error) {
    log(`could not save the guard state: ${describe(error)}`)
  }
}

function writeWatchdogLock(userData: string, lock: WatchdogLock): void {
  fs.writeFileSync(watchdogLockPath(userData), JSON.stringify(lock, null, 2), 'utf-8')
}

function clearWatchdogLock(userData: string): void {
  try {
    fs.rmSync(watchdogLockPath(userData), { force: true })
  } catch {
    // Leftover locks expire on their own
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True when this version was already reopened, so a second guard would loop. */
export function shouldSkipWatchdog(state: WatchdogState | null, target: string, now: number): boolean {
  if (!state || !state.launched) return false
  return state.target === target && now - state.at < WATCHDOG_STATE_WINDOW
}

/** One guard per update: no second waiter, no second relaunch of a version. */
export function decideWatchdog(
  state: WatchdogState | null,
  lock: WatchdogLock | null,
  target: string,
  now: number,
  isAlive: (pid: number) => boolean = isProcessAlive
): WatchdogDecision {
  if (shouldSkipWatchdog(state, target, now)) {
    return { arm: false, reason: `the launcher was already reopened for ${target}` }
  }
  if (lock && lock.target === target && now - lock.at < WATCHDOG_LOCK_WINDOW && isAlive(lock.pid)) {
    return { arm: false, reason: `guard ${lock.pid} is already waiting for ${target}` }
  }
  return { arm: true }
}

export function isWatchdogRun(argv: string[]): boolean {
  return argv.includes(WATCHDOG_FLAG)
}

export function serializeWatchdogRequest(request: WatchdogRequest): string {
  return JSON.stringify(request)
}

export function parseWatchdogArgs(argv: string[]): WatchdogRequest | null {
  const index = argv.indexOf(WATCHDOG_FLAG)
  const raw = index >= 0 ? argv[index + 1] : undefined
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<WatchdogRequest>
    if (typeof parsed.exePath !== 'string' || !parsed.exePath) return null
    if (typeof parsed.target !== 'string' || !semver.valid(parsed.target)) return null
    if (typeof parsed.userData !== 'string' || !parsed.userData) return null
    if (typeof parsed.logsDir !== 'string' || !parsed.logsDir) return null
    if (typeof parsed.launcherPid !== 'number' || parsed.launcherPid <= 0) return null
    return {
      launcherPid: parsed.launcherPid,
      exePath: parsed.exePath,
      setupPid: typeof parsed.setupPid === 'number' && parsed.setupPid > 0 ? parsed.setupPid : 0,
      target: parsed.target,
      userData: parsed.userData,
      logsDir: parsed.logsDir,
      host: typeof parsed.host === 'string' ? parsed.host : ''
    }
  } catch {
    return null
  }
}

/**
 * Arms the guard before the launcher quits. The child is the launcher binary in
 * headless mode: a GUI executable never opens a console, so no window can
 * appear and no shell is involved.
 */
export function armWatchdog(request: WatchdogRequest): WatchdogDecision {
  const now = Date.now()
  const decision = decideWatchdog(readWatchdogState(request.userData), readWatchdogLock(request.userData), request.target, now)
  if (!decision.arm) return decision
  try {
    writeWatchdogLock(request.userData, { pid: request.launcherPid, target: request.target, at: now })
    const child = spawn(request.host, [WATCHDOG_FLAG, serializeWatchdogRequest(request)], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    })
    child.on('error', (error) => appendWatchdogLog(request.logsDir, `guard could not start: ${describe(error)}`))
    child.unref()
    appendWatchdogLog(
      request.logsDir,
      `guard armed for ${request.target} (launcher pid ${request.launcherPid}, setup pid ${request.setupPid || 'unknown'})`
    )
    return { arm: true }
  } catch (error) {
    appendWatchdogLog(request.logsDir, `guard could not be armed: ${describe(error)}`)
    clearWatchdogLock(request.userData)
    return { arm: false, reason: 'the relaunch guard could not be started' }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitUntilGone(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true
    await sleep(WATCHDOG_POLL_MS)
  }
  return !isProcessAlive(pid)
}

function reopenLauncher(exePath: string, log: (line: string) => void): boolean {
  try {
    const child = spawn(exePath, ['--updated'], { detached: true, stdio: 'ignore', windowsHide: false })
    child.on('error', (error) => log(`the launcher could not be reopened: ${describe(error)}`))
    child.unref()
    log(`launcher reopened: ${exePath}`)
    return true
  } catch (error) {
    log(`the launcher could not be reopened: ${describe(error)}`)
    return false
  }
}

/**
 * Headless guard process. It waits once for the launcher and the setup, then
 * reopens the launcher once, and always ends: hitting a limit stops it with a
 * logged reason instead of retrying forever.
 */
export async function runWatchdog(argv: string[]): Promise<void> {
  const request = parseWatchdogArgs(argv)
  if (!request) {
    console.warn('The relaunch guard received an incomplete request')
    return
  }
  const log = (line: string): void => appendWatchdogLog(request.logsDir, line)
  const state = readWatchdogState(request.userData)
  if (shouldSkipWatchdog(state, request.target, Date.now())) {
    log(`this update already reopened the launcher; stopping the extra guard`)
    return
  }
  const lock = readWatchdogLock(request.userData)
  // The lock written while arming carries the launcher pid, not a guard's: a
  // guard must not mistake it for a second guard and quit immediately.
  if (
    lock &&
    lock.pid !== process.pid &&
    lock.pid !== request.launcherPid &&
    isProcessAlive(lock.pid)
  ) {
    log(`guard ${lock.pid} is already waiting for ${lock.target}; this one stops`)
    return
  }
  try {
    writeWatchdogLock(request.userData, { pid: process.pid, target: request.target, at: Date.now() })
    log(`waiting for the launcher (pid ${request.launcherPid}) to close`)
    if (!(await waitUntilGone(request.launcherPid, WATCHDOG_LAUNCHER_WAIT_MS))) {
      log('the launcher never closed; nothing to reopen')
      return
    }
    if (request.setupPid > 0) {
      log(`waiting for the setup (pid ${request.setupPid}) to finish`)
      if (!(await waitUntilGone(request.setupPid, WATCHDOG_SETUP_WAIT_MS))) {
        log('the setup is still running; nothing to reopen')
        return
      }
    }
    await sleep(WATCHDOG_SETTLE_MS)
    if (!reopenLauncher(request.exePath, log)) return
    writeWatchdogState(request.userData, { target: request.target, at: Date.now(), launched: true }, log)
  } catch (error) {
    log(`the guard stopped with an error: ${describe(error)}`)
  } finally {
    clearWatchdogLock(request.userData)
    log('guard finished')
  }
}

/** Removes scripts, locks and states left behind by a crash or an older build. */
export function cleanStaleWatchdogFiles(userData: string): string[] {
  const removed: string[] = []
  const drop = (file: string, name: string): void => {
    try {
      fs.rmSync(file, { force: true })
      removed.push(name)
    } catch {
      // A file in use is retried on the next start
    }
  }
  const legacy = path.join(userData, 'update-watchdog.cmd')
  if (fs.existsSync(legacy)) drop(legacy, 'update-watchdog.cmd')
  const lock = readWatchdogLock(userData)
  if (lock && (!isProcessAlive(lock.pid) || Date.now() - lock.at > WATCHDOG_LOCK_WINDOW)) {
    drop(watchdogLockPath(userData), 'update-watchdog.lock')
  }
  const state = readWatchdogState(userData)
  if (state && Date.now() - state.at > 24 * 60 * 60_000) drop(watchdogStatePath(userData), 'update-watchdog.json')
  return removed
}

/** Last lines of a log file; empty when it does not exist or cannot be read. */
export function readTail(file: string, lines = 12): string {
  try {
    const content = fs.readFileSync(file, 'utf-8')
    if (!content.trim()) return ''
    return content.trimEnd().split(/\r?\n/).slice(-Math.max(1, lines)).join('\n')
  } catch {
    return ''
  }
}
