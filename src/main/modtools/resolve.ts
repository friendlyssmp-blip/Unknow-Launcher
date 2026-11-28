import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  AppSettings,
  Instance,
  ModChange,
  ModFileInfo,
  ModMetadata,
  ModScanResult
} from '../../shared/types'
import { cacheDir, ensureDir } from '../paths'
import { downloadToFile } from '../net'
import { getContentFiles, searchContent } from '../providers'
import { mainLog } from '../logger'
import { parseModFile } from './metadata'
import { compatibleBuild } from './scan'
import { fileMatchesTarget, isMcCompatible, loaderAccepts, satisfiesRange } from './versions'

/**
 * Shared dependency and conflict resolver. A missing dependency is looked up
 * online and installed; a declared conflict is only "solved" when a different
 * build of the offending mod really drops the conflict without adding one.
 */

const ALTERNATIVES = 8
const MAX_INSPECT_BYTES = 96 * 1024 * 1024

export interface Resolution {
  changes: ModChange[]
  unresolved: string[]
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

function presentIds(scan: ModScanResult): Set<string> {
  const ids = new Set<string>()
  for (const file of scan.files) {
    for (const id of [file.meta.modId, ...file.meta.provides]) {
      if (id) ids.add(id.toLowerCase())
    }
  }
  return ids
}

export async function resolveDependencies(
  instance: Instance,
  scan: ModScanResult,
  settings: AppSettings
): Promise<Resolution> {
  const changes: ModChange[] = []
  const unresolved: string[] = []
  const present = presentIds(scan)
  const wanted = new Map<string, { range?: string; neededBy: string[] }>()

  for (const file of scan.files) {
    for (const dependency of file.missing) {
      const key = dependency.modId.toLowerCase()
      const entry = wanted.get(key) ?? { range: dependency.range, neededBy: [] }
      if (!entry.neededBy.includes(file.meta.name ?? file.fileName)) {
        entry.neededBy.push(file.meta.name ?? file.fileName)
      }
      wanted.set(key, entry)
    }
  }

  for (const [modId, entry] of wanted) {
    if (present.has(modId)) continue
    const build = await findProjectBuild(modId, instance, settings)
    if (!build) {
      unresolved.push(
        `${modId} is required by ${entry.neededBy.join(', ')} but no build exists for Minecraft ${instance.mcVersion}.`
      )
      continue
    }
    changes.push({
      id: newId(`dep-${modId}`),
      kind: 'add',
      action: 'clean',
      category: 'dependency',
      name: build.name,
      fileName: build.fileName,
      toVersion: build.versionName,
      provider: build.provider,
      projectId: build.projectId,
      versionId: build.versionId,
      downloadUrl: build.url,
      sha1: build.sha1,
      size: build.size,
      reason: `Required by ${entry.neededBy.join(', ')}.`,
      dependsOn: entry.neededBy[0],
      checked: true
    })
  }
  return { changes, unresolved }
}

interface Candidate {
  name: string
  fileName: string
  versionName: string
  provider: 'curseforge' | 'modrinth'
  projectId: string
  versionId: string
  url: string
  sha1?: string
  size: number
}

/** Finds the project a mod id points at, then its newest compatible build. */
async function findProjectBuild(
  modId: string,
  instance: Instance,
  settings: AppSettings
): Promise<Candidate | null> {
  try {
    const results = await searchContent({
      provider: 'both',
      type: 'mod',
      query: modId,
      mcVersion: instance.mcVersion,
      loader: instance.loader,
      offset: 0,
      limit: 6
    })
    const normalize = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')
    const hit = results.hits.find(
      (entry) => normalize(entry.slug) === normalize(modId) || normalize(entry.name) === normalize(modId)
    )
    if (!hit) return null
    const file = await compatibleBuild(hit.provider, hit.id, instance.mcVersion, instance.loader, settings.modtoolsChannel)
    if (!file?.url) return null
    return {
      name: hit.name,
      fileName: file.fileName,
      versionName: file.name || file.fileName,
      provider: hit.provider,
      projectId: hit.id,
      versionId: file.id,
      url: file.url,
      sha1: file.sha1,
      size: file.size
    }
  } catch (error) {
    mainLog.warn(`Could not resolve the project for ${modId}`, error)
    return null
  }
}

function declaresBreak(meta: ModMetadata, targets: Set<string>): boolean {
  return meta.breaks.some((entry) => targets.has(entry.modId.toLowerCase()))
}

/**
 * Up to 8 rounds and 8 alternative builds per conflict. A candidate is only
 * accepted when the downloaded jar declares no break against the installed set
 * and nothing installed declares a break against it.
 */
export async function resolveConflicts(
  instance: Instance,
  scan: ModScanResult,
  settings: AppSettings
): Promise<Resolution> {
  const changes: ModChange[] = []
  const unresolved: string[] = []
  const present = presentIds(scan)

  for (const file of scan.files) {
    if (!file.conflicts.length) continue
    const against = file.conflicts.map((entry) => entry.modId)
    const targetIds = new Set(against.map((entry) => entry.toLowerCase()))
    const source = file.source
    if (!source?.provider) {
      unresolved.push(
        `${file.meta.name ?? file.fileName} conflicts with ${against.join(', ')} and is not published online, so it cannot be replaced automatically.`
      )
      continue
    }
    let resolved = false
    try {
      const builds = await getContentFiles(source.provider, source.projectId, instance.mcVersion, instance.loader)
      const candidates = builds
        .filter((build) => build.id !== source.versionId && build.url)
        .filter((build) => fileMatchesTarget(build.gameVersions, build.loaders, instance.mcVersion, instance.loader))
        .filter((build) => !build.size || build.size <= MAX_INSPECT_BYTES)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, ALTERNATIVES)

      for (const candidate of candidates) {
        const inspected = await inspectBuild(candidate.url, instance.loader)
        if (!inspected) continue
        if (declaresBreak(inspected, targetIds)) continue
        const clash = scan.files.some(
          (other) =>
            other.relPath !== file.relPath &&
            other.meta.breaks.some(
              (entry) => entry.modId.toLowerCase() === (inspected.modId ?? '').toLowerCase()
            )
        )
        if (clash) continue
        if (!isMcCompatible(instance.mcVersion, inspected) || !loaderAccepts(instance.loader, inspected.loaders)) continue
        changes.push({
          id: newId('conflict'),
          kind: 'replace',
          action: 'clean',
          category: 'conflict',
          name: file.meta.name ?? file.fileName,
          fileName: file.fileName,
          relPath: file.relPath,
          iconUrl: file.iconUrl,
          fromVersion: file.meta.version,
          toVersion: candidate.name || candidate.fileName,
          provider: source.provider,
          projectId: source.projectId,
          versionId: candidate.id,
          downloadUrl: candidate.url,
          sha1: candidate.sha1,
          size: candidate.size,
          reason: `Stops conflicting with ${against.join(', ')}.`,
          checked: true
        })
        resolved = true
        break
      }
    } catch (error) {
      mainLog.warn(`Conflict resolution failed for ${file.fileName}`, error)
    }
    if (!resolved) {
      unresolved.push(
        `No alternative build of ${file.meta.name ?? file.fileName} removes the conflict with ${against.join(', ')}.`
      )
    }
  }
  return { changes, unresolved }
}

/** Downloads one candidate jar to a temp file just to read its metadata. */
async function inspectBuild(url: string, loader: Instance['loader']): Promise<ModMetadata | null> {
  const dir = ensureDir(path.join(cacheDir(), 'modtools', 'inspect'))
  const file = path.join(dir, `${crypto.randomUUID()}.jar`)
  try {
    await downloadToFile(url, file, { kind: 'asset', label: 'Checking a candidate build' })
    return parseModFile(file, loader).meta
  } catch (error) {
    mainLog.warn('Could not inspect a candidate build', error)
    return null
  } finally {
    fs.rmSync(file, { force: true })
  }
}

/** Version-range check used when a dependency is installed but too old. */
export function dependencySatisfied(installed: ModFileInfo, range: string | undefined): boolean {
  return satisfiesRange(range, installed.meta.version ?? '0')
}
