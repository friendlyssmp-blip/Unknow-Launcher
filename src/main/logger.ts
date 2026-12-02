import log from 'electron-log/main'
import path from 'node:path'
import { LOGS_DIR, ensureDir } from './paths'

ensureDir(LOGS_DIR)

log.transports.file.resolvePathFn = () => path.join(LOGS_DIR, 'launcher.log')
log.transports.file.level = 'info'
log.transports.console.level = 'debug'
log.transports.file.maxSize = 5 * 1024 * 1024
log.initialize()

export const logger = log
export const mainLog = log.scope('main')

/** Settings → Advanced → Debug logging. Info stays readable on its own. */
export function setDebugLogging(enabled: boolean): void {
  log.transports.file.level = enabled ? 'debug' : 'info'
}
