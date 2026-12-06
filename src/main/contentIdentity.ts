import path from 'node:path'
import { pool } from './net'
import { mainLog } from './logger'
import { parseJar } from './modtools/jar'
import { identifyFiles } from './modtools/identify'
import { cachedApi } from './modtools/cache'
import { hashFiles, type FileHashes } from './modtools/hash'
import { getProject } from './providers'
import { envFromRaw } from '../shared/contentEnv'
import { fileNameLabel, usableName } from '../shared/contentName'
import type {
  ContentEnvironment,
  InstalledContent,
  Instance,
  ModSource,
  ProjectDetail
} from '../shared/types'

/**
 * Names, versions and authors for imported files, in this order:
 *
 * 1. the jar manifest (fabric.mod.json, quilt.mod.json, mods.toml, mcmod.info),
 * 2. the SHA-1/SHA-512 or the CurseForge fingerprint, which name the project,
 * 3. the project itself: its title, its team and the side Modrinth publishes,
 * 4. the file name, cleaned of its version.
 *
 * The same function runs for a code, a .zip and a .mrpack, so the three import
 * paths can never disagree about what a mod is called.
 */

/** Concurrent project reads: providers rate-limit, and this is an import. */
const PROJECT_LIMIT = 4

export async function identifyInstalledContent(
  instance: Instance,
  root: string,
  items: InstalledContent[]
): Promise<InstalledContent[]> {
  const mods = items.filter((item) => item.type === 'mod')
  if (!mods.length) return items

  const fromJar = new Map<
    string,
    { name?: string; version?: string; author?: string; environment: ContentEnvironment }
  >()
  for (const item of mods) {
    try {
      const parsed = parseJar(path.join(root, item.relPath), instance.loader)
      const authors = parsed.meta.authors?.filter((entry) => Boolean(entry)).join(', ')
      fromJar.set(item.relPath, {
        name: usableName(parsed.meta.name),
        version: usableName(parsed.meta.version),
        author: usableName(authors),
        environment: envFromRaw(parsed.meta.environment)
      })
    } catch (error) {
      mainLog.warn(`Could not read the metadata of ${item.fileName}`, error)
    }
  }

  let hashes = new Map<string, FileHashes>()
  try {
    hashes = await hashFiles(mods.map((item) => path.join(root, item.relPath)))
  } catch (error) {
    mainLog.warn('The imported files could not be hashed', error)
  }

  const sources = new Map<string, ModSource>()
  try {
    const found = await identifyFiles(
      mods.map((item) => {
        const hash = hashes.get(path.join(root, item.relPath))
        return {
          relPath: item.relPath,
          fileName: item.fileName,
          name: fromJar.get(item.relPath)?.name ?? fileNameLabel(item.fileName),
          sha1: hash?.sha1,
          sha512: hash?.sha512,
          murmur2: hash?.murmur2
        }
      }),
      instance.mcVersion,
      instance.loader
    )
    for (const [relPath, source] of found) sources.set(relPath, source)
  } catch (error) {
    mainLog.warn('The provider lookup failed for the imported files', error)
  }

  const projects = new Map<string, ProjectDetail>()
  await pool([...sources.values()], PROJECT_LIMIT, async (source) => {
    try {
      const project = await cachedApi(`identity:${source.provider}:${source.projectId}`, () =>
        getProject(source.provider, source.projectId)
      )
      projects.set(`${source.provider}:${source.projectId}`, project)
    } catch (error) {
      mainLog.warn(`Could not read the project ${source.provider}:${source.projectId}`, error)
    }
  })

  return items.map((item) => {
    if (item.type !== 'mod') return item
    const jar = fromJar.get(item.relPath)
    const source = sources.get(item.relPath)
    const project = source ? projects.get(`${source.provider}:${source.projectId}`) : undefined
    const providerEnvironment = project?.environment ?? 'unknown'
    const environment =
      jar?.environment && jar.environment !== 'unknown' ? jar.environment : providerEnvironment
    const version =
      usableName(item.versionName) && item.versionName !== 'Local file'
        ? item.versionName
        : (jar?.version ?? item.versionName)
    return {
      ...item,
      name: usableName(project?.name) ?? jar?.name ?? fileNameLabel(item.fileName),
      author: usableName(project?.author) ?? jar?.author ?? item.author,
      versionName: version,
      provider: source?.provider ?? item.provider,
      projectId: source?.projectId ?? item.projectId,
      versionId: source?.versionId ?? item.versionId,
      environment
    }
  })
}
