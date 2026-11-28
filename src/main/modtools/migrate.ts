import crypto from 'node:crypto'
import type { AppSettings, Instance, ModChange, ModPlan, ModScanResult } from '../../shared/types'
import { searchContent } from '../providers'
import { mainLog } from '../logger'
import { compatibleBuild } from './scan'
import type { PlanContext } from './clean'

/**
 * Mode B of Update modpack: move a mod set to another Minecraft version. The
 * plan is a per-mod compatibility report and, by default, is applied to a copy
 * so the original instance is never at risk.
 */

export interface MigrateOptions {
  mcVersion: string
  loaderVersion?: string
  mode: 'copy' | 'in-place'
  copyWorlds: boolean
  copyConfig: boolean
  copyResourcepacks: boolean
  copyShaders: boolean
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export async function planMigration(
  ctx: PlanContext,
  options: MigrateOptions
): Promise<ModPlan> {
  const { instance, scan, settings } = ctx
  if (instance.loader === 'vanilla') throw new Error('Vanilla does not use mods.')
  const target = options.mcVersion.trim()
  if (!target) throw new Error('Pick a Minecraft version to migrate to.')

  const changes: ModChange[] = []
  const unresolved: string[] = []

  // Duplicate copies would collide in the new instance, so they are dropped.
  for (const file of scan.files) {
    if (!file.duplicateOf || file.pinned) continue
    changes.push({
      id: newId('dupe'),
      kind: 'remove',
      action: 'migrate',
      category: 'duplicate',
      name: file.meta.name ?? file.fileName,
      fileName: file.fileName,
      relPath: file.relPath,
      iconUrl: file.iconUrl,
      fromVersion: file.meta.version,
      reason: `Duplicate of ${file.duplicateOf}; the new instance only keeps one copy.`,
      checked: true
    })
  }

  for (const file of scan.files) {
    if (file.duplicateOf) continue
    const label = file.meta.name ?? file.fileName
    const source = file.source
    if (!source?.provider) {
      // Local files cannot be looked up, so they are reported as not migrated.
      changes.push({
        id: newId('local'),
        kind: 'keep',
        action: 'migrate',
        category: 'incompatible',
        name: label,
        fileName: file.fileName,
        relPath: file.relPath,
        iconUrl: file.iconUrl,
        fromVersion: file.meta.version,
        reason: 'Local file with no online match: it stays in the original instance.',
        checked: false,
        blocked: 'Only mods found on Modrinth or CurseForge can be moved.'
      })
      unresolved.push(`${label} is local and has no build for Minecraft ${target}.`)
      continue
    }

    let build = await compatibleBuild(
      source.provider,
      source.projectId,
      target,
      instance.loader,
      settings.modtoolsChannel
    )
    let provider = source.provider
    let projectId = source.projectId
    let projectName = source.name ?? label

    // A project that only publishes on one platform is often on both.
    if (!build) {
      const other = source.provider === 'modrinth' ? 'curseforge' : 'modrinth'
      try {
        const results = await searchContent({
          provider: other,
          type: 'mod',
          query: source.name ?? label,
          mcVersion: target,
          loader: instance.loader,
          offset: 0,
          limit: 6
        })
        const hit = results.hits.find(
          (entry) =>
            normalize(entry.slug) === normalize(source.name ?? label) ||
            normalize(entry.name) === normalize(label)
        )
        if (hit) {
          const fallback = await compatibleBuild(hit.provider, hit.id, target, instance.loader, settings.modtoolsChannel)
          if (fallback) {
            build = fallback
            provider = hit.provider
            projectId = hit.id
            projectName = hit.name
          }
        }
      } catch (error) {
        mainLog.warn(`Fallback lookup failed for ${label}`, error)
      }
    }

    if (!build) {
      changes.push({
        id: newId('missing'),
        kind: 'keep',
        action: 'migrate',
        category: 'incompatible',
        name: label,
        fileName: file.fileName,
        relPath: file.relPath,
        iconUrl: file.iconUrl,
        fromVersion: file.meta.version,
        reason: `No build published for Minecraft ${target}.`,
        checked: false,
        blocked: `There is no ${instance.loader} build for ${target} yet.`
      })
      unresolved.push(`${label} has no build for Minecraft ${target}.`)
      continue
    }

    changes.push({
      id: newId('migrate'),
      kind: 'replace',
      action: 'migrate',
      category: 'outdated',
      name: projectName,
      fileName: file.fileName,
      relPath: file.relPath,
      iconUrl: file.iconUrl,
      fromVersion: file.meta.version,
      toVersion: build.name || build.fileName,
      provider,
      projectId,
      versionId: build.id,
      downloadUrl: build.url,
      sha1: build.sha1,
      size: build.size,
      reason: `Build for Minecraft ${target}.`,
      checked: true
    })
  }

  const summary = {
    remove: changes.filter((change) => change.kind === 'remove' && change.checked).length,
    replace: changes.filter((change) => change.kind === 'replace').length,
    add: 0,
    keep: changes.filter((change) => change.kind === 'keep').length
  }

  return {
    id: crypto.randomUUID(),
    taskId: ctx.taskId,
    instanceId: instance.id,
    action: 'migrate',
    createdAt: Date.now(),
    mcVersion: scan.mcVersion,
    loader: instance.loader,
    target: {
      mcVersion: target,
      loader: instance.loader,
      loaderVersion: options.loaderVersion,
      mode: options.mode,
      copyWorlds: options.copyWorlds,
      copyConfig: options.copyConfig,
      copyResourcepacks: options.copyResourcepacks,
      copyShaders: options.copyShaders
    },
    changes,
    unresolved: [...new Set(unresolved)],
    warnings: [
      ...scan.warnings,
      options.mode === 'copy'
        ? 'A new copy is created; the original instance stays untouched.'
        : 'Migrating worlds between versions can be irreversible. A snapshot is taken first.'
    ],
    summary,
    scan
  }
}
