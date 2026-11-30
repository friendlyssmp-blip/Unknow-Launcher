import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import AdmZip from 'adm-zip'
import { mainLog } from '../logger'
import { cacheDir } from '../paths'
import type { Loader, ModDependency, ModMetadata, ModNested } from '../../shared/types'

/**
 * One normalized view of the metadata every loader ships in its own format.
 *
 * The jar is opened as a zip and never extracted: the icon, when declared, is
 * copied once into the icon cache and served through the launcher protocol. An
 * instance with 70 mods used to send almost 2 MB of base64 on every scan.
 */

const ICON_LIMIT = 256 * 1024

const CONVENTIONAL_ICONS = ['icon.png', 'logo.png', 'pack.png', 'META-INF/logo.png']

/** Ids a mod never has to install: the game, Java and the loader itself. */
const BASE_IDS = new Set([
  'minecraft',
  'java',
  'fabricloader',
  'fabric-loader',
  'quilt_loader',
  'quilt-loader',
  'forge',
  'neoforge',
  'javafml',
  'lowcodefml',
  'mixinextras'
])

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

export interface ParsedModFile {
  meta: ModMetadata
  iconUrl?: string
  broken?: string
}

type ManifestKind = 'fabric' | 'quilt' | 'neoforge' | 'forge' | 'mcmod'

/** Order matters: a Quilt jar may also carry fabric.mod.json. */
function manifestOrder(loader: Loader): ManifestKind[] {
  switch (loader) {
    case 'quilt':
      return ['quilt', 'fabric', 'neoforge', 'forge', 'mcmod']
    case 'fabric':
    case 'legacyfabric':
      return ['fabric', 'quilt', 'neoforge', 'forge', 'mcmod']
    case 'neoforge':
      return ['neoforge', 'forge', 'fabric', 'quilt', 'mcmod']
    case 'forge':
      return ['forge', 'neoforge', 'fabric', 'quilt', 'mcmod']
    default:
      return ['fabric', 'quilt', 'neoforge', 'forge', 'mcmod']
  }
}

export function parseModFile(filePath: string, loader: Loader): ParsedModFile {
  const fileName = path.basename(filePath)
  let zip: AdmZip
  try {
    zip = new AdmZip(filePath)
    zip.getEntries()
  } catch {
    return { meta: emptyMeta(fileName), broken: 'The jar could not be opened (corrupt file).' }
  }

  let meta: ModMetadata | null = null
  for (const kind of manifestOrder(loader)) {
    meta = readManifest(zip, kind)
    if (meta) break
  }
  if (!meta) meta = fallbackByFileName(fileName)

  const iconPath = pickIcon(zip, meta.iconInZip, meta.modId)
  const iconUrl = iconPath ? readIcon(zip, iconPath) : undefined
  const nested = readNestedJars(zip, fileName)
  const broken =
    !meta.modId && !meta.version
      ? 'No loader metadata was found inside this jar.'
      : undefined
  return { meta: { ...meta, iconInZip: iconPath ?? meta.iconInZip, nested }, iconUrl, broken }
}

/** Used for jars whose manifest is unreadable, so the UI still shows a name. */
export function fallbackByFileName(fileName: string): ModMetadata {
  const base = fileName.replace(/\.disabled$/i, '').replace(/\.jar$/i, '')
  const words = base.split(/[-_+ ]+/).filter(Boolean)
  const version = versionFromFileName(fileName)
  return {
    modId: words[0]?.toLowerCase(),
    name: words.slice(0, Math.min(3, Math.max(1, words.length - 1))).join(' ') || base,
    version,
    versionFromFile: Boolean(version),
    loaders: [],
    mcVersions: [],
    provides: [],
    depends: [],
    breaks: []
  }
}

/** "sodium-fabric-0.5.8+build.1" → "0.5.8+build.1". */
export function versionFromFileName(fileName: string): string | undefined {
  const base = fileName.replace(/\.disabled$/i, '').replace(/\.jar$/i, '')
  const parts = base.split(/[-_+ ]+/).filter(Boolean)
  for (const part of parts.slice(1)) {
    const match = /^v?(\d+\.\d+(?:\.\d+)?(?:[.\-+][A-Za-z0-9.]+)?)$/.exec(part)
    if (match) return match[1]
  }
  return /(\d+\.\d+(?:\.\d+)?)/.exec(base)?.[1]
}

function emptyMeta(fileName: string): ModMetadata {
  return { ...fallbackByFileName(fileName), loaders: [] }
}

function readManifest(zip: AdmZip, kind: ManifestKind): ModMetadata | null {
  if (kind === 'fabric') {
    const raw = readJson(zip, 'fabric.mod.json')
    return raw ? fromFabric(raw) : null
  }
  if (kind === 'quilt') {
    const raw = readJson(zip, 'quilt.mod.json')
    return raw ? fromQuilt(raw) : null
  }
  if (kind === 'neoforge' || kind === 'forge') {
    const file = kind === 'neoforge' ? 'META-INF/neoforge.mods.toml' : 'META-INF/mods.toml'
    const text = readText(zip, file)
    return text ? fromToml(text, kind) : null
  }
  const raw = readJson(zip, 'mcmod.info')
  return raw ? fromMcmodInfo(raw) : null
}

function fromFabric(raw: Record<string, unknown>): ModMetadata {
  const depends = isRecord(raw.depends) ? raw.depends : {}
  const breaks = isRecord(raw.breaks) ? raw.breaks : {}
  const version = str(raw.version)
  const mcRange = rangeOf(depends.minecraft)
  return {
    modId: str(raw.id),
    name: str(raw.name) ?? str(raw.id),
    version,
    loaders: ['fabric'],
    mcVersions: versionsOf(depends.minecraft),
    mcRange,
    provides: stringList(raw.provides),
    depends: dependenciesOf(depends),
    breaks: dependenciesOf(breaks, 'incompatible'),
    iconInZip: typeof raw.icon === 'string' ? raw.icon : iconFromMap(raw.icon),
    environment: str(raw.environment)
  }
}

function fromQuilt(raw: Record<string, unknown>): ModMetadata {
  const loader = isRecord(raw.quilt_loader) ? raw.quilt_loader : raw
  const metadata = isRecord(loader.metadata) ? loader.metadata : {}
  const depends = Array.isArray(loader.depends) ? loader.depends : []
  const breaks = Array.isArray(loader.breaks) ? loader.breaks : []
  const minecraft = depends.find((entry) => isRecord(entry) && entry.id === 'minecraft')
  const dependency = (entry: unknown, type: ModDependency['type']): ModDependency | null => {
    if (!isRecord(entry) || typeof entry.id !== 'string') return null
    const id = entry.id
    if (BASE_IDS.has(id.toLowerCase())) return null
    return { modId: id, range: Array.isArray(entry.versions) ? str(entry.versions[0]) : undefined, type }
  }
  return {
    modId: str(loader.id),
    name: str(metadata.name) ?? str(loader.id),
    version: str(loader.version),
    loaders: ['quilt'],
    mcVersions: isRecord(minecraft) ? stringList(minecraft.versions) : [],
    mcRange: isRecord(minecraft) && Array.isArray(minecraft.versions) ? str(minecraft.versions[0]) : undefined,
    provides: Array.isArray(loader.provides) ? loader.provides.map((entry) => (isRecord(entry) ? str(entry.id) : undefined)).filter(isString) : [],
    depends: depends.map((entry) => dependency(entry, 'required')).filter(isDependency),
    breaks: breaks.map((entry) => dependency(entry, 'incompatible')).filter(isDependency),
    iconInZip: typeof metadata.icon === 'string' ? metadata.icon : iconFromMap(metadata.icon),
    environment: str(raw.environment)
  }
}

/**
 * Forge and NeoForge describe mods in TOML tables. A tiny section reader is
 * enough for the handful of keys the launcher needs, and it keeps the file
 * scannable even when a pack ships a hundred mods.
 */
function fromToml(text: string, kind: 'forge' | 'neoforge'): ModMetadata {
  const sections = splitSections(text)
  const mod = sections.find((entry) => entry.header === 'mods')
  const fields = parseTomlFields(mod?.body ?? '')
  const dependencies = sections.filter((entry) => entry.header.startsWith('dependencies.'))
  const depends: ModDependency[] = []
  const breaks: ModDependency[] = []
  let mcRange: string | undefined
  for (const section of dependencies) {
    const values = parseTomlFields(section.body)
    const id = values.modId
    if (!id) continue
    if (id === 'minecraft') {
      mcRange = values.versionRange ?? values.version
      continue
    }
    if (BASE_IDS.has(id.toLowerCase())) continue
    const type = values.type === 'incompatible' ? 'incompatible' : values.mandatory === 'false' ? 'optional' : 'required'
    const dependency: ModDependency = { modId: id, range: values.versionRange, type }
    if (type === 'incompatible') breaks.push(dependency)
    else depends.push(dependency)
  }
  return {
    modId: fields.modId,
    name: fields.displayName ?? fields.modId,
    version: fields.version,
    loaders: [kind],
    mcVersions: versionsOf(mcRange),
    mcRange,
    provides: [],
    depends,
    breaks,
    iconInZip: fields.logoFile || undefined,
    environment: undefined
  }
}

function fromMcmodInfo(raw: Record<string, unknown>): ModMetadata {
  // mcmod.info is either an array or an object with a modList array.
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.modList) ? (raw.modList as unknown[]) : [raw]
  const first = list.find(isRecord)
  if (!first) return fallbackByFileName('mcmod.info')
  const required = stringList(first.requiredMods).map((entry) => {
    const [id, range] = entry.split('@')
    return { modId: id, range, type: 'required' as const }
  })
  return {
    modId: str(first.modid) ?? str(first.modId),
    name: str(first.name),
    version: str(first.version),
    loaders: ['forge'],
    mcVersions: versionsOf(str(first.mcversion) ?? str(first.acceptedMinecraftVersions)),
    mcRange: str(first.acceptedMinecraftVersions),
    provides: [],
    depends: required.filter((entry) => !BASE_IDS.has(entry.modId.toLowerCase())),
    breaks: [],
    iconInZip: str(first.logoFile)
  }
}

const NESTED_MAX = 128
const NESTED_BYTES = 16 * 1024 * 1024
/**
 * Total bytes read from the inner jars of one mod. Fabric API nests dozens of
 * small jars, but a pack can embed hundreds of megabytes; reading them all was
 * a direct path to the launcher running out of memory during a scan.
 */
const NESTED_BUDGET_BYTES = 24 * 1024 * 1024

/**
 * Fabric API and friends ship dozens of jars inside META-INF/jars. Their ids
 * are installed dependencies (fabric-renderer-api-v1 and so on), so the scan
 * has to read them or every Fabric API user looks like it has 9 missing mods.
 * The inner zips are read in memory and never extracted.
 */
function readNestedJars(zip: AdmZip, fileName: string): ModNested[] {
  const nested: ModNested[] = []
  let budget = NESTED_BUDGET_BYTES
  let entries: AdmZip.IZipEntry[]
  try {
    entries = zip
      .getEntries()
      .filter((entry) => /^META-INF\/(jars|jarjar)\/[^/]+\.jar$/i.test(entry.entryName) && !entry.isDirectory)
      .slice(0, NESTED_MAX)
  } catch {
    return nested
  }
  for (const entry of entries) {
    try {
      if (entry.header.size > NESTED_BYTES) continue
      if (entry.header.size > budget) {
        mainLog.warn(
          `${fileName}: stopped reading nested jars after ${Math.round(NESTED_BUDGET_BYTES / (1024 * 1024))} MB`
        )
        break
      }
      const data = entry.getData()
      budget -= data.length
      const inner = new AdmZip(data)
      const fabric = readJson(inner, 'fabric.mod.json')
      const quilt = fabric ? null : readJson(inner, 'quilt.mod.json')
      const parsed = fabric ? nestedFromFabric(fabric) : quilt ? nestedFromQuilt(quilt) : null
      if (parsed) nested.push(parsed)
    } catch {
      // One unreadable inner jar must never fail the outer mod.
    }
  }
  return nested
}

function nestedFromFabric(raw: Record<string, unknown>): ModNested | null {
  const id = str(raw.id)
  if (!id) return null
  const depends = isRecord(raw.depends) ? raw.depends : {}
  const mcRange = rangeOf(depends.minecraft)
  return {
    modId: id,
    name: str(raw.name) ?? id,
    version: str(raw.version),
    provides: stringList(raw.provides),
    mcRange,
    mcVersions: versionsOf(mcRange)
  }
}

function nestedFromQuilt(raw: Record<string, unknown>): ModNested | null {
  const loader = isRecord(raw.quilt_loader) ? raw.quilt_loader : raw
  const id = str(loader.id)
  if (!id) return null
  const metadata = isRecord(loader.metadata) ? loader.metadata : {}
  const depends = Array.isArray(loader.depends) ? loader.depends : []
  const minecraft = depends.find((entry) => isRecord(entry) && entry.id === 'minecraft')
  const mcRange = isRecord(minecraft) && Array.isArray(minecraft.versions) ? str(minecraft.versions[0]) : undefined
  return {
    modId: id,
    name: str(metadata.name) ?? id,
    version: str(loader.version),
    provides: Array.isArray(loader.provides)
      ? loader.provides.map((entry) => (isRecord(entry) ? str(entry.id) : undefined)).filter(isString)
      : [],
    mcRange,
    mcVersions: versionsOf(mcRange)
  }
}

interface TomlSection {
  header: string
  body: string
}

function splitSections(text: string): TomlSection[] {
  const sections: TomlSection[] = []
  let header = ''
  let body: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*\[\[?([^\]]+)\]\]?\s*$/.exec(line)
    if (match) {
      sections.push({ header, body: body.join('\n') })
      header = match[1].trim()
      body = []
      continue
    }
    body.push(line)
  }
  sections.push({ header, body: body.join('\n') })
  return sections.filter((entry) => entry.header)
}

function parseTomlFields(body: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const line of body.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_.-]+)\s*=\s*(.+?)\s*$/.exec(line)
    if (!match) continue
    const raw = match[2].replace(/^["']|["']$/g, '').replace(/,$/, '')
    values[match[1]] = raw
  }
  return values
}

function dependenciesOf(source: Record<string, unknown>, type: ModDependency['type'] = 'required'): ModDependency[] {
  const result: ModDependency[] = []
  for (const [modId, value] of Object.entries(source)) {
    if (BASE_IDS.has(modId.toLowerCase())) continue
    const ranges = stringList(value)
    result.push({ modId, range: ranges[0], type })
  }
  return result
}

function rangeOf(value: unknown): string | undefined {
  return stringList(value)[0]
}

/** Concrete versions declared by a range, ignoring operators. */
function versionsOf(value: unknown): string[] {
  const versions: string[] = []
  for (const entry of stringList(value)) {
    if (!entry) continue
    if (entry.includes('*')) {
      versions.push('*')
      continue
    }
    for (const token of entry.split(/[\s,|]+/)) {
      const cleaned = token.replace(/^[<>=~^]+/, '').trim()
      if (/^\d+(\.\d+)*$/.test(cleaned)) versions.push(cleaned)
    }
  }
  return [...new Set(versions)]
}

function pickIcon(zip: AdmZip, declared: string | undefined, modId: string | undefined): string | undefined {
  const names = zip.getEntries().map((entry) => entry.entryName)
  const candidates = [
    declared,
    modId ? `assets/${modId}/icon.png` : undefined,
    modId ? `assets/${modId.toLowerCase()}/icon.png` : undefined,
    ...CONVENTIONAL_ICONS
  ].filter(isString)
  for (const candidate of candidates) {
    const match = names.find((name) => name.toLowerCase() === candidate.toLowerCase())
    if (match) return match
  }
  return undefined
}

/**
 * Writes the icon bytes once and returns a protocol URL. The renderer loads it
 * lazily and the file is reused by every later scan, so the update report never
 * carries image data.
 */
function cacheIcon(entryName: string, data: Buffer): string | undefined {
  const ext = path.extname(entryName).slice(1).toLowerCase()
  if (!MIME[ext]) return undefined
  try {
    const folder = path.join(cacheDir(), 'mod-icons')
    const hash = crypto.createHash('sha1').update(data).digest('hex').slice(0, 24)
    const target = path.join(folder, `${hash}.${ext}`)
    if (!fs.existsSync(target)) {
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(target, data)
    }
    return `unknow://media/${encodeURIComponent(target)}`
  } catch (error) {
    mainLog.warn(`Could not cache the icon ${entryName}`, error)
    return undefined
  }
}

function readIcon(zip: AdmZip, entryName: string): string | undefined {
  const entry = zip.getEntry(entryName)
  if (!entry) return undefined
  try {
    const data = entry.getData()
    // A huge "icon" is usually a banner or a texture atlas; skip it.
    if (!data.length || data.length > ICON_LIMIT) return undefined
    return cacheIcon(entryName, data)
  } catch {
    return undefined
  }
}

function iconFromMap(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  return str(value['1x']) ?? str(value['2x']) ?? str(value['icon'])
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
    if (Array.isArray(parsed)) return { modList: parsed }
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function stringList(value: unknown): string[] {
  if (typeof value === 'string') return value ? [value] : []
  if (Array.isArray(value)) return value.map((entry) => str(entry)).filter(isString)
  return []
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isDependency(value: ModDependency | null): value is ModDependency {
  return Boolean(value)
}

/** File stats kept next to the parsed metadata by the scanner. */
export function readModFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size
  } catch {
    return 0
  }
}
