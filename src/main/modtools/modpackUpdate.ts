import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { ContentFile, Instance, Loader, ModChange, ModPlan } from '../../shared/types'
import { cacheDir, ensureDir } from '../paths'
import { downloadToFile, pool, sha1File } from '../net'
import { getContentFile, getContentFiles } from '../providers'
import { instanceRoot, listContent } from '../instances'
import { mainLog } from '../logger'
import type { PlanContext } from './clean'

/**
 * Mode A of Update modpack: apply a newer version of the pack the instance came
 * from. Only the pack's own files move; user mods, worlds and configs stay.
 */

interface PackFile {
  key: string
  projectId?: string
  versionId?: string
  relPath?: string
  url?: string
  sha1?: string
  size?: number
  fileName: string
}

interface PackContents {
  mcVersion?: string
  loader?: Loader
  loaderVersion?: string
  mods: PackFile[]
  overrides: string[]
}

interface CfManifest {
  minecraft?: { version?: string; modLoaders?: { id: string; primary: boolean }[] }
  files?: { projectID: number; fileID: number; required: boolean }[]
  overrides?: string
}

interface MrIndex {
  files?: { path: string; hashes?: { sha1?: string }; downloads?: string[]; fileSize?: number }[]
  dependencies?: Record<string, string>
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

/** Downloads a pack archive once and keeps it in the cache for the apply step. */
async function packArchive(provider: 'curseforge' | 'modrinth', projectId: string, versionId: string): Promise<{ file: string; archive: ContentFile }> {
  const record = await getContentFile(provider, projectId, versionId)
  if (!record.url) throw new Error('This pack version has no downloadable file.')
  const dir = ensureDir(path.join(cacheDir(), 'modtools', 'packs'))
  // Deterministic name: the update plan reads the same archive twice (mods and
  // then overrides) and used to download the whole pack again every time.
  const target = path.join(
    dir,
    `${provider}-${projectId}-${versionId}-${record.fileName.replace(/[<>:"/\\|?*]/g, '_')}`
  )
  if (!fs.existsSync(target)) {
    await downloadToFile(record.url, target, {
      sha1: record.sha1,
      size: record.size,
      label: record.fileName,
      detail: 'Modpack version',
      kind: 'asset'
    })
  }
  return { file: target, archive: record }
}

async function readPack(provider: 'curseforge' | 'modrinth', projectId: string, versionId: string): Promise<PackContents> {
  const { file } = await packArchive(provider, projectId, versionId)
  const zip = new AdmZip(file)
  const names = zip.getEntries().map((entry) => entry.entryName)
  const overridePrefixes = ['overrides/', 'client-overrides/']
  const overrides = names.filter(
    (name) =>
      !name.endsWith('/') &&
      overridePrefixes.some((prefix) => name.startsWith(prefix)) &&
      !name.endsWith('.jar') &&
      !name.endsWith('.jar.disabled')
  )

  if (names.includes('modrinth.index.json')) {
    const index = JSON.parse(zip.readAsText('modrinth.index.json')) as MrIndex
    const dependencies = index.dependencies ?? {}
    const loader: Loader =
      dependencies['fabric-loader'] !== undefined
        ? 'fabric'
        : dependencies['quilt-loader'] !== undefined
          ? 'quilt'
          : dependencies.neoforge !== undefined
            ? 'neoforge'
            : dependencies.forge !== undefined
              ? 'forge'
              : 'vanilla'
    return {
      mcVersion: dependencies.minecraft,
      loader,
      loaderVersion: dependencies[`${loader === 'neoforge' ? 'neoforge' : loader === 'quilt' ? 'quilt-loader' : loader === 'forge' ? 'forge' : 'fabric-loader'}`],
      mods: (index.files ?? [])
        .filter((entry) => entry.path?.startsWith('mods/') && entry.downloads?.length)
        .map((entry) => ({
          key: entry.path,
          relPath: entry.path,
          url: entry.downloads?.[0],
          sha1: entry.hashes?.sha1,
          size: entry.fileSize,
          fileName: path.posix.basename(entry.path)
        })),
      overrides
    }
  }

  const manifest = JSON.parse(zip.readAsText('manifest.json')) as CfManifest
  const loaderToken = manifest.minecraft?.modLoaders?.find((entry) => entry.primary)?.id ?? manifest.minecraft?.modLoaders?.[0]?.id ?? ''
  const [loaderName, loaderVersion] = loaderToken.split(/-(.+)/)
  const loader: Loader =
    loaderName === 'neoforge' ? 'neoforge' : loaderName === 'quilt' ? 'quilt' : loaderName === 'forge' ? 'forge' : loaderName === 'fabric' ? 'fabric' : 'vanilla'
  const files = (manifest.files ?? []).filter((entry) => entry.required !== false)
  const resolved: PackFile[] = []
  await pool(files, 6, async (entry) => {
    try {
      const record = await getContentFile('curseforge', String(entry.projectID), String(entry.fileID))
      if (!record.url) return
      resolved.push({
        key: `cf:${entry.projectID}`,
        projectId: String(entry.projectID),
        versionId: String(entry.fileID),
        url: record.url,
        sha1: record.sha1,
        size: record.size,
        fileName: record.fileName
      })
    } catch (error) {
      mainLog.warn(`Pack file ${entry.projectID}/${entry.fileID} could not be resolved`, error)
    }
  })
  return {
    mcVersion: manifest.minecraft?.version,
    loader,
    loaderVersion: loaderVersion || undefined,
    mods: resolved,
    overrides
  }
}

export async function planPackUpdate(ctx: PlanContext, versionId?: string): Promise<ModPlan> {
  const { instance, scan } = ctx
  const origin = instance.modpack
  if (!origin) throw new Error('This instance was not imported from a modpack, so it has no versions to update to.')

  const files = await getContentFiles(origin.provider, origin.projectId)
  const packs = files
    .filter((entry) => entry.url)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .map((entry) => ({
      id: entry.id,
      name: entry.name || entry.fileName,
      version: entry.name || entry.fileName,
      date: entry.date,
      changelog: entry.changelog
    }))
  if (!packs.length) throw new Error('This modpack has no downloadable versions.')

  const target = packs.find((entry) => entry.id === versionId) ?? packs[0]
  if (target.id === origin.versionId) {
    return {
      id: crypto.randomUUID(),
      taskId: ctx.taskId,
      instanceId: instance.id,
      action: 'update-pack',
      createdAt: Date.now(),
      mcVersion: scan.mcVersion,
      loader: scan.loader,
      changes: [],
      unresolved: [],
      warnings: ['This instance is already on the newest version of the pack.'],
      summary: { remove: 0, replace: 0, add: 0, keep: scan.files.length },
      scan,
      packs: packs.slice(0, 30),
      target: { packVersionId: target.id, packVersionName: target.version, packVersion: target.version }
    }
  }

  const next = await readPack(origin.provider, origin.projectId, target.id)
  let previous: PackContents | null = null
  try {
    previous = await readPack(origin.provider, origin.projectId, origin.versionId)
  } catch (error) {
    mainLog.warn('Could not read the previous pack version; removals are skipped', error)
  }

  const targetKeys = new Set(next.mods.map((entry) => entry.key))
  const previousKeys = new Map((previous?.mods ?? []).map((entry) => [entry.key, entry]))
  const current = await listContent(instance.id, 'mod')
  const changes: ModChange[] = []

  for (const mod of next.mods) {
    const before = previousKeys.get(mod.key)
    const installed = current.find(
      (entry) =>
        (mod.projectId && entry.projectId === mod.projectId) ||
        entry.fileName === mod.fileName ||
        entry.fileName.replace(/\.disabled$/i, '') === mod.fileName
    )
    const isNew = !before
    const changed = !isNew && before && (before.versionId !== mod.versionId || before.fileName !== mod.fileName)
    if (!isNew && !changed && installed) continue
    changes.push({
      id: newId(isNew ? 'pack-add' : 'pack-update'),
      kind: isNew ? 'add' : 'replace',
      action: 'update-pack',
      category: 'pack',
      name: mod.fileName.replace(/\.jar$/i, ''),
      fileName: mod.fileName,
      relPath: installed?.relPath,
      fromVersion: before?.fileName,
      toVersion: mod.fileName,
      provider: mod.projectId ? origin.provider : undefined,
      projectId: mod.projectId,
      versionId: mod.versionId,
      downloadUrl: mod.url,
      sha1: mod.sha1,
      size: mod.size,
      reason: isNew ? 'Added in this pack version.' : 'Updated by this pack version.',
      checked: true
    })
  }

  // Removals only touch files the previous pack version shipped.
  if (previous) {
    for (const [key, mod] of previousKeys) {
      if (targetKeys.has(key)) continue
      const installed = current.find(
        (entry) => (mod.projectId && entry.projectId === mod.projectId) || entry.fileName === mod.fileName
      )
      if (!installed) continue
      changes.push({
        id: newId('pack-remove'),
        kind: 'remove',
        action: 'update-pack',
        category: 'pack',
        name: installed.name,
        fileName: installed.fileName,
        relPath: installed.relPath,
        iconUrl: installed.iconUrl,
        fromVersion: installed.versionName,
        reason: 'Removed from the pack in this version.',
        checked: true
      })
    }
  }

  // Overrides: never silently overwrite a file the user edited.
  const nextArchive = await packArchive(origin.provider, origin.projectId, target.id)
  const zip = new AdmZip(nextArchive.file)
  const root = instanceRoot(instance.id)
  let overridesChanged = 0
  for (const entryName of next.overrides) {
    const prefix = entryName.startsWith('client-overrides/') ? 'client-overrides/' : 'overrides/'
    const relPath = entryName.slice(prefix.length)
    const dest = path.join(root, relPath)
    const existing = fs.existsSync(dest)
    if (existing) {
      const existingSha = await sha1File(dest)
      const packSha = sha1FileFromZip(zip, entryName)
      if (existingSha === packSha) continue
      overridesChanged += 1
      changes.push({
        id: newId('override'),
        kind: 'replace',
        action: 'update-pack',
        category: 'override',
        name: path.posix.basename(relPath),
        fileName: path.posix.basename(relPath),
        relPath,
        reason: 'The pack changed this file and you have your own version.',
        checked: false,
        blocked: 'Check it to let the pack overwrite your file.'
      })
      continue
    }
    changes.push({
      id: newId('override'),
      kind: 'add',
      action: 'update-pack',
      category: 'override',
      name: path.posix.basename(relPath),
      fileName: path.posix.basename(relPath),
      relPath,
      reason: 'New file shipped by the pack.',
      checked: true
    })
  }

  const unresolved: string[] = []
  if (!previous) unresolved.push('The previous pack version could not be read, so removed files were not detected.')
  if (next.mcVersion && next.mcVersion !== instance.mcVersion) {
    unresolved.push(
      `This pack version targets Minecraft ${next.mcVersion}; the instance will be moved from ${instance.mcVersion}.`
    )
  }

  const summary = {
    remove: changes.filter((change) => change.kind === 'remove' && change.checked).length,
    replace: changes.filter((change) => change.kind === 'replace').length,
    add: changes.filter((change) => change.kind === 'add').length,
    keep: Math.max(0, current.length - changes.filter((change) => change.kind === 'remove').length)
  }

  return {
    id: crypto.randomUUID(),
    taskId: ctx.taskId,
    instanceId: instance.id,
    action: 'update-pack',
    createdAt: Date.now(),
    mcVersion: scan.mcVersion,
    loader: scan.loader,
    target: {
      packVersionId: target.id,
      packVersionName: target.version,
      packVersion: target.version,
      mcVersion: next.mcVersion,
      loader: next.loader,
      loaderVersion: next.loaderVersion,
      archivePath: nextArchive.file
    },
    changes,
    unresolved,
    warnings: [
      ...scan.warnings,
      overridesChanged
        ? `${overridesChanged} file(s) you changed are shipped again by this pack version; they are unchecked until you confirm.`
        : ''
    ].filter(Boolean),
    summary,
    scan,
    changelog: target.changelog,
    packs: packs.slice(0, 30)
  }
}

function sha1FileFromZip(zip: AdmZip, name: string): string {
  const entry = zip.getEntry(name)
  if (!entry) return ''
  return crypto.createHash('sha1').update(entry.getData()).digest('hex')
}

