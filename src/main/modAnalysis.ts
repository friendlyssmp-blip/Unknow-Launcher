import fs from 'node:fs'
import AdmZip from 'adm-zip'
import type { ContentType, LiveApply, Loader } from '../shared/types'

/**
 * Reads a downloaded file and decides whether it can join a running game.
 *
 * The rules are intentionally conservative: a mod that ships mixin configs,
 * an access widener or a Forge-style mod table can only be wired up by the
 * loader during startup, so the launcher says so instead of pretending.
 */

interface ModMeta {
  id?: string
  environment?: string
  mixins?: unknown
  accessWidener?: string
  entrypoints?: Record<string, unknown>
  quiltLoader?: Record<string, unknown>
}

export function analyzeContentFile(filePath: string, type: ContentType, loader: Loader): LiveApply {
  if (type === 'resourcepack') {
    return { state: 'live', reason: 'Resource packs reload in place.' }
  }
  if (type === 'datapack') {
    return { state: 'partial', reason: 'Saved. Run /reload in the world to apply it.' }
  }
  if (type === 'shader') {
    return { state: 'restart', reason: 'Shader pipelines are rebuilt at game start.' }
  }
  if (type !== 'mod') return { state: 'restart', reason: 'This file needs a game restart.' }
  if (loader === 'vanilla') return { state: 'restart', reason: 'Vanilla Minecraft cannot load mods.' }
  if (loader === 'forge' || loader === 'neoforge') {
    return { state: 'restart', reason: `${loader} builds its mod list and registries at startup.` }
  }
  if (!fs.existsSync(filePath)) return { state: 'restart', reason: 'The file is no longer on disk.' }

  let zip: AdmZip
  try {
    zip = new AdmZip(filePath)
  } catch {
    return { state: 'restart', reason: 'The launcher could not read this mod file.' }
  }

  const names = zip.getEntries().map((entry) => entry.entryName)
  const manifest = readText(zip, 'META-INF/MANIFEST.MF') ?? ''
  const meta = readModMeta(zip)
  const modId = meta.id

  const mixinConfigs = new Set<string>()
  const declared = meta.mixins
  if (Array.isArray(declared)) {
    for (const entry of declared) {
      if (typeof entry === 'string') mixinConfigs.add(entry)
      else if (entry && typeof entry === 'object' && 'config' in entry) {
        mixinConfigs.add(String((entry as { config: unknown }).config))
      }
    }
  }
  for (const name of names) {
    if (/(^|\/)[^/]*mixins?\.json$/i.test(name)) mixinConfigs.add(name)
  }
  const manifestMixins = /(?:^|\n)MixinConfigs:\s*(.+)/i.exec(manifest)
  if (manifestMixins) {
    for (const name of manifestMixins[1].split(',')) {
      if (name.trim()) mixinConfigs.add(name.trim())
    }
  }

  const accessWidener =
    Boolean(meta.accessWidener) || names.some((name) => /\.accesswidener$/i.test(name))

  if (meta.environment === 'server') {
    return { state: 'restart', reason: 'This mod runs on the server side only.', modId }
  }
  if (mixinConfigs.size > 0) {
    return {
      state: 'restart',
      reason: `Hooks ${mixinConfigs.size === 1 ? 'a mixin config' : `${mixinConfigs.size} mixin configs`}, which the loader applies at startup.`,
      modId
    }
  }
  if (accessWidener) {
    return { state: 'restart', reason: 'Uses an access widener, which the loader applies at startup.', modId }
  }

  const entrypoints = meta.entrypoints ?? {}
  const hasClientEntrypoint = ['main', 'client', 'init', 'preLaunch'].some((key) => key in entrypoints)
  if (!hasClientEntrypoint) {
    return { state: 'restart', reason: 'No client entrypoints were found in this mod.', modId }
  }

  return { state: 'live', reason: 'Event-based mod with no mixins or registry changes.', modId }
}

function readModMeta(zip: AdmZip): ModMeta {
  const fabric = readJson(zip, 'fabric.mod.json')
  if (fabric) {
    return {
      id: typeof fabric.id === 'string' ? fabric.id : undefined,
      environment: typeof fabric.environment === 'string' ? fabric.environment : undefined,
      mixins: fabric.mixins,
      accessWidener: typeof fabric.accessWidener === 'string' ? fabric.accessWidener : undefined,
      entrypoints: isRecord(fabric.entrypoints) ? fabric.entrypoints : undefined
    }
  }
  const quilt = readJson(zip, 'quilt.mod.json')
  if (quilt) {
    const loader = isRecord(quilt.quilt_loader) ? quilt.quilt_loader : {}
    return {
      id: typeof loader.id === 'string' ? loader.id : undefined,
      environment: typeof quilt.environment === 'string' ? quilt.environment : undefined,
      mixins: loader.mixins ?? quilt.mixins,
      accessWidener: typeof loader.access_widener === 'string' ? loader.access_widener : undefined,
      entrypoints: isRecord(loader.entrypoints) ? loader.entrypoints : undefined
    }
  }
  const toml = readText(zip, 'META-INF/neoforge.mods.toml') ?? readText(zip, 'META-INF/mods.toml')
  if (toml) {
    const id = /^\s*modId\s*=\s*"([^"]+)"/m.exec(toml)
    return { id: id?.[1] }
  }
  return {}
}

function readText(zip: AdmZip, name: string): string | null {
  try {
    const entry = zip.getEntry(name)
    return entry ? entry.getData().toString('utf-8') : null
  } catch {
    return null
  }
}

function readJson(zip: AdmZip, name: string): Record<string, unknown> | null {
  const text = readText(zip, name)
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as unknown
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
