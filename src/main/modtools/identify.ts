import path from 'node:path'
import type { Loader, ModSource, Provider, SearchHit } from '../../shared/types'
import { fetchWithRetry, pool } from '../net'
import { computeHashes } from './jar'
import { CF_PROXY, cfProxyBlocked, markCfProxyDown, searchContent } from '../providers'
import { mainLog } from '../logger'
import { cachedApi } from './cache'

/**
 * Turns hashes into projects. Modrinth is asked in batches of 100 by SHA-1 and
 * SHA-512, CurseForge by murmur2 fingerprint, and a name search is the last
 * resort with the result clearly marked so the user can confirm it.
 */

const MODRINTH = 'https://api.modrinth.com/v2'
const USER_AGENT = 'UnknowLauncher/0.3.4 (github.com/friendlyssmp-blip/Unknow-Launcher)'
const BATCH = 100

interface MrVersionFile {
  id: string
  project_id: string
  version_number: string
  version_type: string
  game_versions: string[]
  loaders: string[]
  date_published: string
  files: { filename: string; hashes: { sha1: string; sha512: string } }[]
}

interface CfFingerprintMatch {
  file?: {
    modId?: number
    id?: number
    displayName?: string
    fileName?: string
    hashes?: { value: string; algo: number }[]
  }
}

export interface IdentifyInput {
  relPath: string
  fileName: string
  name: string
  modId?: string
  sha1?: string
  sha512?: string
  murmur2?: number
}

async function postJson<T>(url: string, body: unknown, retries = 2, timeoutMs = 20000): Promise<T> {
  const response = await fetchWithRetry(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify(body)
    },
    retries,
    timeoutMs
  )
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

function fromMrVersion(relPath: string, version: MrVersionFile): ModSource {
  return {
    provider: 'modrinth',
    projectId: version.project_id,
    versionId: version.id,
    name: version.files[0]?.filename,
    confidence: 'hash'
  }
}

/**
 * Both provider ids for one jar, resolved by its bytes. Used after an install
 * so the next search on the other provider already knows the project.
 */
export async function resolveProviderIds(
  filePath: string
): Promise<{ modrinth?: string; curseforge?: string }> {
  const result: { modrinth?: string; curseforge?: string } = {}
  let hashes: ReturnType<typeof computeHashes>
  try {
    hashes = computeHashes(filePath)
  } catch (error) {
    mainLog.warn('Could not fingerprint the installed jar', error)
    return result
  }
  const entry: IdentifyInput = {
    relPath: path.basename(filePath),
    fileName: path.basename(filePath),
    name: path.basename(filePath),
    sha1: hashes.sha1,
    sha512: hashes.sha512,
    murmur2: hashes.murmur2
  }
  try {
    const modrinth = await modrinthByHashes([entry])
    const source = modrinth.get(entry.relPath)
    if (source) result.modrinth = source.projectId
  } catch (error) {
    mainLog.warn('Modrinth hash lookup failed for the installed jar', error)
  }
  try {
    const curseforge = await curseforgeByFingerprint([entry], new Map([[hashes.sha1, entry.relPath]]))
    const source = curseforge.get(entry.relPath)
    if (source) result.curseforge = source.projectId
  } catch (error) {
    mainLog.warn('CurseForge fingerprint lookup failed for the installed jar', error)
  }
  return result
}

async function modrinthByHashes(entries: IdentifyInput[]): Promise<Map<string, ModSource>> {
  const found = new Map<string, ModSource>()
  const chunks: IdentifyInput[][] = []
  for (let start = 0; start < entries.length; start += BATCH) chunks.push(entries.slice(start, start + BATCH))

  for (const chunk of chunks) {
    const [bySha1, bySha512] = await Promise.all([
      postJson<Record<string, MrVersionFile>>(`${MODRINTH}/version_files`, {
        hashes: chunk.map((entry) => entry.sha1).filter(Boolean),
        algorithm: 'sha1'
      }).catch((error) => {
        mainLog.warn('Modrinth SHA-1 lookup failed', error)
        return {} as Record<string, MrVersionFile>
      }),
      postJson<Record<string, MrVersionFile>>(`${MODRINTH}/version_files`, {
        hashes: chunk.map((entry) => entry.sha512).filter(Boolean),
        algorithm: 'sha512'
      }).catch((error) => {
        mainLog.warn('Modrinth SHA-512 lookup failed', error)
        return {} as Record<string, MrVersionFile>
      })
    ])
    for (const entry of chunk) {
      const version = (entry.sha1 ? bySha1[entry.sha1] : undefined) ?? (entry.sha512 ? bySha512[entry.sha512] : undefined)
      if (version) found.set(entry.relPath, fromMrVersion(entry.relPath, version))
    }
  }
  return found
}

/**
 * The community proxy is GET-first; if it does not accept the fingerprint POST
 * the lookup is logged and skipped instead of failing the scan. Name search
 * still runs for those files.
 */
async function curseforgeByFingerprint(
  entries: IdentifyInput[],
  bySha1: Map<string, string>
): Promise<Map<string, ModSource>> {
  const found = new Map<string, ModSource>()
  // The proxy is a small community host; when it is asleep or down, every
  // fingerprint call used to wait its full timeout (a minute per mod).
  if (cfProxyBlocked()) return found
  const chunked: IdentifyInput[][] = []
  for (let start = 0; start < entries.length; start += BATCH) chunked.push(entries.slice(start, start + BATCH))
  for (const chunk of chunked) {
    try {
      const response = await postJson<{ data?: { exactMatches?: CfFingerprintMatch[] } }>(
        `${CF_PROXY}/fingerprints`,
        {
          fingerprints: chunk.map((entry) => ({ fileId: 0, fingerprint: entry.murmur2 ?? 0 })),
          gameId: 432
        },
        0,
        5000
      )
      for (const match of response.data?.exactMatches ?? []) {
        const file = match.file
        if (!file?.modId || !file.id) continue
        const hash = file.hashes?.find((entry) => entry.algo === 1)?.value
        const relPath =
          (hash ? bySha1.get(hash.toLowerCase()) : undefined) ??
          chunk.find((entry) => entry.fileName === file.fileName)?.relPath
        if (!relPath) continue
        found.set(relPath, {
          provider: 'curseforge',
          projectId: String(file.modId),
          versionId: String(file.id),
          name: file.displayName ?? file.fileName,
          confidence: 'hash'
        })
      }
    } catch (error) {
      markCfProxyDown()
      mainLog.warn('CurseForge fingerprint lookup is unavailable; falling back to names', error)
      break
    }
  }
  return found
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.includes(b) || b.includes(a)) return 0.8
  const shorter = a.length <= b.length ? a : b
  const longer = a.length <= b.length ? b : a
  let matched = 0
  for (const char of shorter) if (longer.includes(char)) matched++
  return matched / longer.length / 2
}

function bestHit(hit: SearchHit, candidates: string[]): { hit: SearchHit; confidence: ModSource['confidence'] } | null {
  const slug = normalize(hit.slug)
  const title = normalize(hit.name)
  if (candidates.some((candidate) => candidate && (candidate === slug || candidate === title))) {
    return { hit, confidence: 'id' }
  }
  if (candidates.some((candidate) => candidate && (similarity(candidate, slug) >= 0.8 || similarity(candidate, title) >= 0.8))) {
    return { hit, confidence: 'name' }
  }
  return null
}

/** Last resort: search by the mod id or its display name and mark the match. */
async function byName(entry: IdentifyInput, mcVersion: string, loader: Loader): Promise<ModSource | null> {
  const candidates = [normalize(entry.modId ?? ''), normalize(entry.name)].filter(Boolean)
  const queries = [...new Set([entry.modId, entry.name].filter((value): value is string => Boolean(value)))]
  for (const query of queries) {
    try {
      const key = `mod-name:${query}:${mcVersion}:${loader}`
      const results = await cachedApi(key, () =>
        searchContent({
          provider: 'both',
          type: 'mod',
          query,
          mcVersion,
          loader,
          offset: 0,
          limit: 8
        })
      )
      for (const hit of results.hits) {
        const match = bestHit(hit, candidates)
        if (!match) continue
        return {
          provider: match.hit.provider,
          projectId: match.hit.id,
          versionId: undefined,
          name: match.hit.name,
          confidence: match.confidence,
          note:
            match.confidence === 'name'
              ? `Approximate match: “${match.hit.name}”. Confirm it before updating.`
              : undefined
        }
      }
    } catch (error) {
      mainLog.warn(`Name lookup failed for ${entry.fileName}`, error)
    }
  }
  return null
}

export async function identifyFiles(
  entries: IdentifyInput[],
  mcVersion: string,
  loader: Loader,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<Map<string, ModSource>> {
  const sources = new Map<string, ModSource>()
  if (!entries.length) return sources
  const bySha1 = new Map<string, string>()
  for (const entry of entries) if (entry.sha1) bySha1.set(entry.sha1.toLowerCase(), entry.relPath)

  let done = 0
  const total = entries.length

  const withHashes = entries.filter((entry) => entry.sha1 && entry.sha512)
  if (withHashes.length) {
    try {
      const modrinth = await modrinthByHashes(withHashes)
      for (const [relPath, source] of modrinth) sources.set(relPath, source)
    } catch (error) {
      mainLog.warn('Modrinth hash lookup failed', error)
    }
  }
  done = withHashes.length
  onProgress?.(done, total)

  const remainingAfterModrinth = entries.filter((entry) => !sources.has(entry.relPath))
  const fingerprintable = remainingAfterModrinth.filter((entry) => entry.murmur2 !== undefined)
  if (fingerprintable.length) {
    const curseforge = await curseforgeByFingerprint(fingerprintable, bySha1)
    for (const [relPath, source] of curseforge) sources.set(relPath, source)
  }

  const pending = entries.filter((entry) => !sources.has(entry.relPath))
  await pool(pending, 3, async (entry) => {
    // Cancelled: stop asking, the caller aborts as soon as the batch returns.
    if (signal?.aborted) return
    const source = await byName(entry, mcVersion, loader)
    if (source) sources.set(entry.relPath, source)
    done += 1
    onProgress?.(done, total)
  })

  mainLog.info(
    `Identified ${sources.size} of ${entries.length} mod(s) for ${loader} ${mcVersion} (${[...sources.values()].filter((entry) => entry.confidence === 'name').length} approximate)`
  )
  return sources
}

export function sourceLabel(provider: Provider): string {
  return provider === 'curseforge' ? 'CurseForge' : 'Modrinth'
}
