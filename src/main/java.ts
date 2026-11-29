import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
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

/**
 * Runs a short helper process without blocking the main process. Java prints
 * its version on stderr, and a helper may exit non-zero with useful output, so
 * both streams are kept and a failure resolves empty instead of throwing.
 */
function runHelper(file: string, args: string[], timeout: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { encoding: 'utf-8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && !stdout && !stderr) {
          resolve({ stdout: '', stderr: '' })
          return
        }
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '' })
      }
    )
  })
}

/**
 * Walks a Java install root. Every read goes through the thread pool: this runs
 * at startup and while the Settings page lists runtimes, and the old walk could
 * freeze the window for hundreds of milliseconds.
 */
async function findJavaIn(root: string, depth = 2): Promise<string[]> {
  const found: string[] = []
  const walk = async (dir: string, level: number): Promise<void> => {
    if (level > depth) return
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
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
      await walk(path.join(dir, entry.name), level + 1)
    }
  }
  await walk(root, 0)
  return found
}

export async function readJavaVersion(
  exe: string
): Promise<{ version: string; major: number; vendor?: string } | null> {
  try {
    const { stdout, stderr } = await runHelper(exe, ['-version'], 10000)
    const output = `${stdout}\n${stderr}`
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

async function registryJavaHomes(): Promise<string[]> {
  const homes: string[] = []
  const keys = [
    'HKLM\\SOFTWARE\\JavaSoft\\JDK',
    'HKLM\\SOFTWARE\\JavaSoft\\JRE',
    'HKLM\\SOFTWARE\\JavaSoft\\Java Development Kit',
    'HKLM\\SOFTWARE\\JavaSoft\\Java Runtime Environment',
    'HKLM\\SOFTWARE\\WOW6432Node\\JavaSoft\\JDK'
  ]
  // The queries run side by side: five `reg` calls in a row blocked the main
  // process long enough to be visible as a stutter.
  const outputs = await Promise.all(
    keys.map(async (key) => (await runHelper('reg', ['query', key, '/s', '/v', 'JavaHome'], 5000)).stdout)
  )
  for (const stdout of outputs) {
    for (const line of stdout.split(/\r?\n/)) {
      const match = line.match(/JavaHome\s+REG_SZ\s+(.+)$/)
      if (match) homes.push(match[1].trim())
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

  for (const home of await registryJavaHomes()) {
    const exe = javaExeFor(home)
    if (exe) candidates.add(exe)
  }

  for (const root of JAVA_CANDIDATE_ROOTS) {
    if (!fs.existsSync(root)) continue
    for (const exe of await findJavaIn(root, 3)) candidates.add(exe)
  }

  const results: JavaInfo[] = []
  const seen = new Set<string>()
  for (const exe of candidates) {
    const normalized = path.resolve(exe).toLowerCase()
    if (seen.has(normalized)) continue
    seen.add(normalized)
    const info = await readJavaVersion(exe)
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

  const existing = await findJavaIn(extractDir, 3)
  if (existing.length) {
    const info = await readJavaVersion(existing[0])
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

  const exes = await findJavaIn(extractDir, 4)
  if (!exes.length) throw new Error('Java executable not found after extraction')
  const info = await readJavaVersion(exes[0])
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
    const info = await readJavaVersion(preferredPath)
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
