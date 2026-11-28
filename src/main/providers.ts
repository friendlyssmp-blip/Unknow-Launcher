import type {
  ContentDependency,
  ContentFile,
  ContentType,
  Loader,
  ProjectDetail,
  Provider,
  ProviderFilter,
  SearchHit,
  SearchQuery,
  SearchResults
} from '../shared/types'
import { fetchJson, fetchWithRetry } from './net'
import { mainLog } from './logger'

// The community proxy exposes CurseForge under /api/cf and maps the paths
// without the upstream /v1 prefix (e.g. /api/cf/mods/search).
export const CF_PROXY = 'https://reimagined-cf-proxy.onrender.com/api/cf'
const MODRINTH = 'https://api.modrinth.com/v2'
const USER_AGENT = 'UnknowLauncher/0.1.0 (github.com/friendlyssmp-blip/Unknow-Launcher)'

/** How long CurseForge stays in cooldown after a real network failure. */
const CF_COOLDOWN_MS = 60 * 1000
let cfDownUntil = 0

const CF_CLASS: Record<ContentType, number> = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  world: 17,
  shader: 6552,
  datapack: 6945
}

const CF_LOADER: Partial<Record<Loader, number>> = {
  forge: 1,
  fabric: 4,
  legacyfabric: 4,
  quilt: 5,
  neoforge: 6
}

/** Modrinth tags Legacy Fabric builds as "legacy-fabric", not "fabric". */
function providerLoader(loader: Loader): string {
  return loader === 'legacyfabric' ? 'legacy-fabric' : loader
}

const MR_TYPE: Record<ContentType, string> = {
  mod: 'mod',
  modpack: 'modpack',
  resourcepack: 'resourcepack',
  shader: 'shader',
  datapack: 'datapack',
  world: 'world'
}

interface CfMod {
  id: number
  gameId: number
  name: string
  slug: string
  links?: { websiteUrl?: string }
  summary: string
  status: number
  downloadCount: number
  dateModified: string
  dateCreated: string
  dateReleased: string
  authors: { name: string; url?: string }[]
  categories: { id: number; name: string; slug: string }[]
  logo?: { url: string; thumbnailUrl: string }
  screenshots?: { url: string; thumbnailUrl: string; title?: string }[]
  latestFiles?: CfFile[]
  latestFilesIndexes?: {
    gameVersion: string
    fileId: number
    filename: string
    releaseType: number
    modLoader?: number
  }[]
  classId?: number
  downloadUrl?: string
}

interface CfFile {
  id: number
  modId: number
  displayName: string
  fileName: string
  releaseType: number
  fileDate: string
  fileLength: number
  downloadCount: number
  downloadUrl: string | null
  gameVersions: string[]
  dependencies?: { modId: number; relationType: number }[]
  hashes?: { value: string; algo: number }[]
}

interface CfProject extends CfMod {
  description: string
  links?: { websiteUrl?: string; sourceUrl?: string; wikiUrl?: string; issuesUrl?: string }
  allowModDistribution?: boolean
}

interface MrHit {
  project_id: string
  project_type: string
  slug: string
  author: string
  title: string
  description: string
  categories: string[]
  display_categories?: string[]
  versions: string[]
  downloads: number
  follows: number
  icon_url: string | null
  date_modified: string
  latest_version?: string
  license?: string
  gallery?: string[]
}

interface MrProject {
  id: string
  slug: string
  project_type?: string
  title: string
  description: string
  body: string
  categories: string[]
  client_side: string
  server_side: string
  downloads: number
  followers: number
  icon_url: string | null
  date_modified: string
  updated: string
  game_versions: string[]
  loaders: string[]
  gallery: { url: string; featured: boolean; title?: string }[]
  source_url?: string
  issues_url?: string
  wiki_url?: string
  discord_url?: string
  license?: { id: string; name: string }
}

interface MrVersion {
  id: string
  project_id: string
  name: string
  version_number: string
  changelog: string
  date_published: string
  downloads: number
  version_type: string
  files: { url: string; filename: string; size: number; hashes: { sha1: string; sha512: string } }[]
  game_versions: string[]
  loaders: string[]
  dependencies: { version_id: string | null; project_id: string; dependency_type: string }[]
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

async function cfRequest<T>(pathname: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  // A hundred mods asking a proxy that is down must not mean a hundred
  // timeouts: after one real failure every call fails fast for a minute.
  if (Date.now() < cfDownUntil) {
    throw new Error('CurseForge is temporarily unavailable. Try Modrinth or retry in a moment.')
  }
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  // CurseForge is reached only through the community proxy. The launcher never
  // stores or forwards an API key; the proxy keeps its own credentials.
  const url = `${CF_PROXY}${pathname}?${query.toString()}`
  // Only a real outage earns the cooldown. A 404 for one removed project used
  // to block every CurseForge request for a minute, including Modrinth mods.
  let outage = true
  try {
    const response = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, 1, 8000)
    if (!response.ok) {
      outage = response.status >= 500 || response.status === 429
      throw new Error(`HTTP ${response.status}`)
    }
    return (await response.json()) as T
  } catch (error) {
    if (outage) cfDownUntil = Date.now() + CF_COOLDOWN_MS
    mainLog.warn(`CurseForge request failed (${pathname})`, error)
    throw new Error('CurseForge is temporarily unavailable. Try Modrinth or retry in a moment.')
  }
}

function newestFirst(files: CfFile[]): CfFile[] {
  return [...files].sort((a, b) => new Date(b.fileDate).getTime() - new Date(a.fileDate).getTime())
}

function cfFileUrl(file: CfFile): string {
  if (file.downloadUrl) return file.downloadUrl
  if (file.id) {
    return `https://edge.forgecdn.net/files/${Math.floor(file.id / 1000)}/${String(file.id % 1000).padStart(3, '0')}/${encodeURIComponent(file.fileName)}`
  }
  return ''
}

function cfClassToType(classId?: number): ContentType {
  const entry = Object.entries(CF_CLASS).find(([, value]) => value === classId)
  return (entry?.[0] as ContentType) ?? 'mod'
}

function loaderFromCfName(name: string): string {
  const lower = name.toLowerCase()
  if (lower.includes('neoforge')) return 'neoforge'
  if (lower.includes('fabric')) return 'fabric'
  if (lower.includes('quilt')) return 'quilt'
  if (lower.includes('forge')) return 'forge'
  return lower
}

function cfHit(mod: CfMod, type: ContentType): SearchHit {
  return {
    id: String(mod.id),
    provider: 'curseforge',
    type,
    name: mod.name,
    slug: mod.slug,
    author: mod.authors?.map((author) => author.name).join(', ') || 'Unknown',
    summary: mod.summary,
    iconUrl: mod.logo?.thumbnailUrl || mod.logo?.url,
    downloads: mod.downloadCount,
    updated: mod.dateModified,
    categories: (mod.categories ?? []).map((category) => category.name),
    versions: [...new Set((mod.latestFilesIndexes ?? []).map((entry) => entry.gameVersion))].slice(0, 12),
    loaders: [...new Set((mod.latestFilesIndexes ?? []).map((entry) => loaderFromCfName(entry.gameVersion)).filter((entry) => entry !== 'release' && entry !== 'beta'))].filter(
      (entry) => ['forge', 'fabric', 'quilt', 'neoforge'].includes(entry)
    ),
    url: mod.links?.websiteUrl
  }
}

function cfDependencies(file: CfFile): ContentDependency[] {
  return (file.dependencies ?? []).map((dep) => ({
    projectId: String(dep.modId),
    type: dep.relationType === 3 ? 'required' : dep.relationType === 2 ? 'optional' : dep.relationType === 1 ? 'embedded' : 'incompatible'
  }))
}

function cfContentFile(file: CfFile): ContentFile {
  return {
    id: String(file.id),
    name: file.displayName,
    fileName: file.fileName,
    url: cfFileUrl(file),
    size: file.fileLength,
    sha1: file.hashes?.find((hash) => hash.algo === 1)?.value,
    releaseType: file.releaseType === 1 ? 'release' : file.releaseType === 2 ? 'beta' : 'alpha',
    gameVersions: (file.gameVersions ?? []).filter((version) => /^\d+\.\d+/.test(version)),
    loaders: (file.gameVersions ?? [])
      .filter((version) => ['Forge', 'Fabric', 'Quilt', 'NeoForge'].includes(version))
      .map(loaderFromCfName),
    changelog: undefined,
    dependencies: cfDependencies(file),
    downloads: file.downloadCount,
    date: file.fileDate
  }
}

/** Loader tags a CurseForge file carries; resource packs and worlds have none. */
function cfLoaderTags(file: CfFile): string[] {
  return (file.gameVersions ?? []).filter((version) => ['Forge', 'Fabric', 'Quilt', 'NeoForge'].includes(version))
}

/** Quilt runs Fabric mods and Legacy Fabric is tagged "Fabric" upstream. */
const CF_ACCEPTS: Record<Loader, string[]> = {
  vanilla: [],
  fabric: ['Fabric'],
  legacyfabric: ['Fabric'],
  quilt: ['Quilt', 'Fabric'],
  forge: ['Forge'],
  neoforge: ['NeoForge']
}

export function cfLoaderOk(file: CfFile, loader?: Loader): boolean {
  if (!loader || loader === 'vanilla') return true
  const tags = cfLoaderTags(file)
  if (!tags.length) return true
  return tags.some((tag) => CF_ACCEPTS[loader].includes(tag))
}

/** Exact version, plus the "1.21" ↔ "1.21.1" spellings providers mix. */
export function cfVersionOk(file: CfFile, mcVersion?: string): boolean {
  if (!mcVersion) return true
  const versions = (file.gameVersions ?? []).filter((version) => /^\d/.test(version))
  if (!versions.length) return true
  return versions.some(
    (version) =>
      version === mcVersion || mcVersion.startsWith(`${version}.`) || version.startsWith(`${mcVersion}.`)
  )
}

async function cfSearch(query: SearchQuery, limit: number, offset: number): Promise<SearchResults> {
  if (query.type === 'world' && query.loader) {
    // CurseForge worlds do not have loader filters.
  }
  const sortField =
    query.sort === 'downloads'
      ? 6
      : query.sort === 'updated'
        ? 3
        : query.sort === 'name'
          ? 4
          : query.sort === 'featured'
            ? 1
            : 2
  const data = await cfRequest<{ data: CfMod[]; pagination: { totalCount: number } }>('/mods/search', {
    gameId: 432,
    classId: CF_CLASS[query.type],
    searchFilter: query.query || undefined,
    gameVersion: query.mcVersion || undefined,
    modLoaderType: query.loader && query.type !== 'resourcepack' ? CF_LOADER[query.loader] : undefined,
    categoryId: query.category || undefined,
    sortField,
    sortOrder: 'desc',
    index: offset,
    pageSize: limit
  })
  return {
    hits: (data.data ?? []).map((mod) => cfHit(mod, query.type)),
    total: data.pagination?.totalCount ?? data.data?.length ?? 0,
    offset,
    limit
  }
}

async function cfProject(id: string): Promise<ProjectDetail> {
  const [projectResponse, filesResponse] = await Promise.all([
    cfRequest<{ data: CfProject }>(`/mods/${id}`),
    cfRequest<{ data: CfFile[] }>(`/mods/${id}/files`, { pageSize: 50 })
  ])
  const project = projectResponse.data
  const files = filesResponse.data ?? []
  const links: { label: string; url: string }[] = []
  if (project.links?.websiteUrl) links.push({ label: 'Website', url: project.links.websiteUrl })
  if (project.links?.sourceUrl) links.push({ label: 'Source', url: project.links.sourceUrl })
  if (project.links?.issuesUrl) links.push({ label: 'Issues', url: project.links.issuesUrl })
  if (project.links?.wikiUrl) links.push({ label: 'Wiki', url: project.links.wikiUrl })
  const base = cfHit(project, cfClassToType(project.classId))
  return {
    ...base,
    body: project.description ?? project.summary,
    gallery: (project.screenshots ?? []).map((shot) => shot.url),
    links,
    files: newestFirst(files).map(cfContentFile),
    license: undefined
  }
}

async function cfFiles(id: string, mcVersion?: string, loader?: Loader): Promise<ContentFile[]> {
  const list = async (filtered: boolean): Promise<CfFile[]> => {
    const response = await cfRequest<{ data: CfFile[] }>(`/mods/${id}/files`, {
      gameVersion: filtered ? mcVersion : undefined,
      modLoaderType: filtered && loader && loader !== 'vanilla' ? CF_LOADER[loader] : undefined,
      pageSize: 50
    })
    return response.data ?? []
  }
  if (!mcVersion && (!loader || loader === 'vanilla')) {
    return newestFirst(await list(false)).map(cfContentFile)
  }
  const filtered = (await list(true)).filter(
    (file) => cfVersionOk(file, mcVersion) && cfLoaderOk(file, loader)
  )
  if (filtered.length) return newestFirst(filtered).map(cfContentFile)
  // The proxy answers [] when that exact pair is missing, and CurseForge tags
  // Quilt mods as Fabric: ask again without filters instead of telling the user
  // the project has no files. findCompatibleFile still prefers an exact match.
  const relaxed = (await list(false)).filter((file) => cfLoaderOk(file, loader))
  if (relaxed.length) {
    mainLog.info(
      `CurseForge ${id}: no file matched ${mcVersion ?? 'any version'} with ${loader ?? 'any loader'}; using the newest ${loader ?? 'matching'} build`
    )
  }
  return newestFirst(relaxed).map(cfContentFile)
}

async function cfFile(projectId: string, fileId: string): Promise<ContentFile> {
  // The single-file route is authoritative: the listing only holds the newest
  // 50 builds, and falling back to `files[0]` installed a different Minecraft
  // version (or loader) than the one the user picked.
  try {
    const response = await cfRequest<{ data: CfFile }>(`/mods/${projectId}/files/${fileId}`)
    if (response.data?.id) return cfContentFile(response.data)
  } catch (error) {
    mainLog.warn(`CurseForge single-file lookup failed for ${projectId}/${fileId}`, error)
  }
  const files = await cfFiles(projectId)
  const match = files.find((file) => file.id === fileId)
  if (!match) throw new Error('CurseForge could not return that file. Pick another version of the project.')
  return match
}

function mrHit(hit: MrHit): SearchHit {
  return {
    id: hit.project_id,
    provider: 'modrinth',
    type: (hit.project_type as ContentType) ?? 'mod',
    name: hit.title,
    slug: hit.slug,
    author: hit.author || 'Unknown',
    summary: hit.description,
    iconUrl: hit.icon_url ?? undefined,
    downloads: hit.downloads,
    updated: hit.date_modified,
    categories: hit.display_categories ?? hit.categories ?? [],
    versions: hit.versions ?? [],
    loaders: [],
    url: `https://modrinth.com/${hit.project_type}/${hit.slug}`
  }
}

function mrFile(version: MrVersion, versionName?: string): ContentFile {
  const primary = version.files.find((file) => file.filename.endsWith('.jar')) ?? version.files[0]
  return {
    id: version.id,
    name: versionName ?? version.name,
    fileName: primary?.filename ?? `${version.id}.jar`,
    url: primary?.url ?? '',
    size: primary?.size ?? 0,
    sha1: primary?.hashes.sha1,
    releaseType: version.version_type,
    gameVersions: version.game_versions,
    loaders: version.loaders,
    changelog: version.changelog,
    dependencies: (version.dependencies ?? []).map((dep) => ({
      projectId: dep.project_id,
      versionId: dep.version_id ?? undefined,
      type:
        dep.dependency_type === 'required'
          ? 'required'
          : dep.dependency_type === 'optional'
            ? 'optional'
            : dep.dependency_type === 'incompatible'
              ? 'incompatible'
              : 'embedded'
    })),
    downloads: version.downloads,
    date: version.date_published
  }
}

function mrFacets(query: SearchQuery): string {
  const facets: string[][] = [[`project_type:${MR_TYPE[query.type]}`]]
  if (query.mcVersion) facets.push([`versions:${query.mcVersion}`])
  if (query.loader && query.loader !== 'vanilla' && !['resourcepack', 'shader', 'world'].includes(query.type)) {
    facets.push([`categories:${providerLoader(query.loader)}`])
  }
  if (query.category) facets.push([`categories:${query.category}`])
  return JSON.stringify(facets)
}

async function mrSearch(query: SearchQuery, limit: number, offset: number): Promise<SearchResults> {
  if (query.type === 'world') return { hits: [], total: 0, offset, limit }
  const index = query.sort === 'downloads' ? 'downloads' : query.sort === 'updated' ? 'updated' : query.sort === 'newest' ? 'newest' : 'relevance'
  const url = new URL(`${MODRINTH}/search`)
  url.searchParams.set('query', query.query || '')
  url.searchParams.set('facets', mrFacets(query))
  url.searchParams.set('index', index)
  url.searchParams.set('offset', String(offset))
  url.searchParams.set('limit', String(limit))
  const data = await fetchJson<{ hits: MrHit[]; total_hits: number }>(url.toString(), {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }
  })
  const hits = (data.hits ?? []).map(mrHit)
  return { hits, total: data.total_hits ?? hits.length, offset, limit }
}

async function mrProject(id: string): Promise<ProjectDetail> {
  const [project, versions] = await Promise.all([
    fetchJson<MrProject>(`${MODRINTH}/project/${id}`, { headers: { 'User-Agent': USER_AGENT } }),
    fetchJson<MrVersion[]>(`${MODRINTH}/project/${id}/version`, { headers: { 'User-Agent': USER_AGENT } })
  ])
  const links: { label: string; url: string }[] = []
  if (project.source_url) links.push({ label: 'Source', url: project.source_url })
  if (project.issues_url) links.push({ label: 'Issues', url: project.issues_url })
  if (project.wiki_url) links.push({ label: 'Wiki', url: project.wiki_url })
  if (project.discord_url) links.push({ label: 'Discord', url: project.discord_url })
  return {
    id: project.id,
    provider: 'modrinth',
    type: (project.project_type as ProjectDetail['type']) ?? 'mod',
    name: project.title,
    slug: project.slug,
    author: project.slug,
    summary: project.description,
    iconUrl: project.icon_url ?? undefined,
    downloads: project.downloads,
    updated: project.updated,
    categories: project.categories,
    versions: project.game_versions,
    loaders: project.loaders,
    url: `https://modrinth.com/project/${project.slug}`,
    body: project.body,
    gallery: (project.gallery ?? []).map((entry) => entry.url),
    links,
    files: versions.map((version) => mrFile(version)),
    license: project.license?.name
  }
}

async function mrFiles(id: string, mcVersion?: string, loader?: Loader): Promise<ContentFile[]> {
  const url = new URL(`${MODRINTH}/project/${id}/version`)
  if (mcVersion) url.searchParams.set('game_versions', JSON.stringify([mcVersion]))
  if (loader && loader !== 'vanilla') url.searchParams.set('loaders', JSON.stringify([providerLoader(loader)]))
  const versions = await fetchJson<MrVersion[]>(url.toString(), { headers: { 'User-Agent': USER_AGENT } })
  if (versions.length || !loader || loader === 'vanilla' || !mcVersion) return versions.map((version) => mrFile(version))
  // Legacy builds are tagged inconsistently (legacy-fabric, ornithe, fabric).
  // Retry without the loader filter so the version match still wins over an
  // empty result; findCompatibleFile prefers an exact loader tag anyway.
  const relaxed = new URL(`${MODRINTH}/project/${id}/version`)
  relaxed.searchParams.set('game_versions', JSON.stringify([mcVersion]))
  mainLog.info(`Modrinth returned no ${providerLoader(loader)} build for ${mcVersion}; retrying ${id} without a loader filter`)
  const fallback = await fetchJson<MrVersion[]>(relaxed.toString(), { headers: { 'User-Agent': USER_AGENT } })
  return fallback.map((version) => mrFile(version))
}

async function mrVersion(fileId: string): Promise<ContentFile> {
  const version = await fetchJson<MrVersion>(`${MODRINTH}/version/${fileId}`, {
    headers: { 'User-Agent': USER_AGENT }
  })
  return mrFile(version)
}

/** Normalized title so "ImmediatelyFast" and "immediately-fast" collapse together. */
function dedupeKey(hit: SearchHit): string {
  return `${hit.type}:${hit.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`
}

/**
 * With provider "both" the same project is often published on CurseForge and
 * Modrinth. Keep a single row per project: the one with the most recent update
 * wins, because that is the source that will install the freshest file. Ties go
 * to Modrinth, whose icons and descriptions are usually richer. Map insertion
 * order keeps the winner where the project first appeared in the page.
 */
function dedupeHits(hits: SearchHit[]): SearchHit[] {
  const winners = new Map<string, SearchHit>()
  for (const hit of hits) {
    const key = dedupeKey(hit)
    const existing = winners.get(key)
    if (!existing) {
      winners.set(key, hit)
      continue
    }
    const delta = new Date(hit.updated).getTime() - new Date(existing.updated).getTime()
    if (delta > 0 || (delta === 0 && hit.provider === 'modrinth')) winners.set(key, hit)
  }
  return [...winners.values()]
}

export async function searchContent(query: SearchQuery): Promise<SearchResults> {
  const limit = Math.min(query.limit || 20, 50)
  const offset = query.offset || 0
  const tasks: Promise<SearchResults>[] = []
  if (query.provider === 'curseforge' || query.provider === 'both') tasks.push(cfSearch(query, limit, offset))
  if (query.provider === 'modrinth' || query.provider === 'both') tasks.push(mrSearch(query, limit, offset))
  const budget = query.provider === 'both' ? 5000 : 15000
  const settled = await Promise.allSettled(
    tasks.map((task, index) =>
      withTimeout(task, budget, index === 0 && query.provider === 'both' ? 'CurseForge' : 'Content search')
    )
  )
  const results = settled.filter((entry) => entry.status === 'fulfilled').map((entry) => (entry as PromiseFulfilledResult<SearchResults>).value)
  if (!results.length) {
    if (query.provider === 'both') throw new Error('CurseForge and Modrinth are both unavailable right now. Try again shortly.')
    throw new Error(
      query.provider === 'curseforge'
        ? 'CurseForge is temporarily unavailable. Try Modrinth or retry in a moment.'
        : 'Modrinth is unavailable right now. Try again shortly.'
    )
  }
  // A single failing provider must never hide the other one's results.
  const failed = settled.findIndex((entry) => entry.status === 'rejected')
  const warning =
    results.length < tasks.length && failed >= 0
      ? query.provider === 'both'
        ? 'CurseForge is temporarily unavailable. Showing Modrinth results only.'
        : undefined
      : undefined
  if (results.length === 1) return { ...results[0], warning }
  const merged: SearchHit[] = []
  const length = Math.max(results[0].hits.length, results[1].hits.length)
  for (let index = 0; index < length; index++) {
    if (results[0].hits[index]) merged.push(results[0].hits[index])
    if (results[1].hits[index]) merged.push(results[1].hits[index])
  }
  return {
    hits: dedupeHits(merged),
    // Cross-provider duplicates make the summed count misleadingly high, so
    // report the larger catalog instead of twice the same projects.
    total: Math.max(results[0].total, results[1].total),
    offset,
    limit,
    warning
  }
}

export async function getProject(provider: Provider, id: string): Promise<ProjectDetail> {
  if (provider === 'curseforge') return cfProject(id)
  return mrProject(id)
}

export async function getContentFiles(
  provider: Provider,
  id: string,
  mcVersion?: string,
  loader?: Loader
): Promise<ContentFile[]> {
  if (provider === 'curseforge') return cfFiles(id, mcVersion, loader)
  return mrFiles(id, mcVersion, loader)
}

export async function getContentFile(provider: Provider, projectId: string, fileId: string): Promise<ContentFile> {
  if (provider === 'curseforge') return cfFile(projectId, fileId)
  return mrVersion(fileId)
}

export async function findCompatibleFile(
  provider: Provider,
  projectId: string,
  mcVersion: string,
  loader: Loader
): Promise<ContentFile | null> {
  const files = await getContentFiles(provider, projectId, mcVersion, loader)
  const newest = [...files].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  const wanted =
    loader === 'legacyfabric'
      ? ['legacyfabric', 'legacy-fabric', 'fabric']
      : loader === 'vanilla'
        ? []
        : [loader]
  const compatible = newest.filter((file) => {
    if (file.gameVersions.length && !file.gameVersions.includes(mcVersion)) return false
    if (wanted.length && file.loaders.length && !wanted.some((entry) => file.loaders.includes(entry))) return false
    return true
  })
  // Prefer the latest compatible file, not whatever the provider returned first.
  return compatible[0] ?? newest[0] ?? null
}

export async function featuredContent(
  type: ContentType,
  limit = 12,
  mcVersion?: string,
  loader?: Loader
): Promise<SearchResults> {
  const query: SearchQuery = {
    provider: 'both',
    type,
    query: '',
    mcVersion,
    loader,
    sort: 'downloads',
    offset: 0,
    limit
  }
  return searchContent(query)
}

export async function listCategories(
  provider: Provider,
  type: ContentType
): Promise<{ name: string; slug: string }[]> {
  if (provider === 'curseforge') {
    const response = await cfRequest<{ data: { name: string; slug: string; classId?: number }[] }>('/categories', {
      gameId: 432,
      classId: CF_CLASS[type]
    })
    return (response.data ?? []).map((category) => ({ name: category.name, slug: category.slug }))
  }
  const categories = await fetchJson<{ name: string; slug: string; project_type: string }[]>(
    `${MODRINTH}/tag/category`,
    { headers: { 'User-Agent': USER_AGENT } }
  )
  return categories
    .filter((category) => category.project_type === (MR_TYPE[type] === 'world' ? 'mod' : MR_TYPE[type]))
    .map((category) => ({ name: category.name, slug: category.slug }))
}

export async function fetchModpackFiles(provider: Provider, projectId: string): Promise<ContentFile[]> {
  return getContentFiles(provider, projectId)
}

export function cfClassId(type: ContentType): number {
  return CF_CLASS[type]
}
