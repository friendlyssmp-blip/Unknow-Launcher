import { app, BrowserWindow } from 'electron'
import { mainLog } from './logger'
import type { PerfSnapshot } from '../shared/types'

/**
 * Lightweight health monitor for the main process. It samples the event loop
 * once a second, logs anything that would freeze the window and answers the
 * optional overlay in Settings > Advanced. Nothing here allocates on the hot
 * path once the timer is running.
 */

let timer: NodeJS.Timeout | null = null
let lastTick = 0
let lagMs = 0
let peakLagMs = 0
let cpuPercent = 0
let lastCpuSample = 0
let rendererResponsive = true

const LOOP_WARNING_MS = 100
/** How long a frozen window gets to recover before the interface is reloaded. */
const RECOVER_TIMEOUT_MS = 12000
/** Above this lag the main process is the one blocking, not the renderer. */
const MAIN_BUSY_MS = 500
/** Reloading is a last resort: it throws away the page the user was on. */
const MAX_RELOADS = 2

export function startPerfMonitor(): void {
  if (timer) return
  lastTick = Date.now()
  lastCpuSample = process.cpuUsage().user + process.cpuUsage().system
  timer = setInterval(() => {
    const now = Date.now()
    const drift = now - lastTick - 1000
    lastTick = now
    lagMs = Math.max(0, drift)
    peakLagMs = Math.max(peakLagMs, lagMs)
    if (lagMs > LOOP_WARNING_MS) {
      mainLog.warn(`Main process lag: ${lagMs} ms (peak ${peakLagMs} ms)`)
    }
    try {
      const usage = process.getCPUUsage()
      cpuPercent = Math.round(usage.percentCPUUsage * 10) / 10
      lastCpuSample = process.cpuUsage().user + process.cpuUsage().system
    } catch {
      cpuPercent = 0
    }
  }, 1000)
  timer.unref?.()
  mainLog.info('Performance monitor started')
}

export function stopPerfMonitor(): void {
  if (timer) clearInterval(timer)
  timer = null
}

export function perfSnapshot(): PerfSnapshot {
  const memory = process.memoryUsage()
  return {
    eventLoopLagMs: lagMs,
    peakEventLoopLagMs: peakLagMs,
    cpuPercent,
    rssMb: Math.round(memory.rss / (1024 * 1024)),
    heapUsedMb: Math.round(memory.heapUsed / (1024 * 1024)),
    uptimeSeconds: Math.round(process.uptime()),
    version: app.getVersion(),
    rendererResponsive
  }
}

/**
 * A frozen renderer is logged and, if it stays frozen, reloaded. The main
 * process and the game are never touched: the user gets the window back
 * instead of a "Not responding" dialog.
 */
export function watchWindowResponsiveness(win: BrowserWindow): void {
  let recoverTimer: NodeJS.Timeout | null = null
  let reloads = 0

  const recover = (): void => {
    recoverTimer = null
    if (win.isDestroyed() || rendererResponsive) return
    // A blocked main process cannot answer the window either: reloading it
    // only loses the page and does not fix the freeze, so wait it out.
    if (lagMs > MAIN_BUSY_MS) {
      mainLog.warn(
        `The window is still unresponsive, but the main process is ${lagMs} ms behind; waiting instead of reloading`
      )
      recoverTimer = setTimeout(recover, RECOVER_TIMEOUT_MS)
      recoverTimer.unref?.()
      return
    }
    if (reloads >= MAX_RELOADS) {
      mainLog.error(`The window is still unresponsive after ${reloads} reload(s); leaving it to the user`)
      return
    }
    reloads += 1
    mainLog.warn(`The launcher window is still frozen; reloading the interface (attempt ${reloads}/${MAX_RELOADS})`)
    try {
      win.webContents.reload()
    } catch (error) {
      mainLog.error('Could not reload the frozen window', error)
    }
  }

  win.on('unresponsive', () => {
    rendererResponsive = false
    mainLog.warn('The launcher window stopped responding; waiting for it to recover')
    if (recoverTimer) clearTimeout(recoverTimer)
    recoverTimer = setTimeout(recover, RECOVER_TIMEOUT_MS)
    recoverTimer.unref?.()
  })
  win.on('responsive', () => {
    rendererResponsive = true
    if (recoverTimer) {
      clearTimeout(recoverTimer)
      recoverTimer = null
    }
    mainLog.info('The launcher window is responding again')
  })
  win.on('closed', () => {
    if (recoverTimer) clearTimeout(recoverTimer)
    recoverTimer = null
  })
}
