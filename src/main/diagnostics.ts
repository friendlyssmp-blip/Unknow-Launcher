import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import dns from 'node:dns/promises'
import net from 'node:net'
import tls from 'node:tls'
import https from 'node:https'
import { execFile } from 'node:child_process'
import { DATA_DIR, LOGS_DIR } from './paths'
import { getActiveAccount, settingsStore } from './store'
import { redactText, hostOf, type PlayFailure, HOST_STAGES, STAGE_LABELS } from '../shared/playFailure'
import type { ConnectionCheck, DiagnosticsReport } from '../shared/types'

/** The hosts Play needs, straight from the hosts the download code calls. */
export const CONNECTION_HOSTS: { host: string; stage: keyof typeof STAGE_LABELS }[] = Object.entries(
  HOST_STAGES
).map(([host, stage]) => ({ host, stage }))

/** Last Play failures, newest first: they head the diagnostics report. */
const recentFailures: PlayFailure[] = []

export function recordPlayFailure(failure: PlayFailure): void {
  if (recentFailures[0]?.message === failure.message) return
  recentFailures.unshift(failure)
  if (recentFailures.length > 10) recentFailures.length = 10
}

function readLogTail(lines = 200): string {
  try {
    const file = path.join(LOGS_DIR, 'launcher.log')
    if (!fs.existsSync(file)) return '(no launcher.log yet)'
    const text = fs.readFileSync(file, 'utf-8')
    return text.split(/\r?\n/).slice(-lines).join('\n')
  } catch (error) {
    return `(could not read launcher.log: ${error instanceof Error ? error.message : String(error)})`
  }
}

function freeDisk(directory: string): string {
  try {
    const stats = fs.statfsSync(directory)
    const free = Number(stats.bavail) * Number(stats.bsize)
    return `${Math.round(free / 1024 ** 3)} GB free of ${Math.round((Number(stats.blocks) * Number(stats.bsize)) / 1024 ** 3)} GB`
  } catch {
    return 'unknown'
  }
}

/** Offset between this PC and a Mojang server, from its `Date` header. */
function clockSkew(): Promise<string> {
  return new Promise((resolve) => {
    const started = Date.now()
    const request = https.request(
      {
        host: 'piston-meta.mojang.com',
        path: '/mc/game/version_manifest_v2.json',
        method: 'HEAD',
        timeout: 8000,
        headers: { 'User-Agent': 'UnknowLauncher-diagnostics' }
      },
      (response) => {
        const header = response.headers.date
        response.resume()
        if (!header) {
          resolve('server sent no Date header')
          return
        }
        const server = Date.parse(header)
        if (Number.isNaN(server)) {
          resolve('server Date header is unreadable')
          return
        }
        // Half the round trip is network latency, so the estimate is rounded.
        const skew = Math.round((server - (started + (Date.now() - started) / 2)) / 1000)
        resolve(`${skew >= 0 ? '+' : ''}${skew} s (server minus this PC)`)
      }
    )
    request.on('timeout', () => {
      request.destroy()
      resolve('could not measure (timeout)')
    })
    request.on('error', (error) => resolve(`could not measure (${error.message})`))
    request.end()
  })
}

interface JavaProbe {
  path: string
  version: string
  bits: string
}

function probeJava(explicit?: string): Promise<JavaProbe | null> {
  const candidate = explicit?.trim() || 'java'
  return new Promise((resolve) => {
    execFile(
      candidate,
      ['-XshowSettings:properties', '-version'],
      { timeout: 6000, windowsHide: true },
      (_error, stdout, stderr) => {
        const output = `${stdout}\n${stderr}`
        const version = /java\.version = (\S+)/.exec(output)?.[1]
        const arch = /os\.arch = (\S+)/.exec(output)?.[1]
        const bits = /64-Bit/.test(output) || arch === 'amd64' ? '64-bit' : arch ? '32-bit' : 'unknown'
        if (!version) {
          resolve(null)
          return
        }
        resolve({ path: candidate, version, bits })
      }
    )
  })
}

function proxyInfo(): string {
  const keys = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'NO_PROXY']
  const found = keys
    .map((key) => (process.env[key] ? `${key}=${process.env[key]}` : null))
    .filter((entry): entry is string => Boolean(entry))
  return found.length ? found.join(', ') : 'none in the environment (the OS proxy is not read by Node fetch)'
}

export async function collectDiagnostics(): Promise<DiagnosticsReport> {
  const settings = settingsStore.get()
  const account = getActiveAccount()
  const java = await probeJava(settings.javaPath ?? undefined)
  const memory = `${Math.round(os.totalmem() / 1024 ** 3)} GB total, ${Math.round(os.freemem() / 1024 ** 3)} GB free`
  const failures = recentFailures.length
    ? recentFailures
        .map(
          (failure) =>
            `- ${failure.stage} · ${failure.code}${failure.host ? ` · ${failure.host}` : ''}${failure.httpStatus ? ` · HTTP ${failure.httpStatus}` : ''}${failure.retryable ? ' · retryable' : ''}`
        )
        .join('\n')
    : '- no Play failure recorded in this session'

  const raw = [
    'Unknow Launcher diagnostics',
    `Generated: ${new Date().toISOString()}`,
    '',
    `Launcher: ${app.getVersion()} (Electron ${process.versions.electron}, Node ${process.versions.node})`,
    `Windows: ${os.version()} (build ${os.release()}) · ${process.arch}`,
    `CPU: ${os.cpus()[0]?.model ?? 'unknown'} · ${os.cpus().length} threads`,
    `RAM: ${memory}`,
    `Data disk: ${freeDisk(DATA_DIR)}`,
    `Locale: ${app.getLocale()} · timezone ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `Clock offset: ${await clockSkew()}`,
    `Proxy: ${proxyInfo()}`,
    `Java: ${java ? `${java.version} · ${java.bits} · ${java.path}` : `not found (configured: ${settings.javaPath || 'automatic'})`}`,
    `Account: ${account ? account.type : 'none'}`,
    `Debug logging: ${settings.debugLogging ? 'on' : 'off'}`,
    '',
    'Last Play failures:',
    failures,
    '',
    'Stages: manifest → version → client → libraries → assets → logging → java → loader → launch',
    '',
    '--- launcher.log (last 200 lines) ---',
    readLogTail(200)
  ].join('\n')

  return { text: redactText(raw, os.homedir()), generatedAt: Date.now() }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ])
}

function tcpProbe(host: string, family: 4 | 6): Promise<number> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const socket = net.connect({ host, port: 443, family })
    const done = (error?: Error): void => {
      socket.destroy()
      if (error) reject(error)
      else resolve(Date.now() - started)
    }
    socket.setTimeout(5000)
    socket.once('connect', () => done())
    socket.once('timeout', () => done(new Error('timeout')))
    socket.once('error', (error) => done(error))
  })
}

function tlsProbe(host: string, address: string, family: 4 | 6): Promise<number> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    void family
    const socket = tls.connect(
      { host: address, port: 443, servername: host, timeout: 6000, rejectUnauthorized: true },
      () => {
        const elapsed = Date.now() - started
        socket.end()
        resolve(elapsed)
      }
    )
    socket.once('timeout', () => {
      socket.destroy()
      reject(new Error('timeout'))
    })
    socket.once('error', (error) => reject(error))
  })
}

function httpsProbe(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host,
        port: 443,
        path: '/',
        method: 'HEAD',
        timeout: 8000,
        headers: { 'User-Agent': 'UnknowLauncher/0.1 (connection test)' }
      },
      (response) => {
        response.resume()
        resolve(response.statusCode ?? 0)
      }
    )
    request.on('timeout', () => {
      request.destroy()
      reject(new Error('timeout'))
    })
    request.on('error', (error) => reject(error))
    request.end()
  })
}

async function checkHost(host: string, stage: string): Promise<ConnectionCheck> {
  const check: ConnectionCheck = { host, stage, ipv4: false, ipv6: false }
  try {
    const [v4, v6] = await Promise.all([
      withTimeout(dns.resolve4(host), 4000).catch(() => [] as string[]),
      withTimeout(dns.resolve6(host), 4000).catch(() => [] as string[])
    ])
    check.ipv4 = v4.length > 0
    check.ipv6 = v6.length > 0
    if (!check.ipv4 && !check.ipv6) {
      check.error = 'DNS lookup failed'
      return check
    }
    const address = v4[0] ?? v6[0]
    const family: 4 | 6 = v4.length ? 4 : 6
    try {
      check.connectMs = await tcpProbe(address, family)
    } catch (error) {
      check.error = `TCP: ${error instanceof Error ? error.message : String(error)}`
      return check
    }
    try {
      check.tlsMs = await tlsProbe(host, address, family)
    } catch (error) {
      check.error = `TLS: ${error instanceof Error ? error.message : String(error)}`
      return check
    }
    try {
      check.status = await httpsProbe(host)
    } catch (error) {
      check.error = `HTTP: ${error instanceof Error ? error.message : String(error)}`
      return check
    }
  } catch (error) {
    check.error = error instanceof Error ? error.message : String(error)
  }
  return check
}

/** Every Play host, checked on its own so one dead host never hides the rest. */
export async function runConnectionChecks(onProgress?: (done: number, total: number) => void): Promise<ConnectionCheck[]> {
  const results: ConnectionCheck[] = []
  let done = 0
  let cursor = 0
  const workers = Array.from({ length: Math.min(6, CONNECTION_HOSTS.length) }, async () => {
    for (;;) {
      const index = cursor++
      if (index >= CONNECTION_HOSTS.length) return
      const entry = CONNECTION_HOSTS[index]
      results[index] = await checkHost(entry.host, entry.stage as string)
      done += 1
      onProgress?.(done, CONNECTION_HOSTS.length)
    }
  })
  await Promise.all(workers)
  return results.filter(Boolean)
}

/** Public so the error dialog can name the host of any URL it shows. */
export { hostOf }
