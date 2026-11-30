import crypto from 'node:crypto'
import type { AppSettings, Instance, ModChange, ModPlan, ModScanResult } from '../../shared/types'
import { isOutdated, resolveBuild } from './scan'
import { pool } from '../net'

/**
 * Turns a scan into the "Clean mods" plan. Nothing here touches the disk: the
 * plan is the dry-run the user reviews, and applying it is a separate step.
 *
 * Clean mods answers one question — which jars are redundant? — so it only
 * looks at duplicates and at files a newer build already replaces. Mods that
 * are incompatible, broken or missing a dependency are reported by the scan,
 * "Solve incompatible mods" and the technical detail instead: removing them
 * here made a cleaning action decide which mods the player wanted.
 */

export interface PlanContext {
  instance: Instance
  scan: ModScanResult
  settings: AppSettings
  taskId: string
  signal?: AbortSignal
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

export async function planClean(ctx: PlanContext): Promise<ModPlan> {
  const { scan, instance } = ctx
  const changes: ModChange[] = []
  const unresolved: string[] = []
  const handled = new Set<string>()

  // 1. Duplicates: the newest copy stays, the rest go to the trash.
  for (const file of scan.files) {
    if (!file.duplicateOf) continue
    if (file.pinned) {
      changes.push({
        id: newId('dupe'),
        kind: 'keep',
        action: 'clean',
        category: 'duplicate',
        name: file.meta.name ?? file.fileName,
        fileName: file.fileName,
        relPath: file.relPath,
        iconUrl: file.iconUrl,
        fromVersion: file.meta.version,
        reason: `Duplicate of ${file.duplicateOf}, but this file is pinned.`,
        checked: false,
        blocked: 'Pinned mods are never removed.'
      })
      continue
    }
    const kept = scan.files.find((entry) => entry.fileName === file.duplicateOf)
    changes.push({
      id: newId('dupe'),
      kind: 'remove',
      action: 'clean',
      category: 'duplicate',
      name: file.meta.name ?? file.fileName,
      fileName: file.fileName,
      relPath: file.relPath,
      iconUrl: file.iconUrl,
      fromVersion: file.meta.version,
      reason: kept?.meta.version
        ? `Another copy of this mod is installed (${kept.meta.version} kept).`
        : `Duplicate of ${file.duplicateOf}; keeping the newest copy.`,
      checked: true
    })
    handled.add(file.relPath)
  }

  // 2. Outdated builds, decided by build identity (version id / SHA-1), never
  // by comparing the provider's display name with the jar's version.
  const outdated = scan.files.filter(
    (file) => !handled.has(file.relPath) && !file.pinned && file.latest && isOutdated(file)
  )
  // One provider request per mod, four at a time: awaiting them one by one made
  // the review take longer than the downloads it prepares.
  const builds = new Map<string, Awaited<ReturnType<typeof resolveBuild>>>()
  await pool(outdated, 4, async (file) => {
    const latest = file.latest
    if (!latest) return
    builds.set(file.relPath, await resolveBuild(latest.provider, latest.projectId, latest.versionId))
  })
  for (const file of outdated) {
    const latest = file.latest
    if (!latest) continue
    const build = builds.get(file.relPath)
    if (!build) {
      unresolved.push(`A newer ${file.meta.name ?? file.fileName} exists but its download could not be resolved.`)
      continue
    }
    changes.push({
      id: newId('outdated'),
      kind: 'replace',
      action: 'clean',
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
      sha1: build.sha1,
      size: build.size,
      reason: `Newer build on ${latest.provider} (${latest.releaseType}).`,
      checked: true
    })
    handled.add(file.relPath)
  }

  for (const file of scan.files) {
    if (file.duplicateOf || handled.has(file.relPath)) continue
    if (file.compatibility === 'incompatible') {
      unresolved.push(
        `${file.meta.name ?? file.fileName} does not support this Minecraft version. Use “Solve incompatible mods” to remove it.`
      )
    }
    if (file.broken) unresolved.push(`${file.meta.name ?? file.fileName}: ${file.broken}`)
  }

  const summary = {
    remove: changes.filter((change) => change.kind === 'remove' && change.checked).length,
    replace: changes.filter((change) => change.kind === 'replace' && change.checked).length,
    add: changes.filter((change) => change.kind === 'add' && change.checked).length,
    keep: Math.max(
      0,
      scan.files.length - changes.filter((change) => change.kind === 'remove' && change.checked).length
    )
  }

  return {
    id: crypto.randomUUID(),
    taskId: ctx.taskId,
    instanceId: instance.id,
    action: 'clean',
    createdAt: Date.now(),
    mcVersion: scan.mcVersion,
    loader: scan.loader,
    changes,
    unresolved: [...new Set(unresolved)],
    warnings: scan.warnings,
    summary,
    scan
  }
}
