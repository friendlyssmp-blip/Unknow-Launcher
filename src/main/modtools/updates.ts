import crypto from 'node:crypto'
import type {
  AppSettings,
  Instance,
  ModChange,
  ModPlan,
  ModScanResult,
  ModUpdateReport,
  ModUpdateRow,
  ModUpdateState
} from '../../shared/types'
import { mainLog } from '../logger'
import { pool } from '../net'
import { resolveBuild, isOutdated, type ScanPartial, type ScanProgress } from './scan'
import type { PlanContext } from './clean'

/**
 * The update side of the Mods tab. One scan is the single source of truth:
 * rows, update availability and the plan are all derived from it, so the table
 * can never disagree with Clean mods.
 */

/** How long a completed check is reused before hitting the providers again. */
export const UPDATE_TTL_MS = 10 * 60 * 1000
const ERROR_TTL_MS = 30 * 1000

interface CachedCheck {
  key: string
  at: number
  report: ModUpdateReport
}

const checks = new Map<string, CachedCheck>()

export function invalidateUpdateCheck(instanceId: string): void {
  checks.delete(instanceId)
}

export function clearUpdateChecks(): void {
  checks.clear()
}

function checkKey(instance: Instance): string {
  return `${instance.mcVersion}|${instance.loader}|${instance.loaderVersion ?? ''}`
}

function rowFor(file: ModScanResult['files'][number]): ModUpdateRow {
  const base: Omit<ModUpdateRow, 'status' | 'detail'> = {
    relPath: file.relPath,
    fileName: file.fileName,
    name: file.meta.name ?? file.fileName,
    modId: file.meta.modId,
    version: file.meta.version,
    enabled: file.enabled,
    iconUrl: file.iconUrl,
    currentVersion: file.meta.version,
    compatibility: file.compatibility ?? 'unknown',
    provider: file.latest?.provider ?? file.source?.provider,
    projectId: file.latest?.projectId ?? file.source?.projectId,
    versionId: file.latest?.versionId ?? file.source?.versionId
  }

  if (!file.source || file.source.confidence === 'none') {
    return { ...base, status: 'local', detail: 'Not published on CurseForge or Modrinth.' }
  }
  if (file.latest && isOutdated(file)) {
    const approximate = file.source?.confidence === 'name'
    return {
      ...base,
      status: 'update',
      latestVersion: file.latest.versionName,
      releaseType: file.latest.releaseType,
      date: file.latest.date,
      size: file.latest.size,
      changelog: file.latest.changelog,
      detail: approximate
        ? `${file.meta.version ?? 'installed'} → ${file.latest.versionName} · approximate match, confirm it before updating`
        : `${file.meta.version ?? 'installed'} → ${file.latest.versionName}`
    }
  }
  if (file.latest) {
    return {
      ...base,
      status: 'up-to-date',
      latestVersion: file.latest.versionName,
      releaseType: file.latest.releaseType,
      date: file.latest.date,
      detail: 'No newer build for this Minecraft version.'
    }
  }
  return {
    ...base,
    status: 'unknown',
    detail: `No build for Minecraft ${file.meta.mcRange ?? 'this version'} was found.`
  }
}

/**
 * One row per mod. Rows whose newest build is not resolved yet are reported as
 * `checking` instead of `unknown`, so the table never lies while it waits.
 */
export function updateRowsFor(
  files: ModScanResult['files'],
  checked: Set<string> | string[]
): ModUpdateRow[] {
  const done = checked instanceof Set ? checked : new Set(checked)
  return files.map((file) => {
    const row = rowFor(file)
    const unresolved = file.source && file.source.confidence !== 'none' && !done.has(file.relPath)
    if (row.status === 'unknown' && unresolved) {
      return { ...row, status: 'checking', detail: 'Checking for a newer build…' }
    }
    return row
  })
}

export type ScanRunner = (
  progress?: (info: ScanProgress) => void,
  onFiles?: (partial: ScanPartial) => void
) => Promise<ModScanResult>

/**
 * Reads the instance through the mod tools scanner and returns one status per
 * mod: up to date, update, local, unknown or error. Results are cached
 * per Minecraft version + loader, and `force` skips the cache. `onPartial`
 * streams rows while the check runs so the tab is usable immediately.
 */
export async function modToolUpdates(
  instance: Instance,
  settings: AppSettings,
  scan: ScanRunner,
  force = false,
  onPartial?: (event: { rows: ModUpdateRow[]; checked: number; total: number }) => void
): Promise<ModUpdateReport> {
  const key = checkKey(instance)
  const cached = checks.get(instance.id)
  if (!force && cached && cached.key === key) {
    const ttl = cached.report.error ? ERROR_TTL_MS : UPDATE_TTL_MS
    if (Date.now() - cached.at < ttl) return cached.report
  }

  try {
    const result = await scan(
      (info) => mainLog.info(`Mod updates ${instance.name}: ${info.detail ?? info.stage}`),
      onPartial
        ? (partial) => {
            try {
              onPartial({
                rows: updateRowsFor(partial.files, partial.checked),
                checked: partial.done,
                total: partial.total
              })
            } catch (error) {
              mainLog.warn('Could not stream the mod update rows', error)
            }
          }
        : undefined
    )
    const rows = result.files.map(rowFor)
    const report: ModUpdateReport = {
      instanceId: instance.id,
      mcVersion: instance.mcVersion,
      loader: instance.loader,
      checkedAt: Date.now(),
      cacheTtlMs: UPDATE_TTL_MS,
      rows,
      updates: rows.filter((row) => row.status === 'update').length,
      warnings: result.warnings
    }
    checks.set(instance.id, { key, at: Date.now(), report })
    mainLog.info(
      `Mod updates for ${instance.name}: ${report.updates} available, ${rows.filter((row) => row.status === 'up-to-date').length} up to date`
    )
    return report
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The update check failed'
    mainLog.warn(`Mod update check failed for ${instance.name}`, error)
    const report: ModUpdateReport = {
      instanceId: instance.id,
      mcVersion: instance.mcVersion,
      loader: instance.loader,
      checkedAt: Date.now(),
      cacheTtlMs: UPDATE_TTL_MS,
      rows: [],
      updates: 0,
      error: message,
      warnings: []
    }
    checks.set(instance.id, { key, at: Date.now(), report })
    return report
  }
}

/** Status link for one row, used by the technical detail panel. */
export function updateStateLabel(state: ModUpdateState): string {
  switch (state) {
    case 'up-to-date':
      return 'Up to date'
    case 'update':
      return 'Update'
    case 'local':
      return 'Local'
    case 'checking':
      return 'Checking…'
    case 'error':
      return 'Error'
    default:
      return 'Unknown'
  }
}

/**
 * Review plan for \"Update all\": only files that really have a newer build,
 * never local ones. Everything else is reported as unresolved so the
 * preview can explain why it is left alone.
 */
export async function planModUpdates(ctx: PlanContext): Promise<ModPlan> {
  const { instance, scan, settings } = ctx
  const changes: ModChange[] = []
  const unresolved: string[] = []
  // Cheap checks first; only the ones that survive need a provider request.
  const ready: { file: ModScanResult['files'][number]; latest: NonNullable<ModScanResult['files'][number]['latest']> }[] = []

  for (const file of scan.files) {
    if (!file.latest) {
      if (!file.source) unresolved.push(`${file.meta.name ?? file.fileName} is a local file, so it has no update source.`)
      continue
    }
    if (!isOutdated(file)) continue
    if (file.duplicateOf) {
      // The older copy is what blocks the update. It is listed as a blocked
      // row with its path, so the review can offer one clear action instead of
      // a warning the user cannot act on.
      changes.push({
        id: `dupe-${crypto.randomUUID().slice(0, 8)}`,
        kind: 'remove',
        action: 'update',
        category: 'duplicate',
        name: file.meta.name ?? file.fileName,
        fileName: file.fileName,
        relPath: file.relPath,
        iconUrl: file.iconUrl,
        fromVersion: file.meta.version,
        toVersion: file.latest?.versionName,
        provider: file.latest?.provider,
        versionId: file.latest?.versionId,
        size: file.latest?.size,
        reason: `Older copy of this mod (${file.duplicateOf} is kept).`,
        checked: false,
        blocked: 'A second copy of this mod is installed. Remove this one to update it.'
      })
      unresolved.push(
        `${file.meta.name ?? file.fileName}: ${file.duplicateOf} is already installed. Remove the old copy to update it.`
      )
      continue
    }
    if (!file.enabled) {
      unresolved.push(`${file.meta.name ?? file.fileName} is disabled; enable it before updating.`)
      continue
    }
    // The project was matched by name, not by a hash or an id: the build may
    // belong to a different mod, so it is planned but left unselected until the
    // user confirms it in the review.
    if (file.source?.confidence === 'name') {
      unresolved.push(
        `${file.meta.name ?? file.fileName} was matched approximately${file.source.name ? ` to ${file.source.name}` : ''}; confirm it in the review before installing the update.`
      )
    }
    ready.push({ file, latest: file.latest })
  }

  // Four downloads resolved at a time, then the plan keeps the scan order: the
  // review used to wait for one provider answer before asking the next.
  const builds = new Map<string, Awaited<ReturnType<typeof resolveBuild>>>()
  await pool(ready, 4, async ({ file, latest }) => {
    builds.set(file.relPath, await resolveBuild(latest.provider, latest.projectId, latest.versionId))
  })

  for (const { file, latest } of ready) {
    const build = builds.get(file.relPath)
    if (!build) {
      unresolved.push(`A newer ${file.meta.name ?? file.fileName} exists but its download could not be resolved.`)
      continue
    }
    changes.push({
      id: `update-${crypto.randomUUID().slice(0, 8)}`,
      kind: 'replace',
      action: 'update',
      category: 'outdated',
      name: file.meta.name ?? file.fileName,
      fileName: file.fileName,
      relPath: file.relPath,
      iconUrl: file.iconUrl,
      fromVersion: file.meta.version,
      toVersion: latest.versionName,
      provider: latest.provider,
      projectId: latest.projectId,
      versionId: latest.versionId,
      downloadUrl: build.url,
      downloadFileName: build.fileName,
      sha1: build.sha1,
      size: build.size,
      changelog: build.changelog,
      releaseType: latest.releaseType,
      reason:
        file.source?.confidence === 'name'
          ? `Approximate match${file.source.name ? ` to ${file.source.name}` : ''}. Confirm this is the same project before installing it.`
          : `Newer build on ${latest.provider === 'modrinth' ? 'Modrinth' : 'CurseForge'} (${latest.releaseType}).`,
      checked: file.source?.confidence !== 'name'
    })
  }

  return {
    id: crypto.randomUUID(),
    taskId: ctx.taskId,
    instanceId: instance.id,
    action: 'update',
    createdAt: Date.now(),
    mcVersion: scan.mcVersion,
    loader: scan.loader,
    changes,
    unresolved: [...new Set(unresolved)],
    warnings: scan.warnings,
    summary: {
      remove: 0,
      replace: changes.length,
      add: 0,
      keep: Math.max(0, scan.files.length - changes.length)
    },
    scan
  }
}
