import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import AdmZip from 'adm-zip'
import { RUNTIMES_DIR, ensureDir } from './paths'
import { downloadToFile, fetchJson } from './net'
import { mainLog } from './logger'
import type { JavaInfo, JavaProgress } from '../shared/types'

interface AdoptiumAsset {
  binary: {
    package: { link: string; checksum: string; name: string; size: number }
    version: { semver: string; major: number }
    os: string
  }
  release_name: string
  version: { semver: string; major: number }
}

const JAVA_CANDIDATE_ROOTS = [
  'C:\\Program Files\\Java',
  'C:\\Program Files\\Eclipse Adoptium',
  'C:\\Program Files\\Eclipse Foundation',
  'C:\\Program Files\\Microsoft',
  'C:\\Program Files\\Zulu',
  'C:\\Program Files\\BellSoft',
  'C:\\Program Files\\Amazon Corretto',
  'C:\\Program Files\\Semeru',
  'C:\\Program Files (x86)\\Java',
  'C:\\Program Files (x86)\\Eclipse Adoptium',
  'C:\\Program Files (x86)\\Microsoft',
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Eclipse Adoptium'),
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Microsoft'),
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Zulu'),
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'BellSoft'),
  RUNTIMES_DIR
]

function javaExeFor(home: string): string | null {
  const exe = path.join(home, 'bin', 'java.exe')
  return fs.existsSync(exe) ? exe : null
}

function findJavaIn(root: string, depth = 2): string[] {
  const found: string[] = []
  const walk = (dir: string, level: number): void => {
    if (level > depth) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (path.basename(dir).toLowerCase() === 'bin' && entries.some((e) => e.name === 'java.exe')) {
      found.push(path.join(dir, 'java.exe'))
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      walk(path.join(dir, entry.name), level + 1)
    }
  }
  walk(root, 0)
  return found
}

export function readJavaVersion(exe: string): { version: string; major: number; vendor?: string } | null {
  try {
    const result = spawnSync(exe, ['-version'], { encoding: 'utf-8', timeout: 10000, windowsHide: true })
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
    const match = output.match(/version "([^"]+)"/)
    if (!match) return null
    const version = match[1]
    const major = version.startsWith('1.') ? Number(version.split('.')[1]) : Number(version.split('.')[0])
    if (!Number.isFinite(major)) return null
    const vendorLine = output.split('\n').find((line) => /runtime environment|64-bit server vm/i.test(line))
    return { version, major, vendor: vendorLine?.trim() }
  } catch {
    return null
  }
}

function registryJavaHomes(): string[] {
  const homes: string[] = []
  const keys = [
    'HKLM\\SOFTWARE\\JavaSoft\\JDK',
    'HKLM\\SOFTWARE\\JavaSoft\\JRE',
    'HKLM\\SOFTWARE\\JavaSoft\\Java Development Kit',
    'HKLM\\SOFTWARE\\JavaSoft\\Java Runtime Environment',
    'HKLM\\SOFTWARE\\WOW6432Node\\JavaSoft\\JDK'
  ]
  for (const key of keys) {
    const result = spawnSync('reg', ['query', key, '/s', '/v', 'JavaHome'], {
      encoding: 'utf-8',
      timeout: 5000,
      windowsHide: true
    })
    if (result.status === 0 && result.stdout) {
      for (const line of result.stdout.split(/\r?\n/)) {
        const match = line.match(/JavaHome\s+REG_SZ\s+(.+)$/)
        if (match) homes.push(match[1].trim())
      }
    }
  }
  return homes
}

export async function detectJava(): Promise<JavaInfo[]> {
  const candidates = new Set<string>()

  if (process.env.JAVA_HOME) {
    const exe = javaExeFor(process.env.JAVA_HOME)
    if (exe) candidates.add(exe)
  }

  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue
    const exe = path.join(dir, 'java.exe')
    if (fs.existsSync(exe)) candidates.add(exe)
  }

  for (const home of registryJavaHomes()) {
    const exe = javaExeFor(home)
    if (exe) candidates.add(exe)
  }

  for (const root of JAVA_CANDIDATE_ROOTS) {
    if (!fs.existsSync(root)) continue
    for (const exe of findJavaIn(root, 3)) candidates.add(exe)
  }

  const results: JavaInfo[] = []
  const seen = new Set<string>()
  for (const exe of candidates) {
    const normalized = path.resolve(exe).toLowerCase()
    if (seen.has(normalized)) continue
    seen.add(normalized)
    const info = readJavaVersion(exe)
    if (!info) continue
    results.push({
      path: exe,
      major: info.major,
      version: info.version,
      vendor: info.vendor,
      source: exe.toLowerCase().startsWith(RUNTIMES_DIR.toLowerCase()) ? 'downloaded' : 'detected'
    })
  }
  return results.sort((a, b) => b.major - a.major)
}

export async function listRuntimes(): Promise<JavaInfo[]> {
  const all = await detectJava()
  return all.filter((info) => info.path.toLowerCase().startsWith(RUNTIMES_DIR.toLowerCase()))
}

export function javaPathForMajor(info: JavaInfo, major: number): boolean {
  return info.major === major
}

async function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export async function downloadJava(
  major: number,
  onProgress?: (info: JavaProgress) => void
): Promise<JavaInfo> {
  ensureDir(RUNTIMES_DIR)
  onProgress?.({ stage: 'java', current: 0, total: 1, detail: `Fetching Java ${major}...` })
  const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`
  const assets = await fetchJson<AdoptiumAsset[]>(url)
  if (!assets.length) throw new Error(`No Temurin JRE available for Java ${major}`)

  const pkg = assets[0].binary.package
  const archivePath = path.join(RUNTIMES_DIR, pkg.name)
  const extractDir = path.join(RUNTIMES_DIR, `temurin-${major}`)

  const existing = findJavaIn(extractDir, 3)
  if (existing.length) {
    const info = readJavaVersion(existing[0])
    if (info && info.major === major) {
      return { path: existing[0], major, version: info.version, vendor: 'Eclipse Temurin', source: 'downloaded' }
    }
  }

  onProgress?.({ stage: 'java', current: 0, total: pkg.size, detail: `Downloading Temurin ${major}...` })
  await downloadToFile(pkg.link, archivePath, {
    size: pkg.size,
    label: `Java ${major} (Temurin)`,
    detail: 'Runtime',
    kind: 'java',
    onProgress: (received, total) =>
      onProgress?.({ stage: 'java', current: received, total, detail: `Downloading Java ${major}...` })
  })

  if (pkg.checksum) {
    const hash = await sha256(archivePath)
    if (hash.toLowerCase() !== pkg.checksum.toLowerCase()) {
      fs.rmSync(archivePath, { force: true })
      throw new Error('Java archive checksum mismatch')
    }
  }

  onProgress?.({ stage: 'java', current: 1, total: 1, detail: `Extracting Java ${major}...` })
  fs.rmSync(extractDir, { recursive: true, force: true })
  ensureDir(extractDir)
  const zip = new AdmZip(archivePath)
  zip.extractAllTo(extractDir, true)
  fs.rmSync(archivePath, { force: true })

  const exes = findJavaIn(extractDir, 4)
  if (!exes.length) throw new Error('Java executable not found after extraction')
  const info = readJavaVersion(exes[0])
  if (!info) throw new Error('Downloaded Java is not runnable')
  mainLog.info(`Installed Java ${info.version} at ${exes[0]}`)
  onProgress?.({ stage: 'java', current: 1, total: 1, detail: `Java ${major} ready` })
  return {
    path: exes[0],
    major: info.major,
    version: info.version,
    vendor: 'Eclipse Temurin',
    source: 'downloaded'
  }
}

export async function ensureJava(
  requiredMajor: number,
  preferredPath: string | null | undefined,
  onProgress?: (info: JavaProgress) => void
): Promise<JavaInfo> {
  if (preferredPath && fs.existsSync(preferredPath)) {
    const info = readJavaVersion(preferredPath)
    if (info) {
      return { path: preferredPath, major: info.major, version: info.version, vendor: info.vendor, source: 'custom' }
    }
  }

  const detected = await detectJava()
  const exact = detected.find((info) => info.major === requiredMajor)
  if (exact) return exact

  const runtimes = detected.filter((info) => info.path.toLowerCase().startsWith(RUNTIMES_DIR.toLowerCase()))
  const downloadedExact = runtimes.find((info) => info.major === requiredMajor)
  if (downloadedExact) return downloadedExact

  return downloadJava(requiredMajor, onProgress)
}
