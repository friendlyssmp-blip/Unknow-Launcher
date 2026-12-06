import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import AdmZip from 'adm-zip'
import type { Loader, ModDependency, ModMetadata, ModNested } from '../../shared/types'
import { parseTolerantJson } from './json'

/**
 * Pure jar reading: manifests, icons, nested jars and hashes. Nothing here
 * touches Electron, so the same code runs inside a worker thread, where the
 * scan does its heavy work instead of blocking the launcher window.
 */

/** Icons are real images: 3D skin layers ships a 350 KB PNG. */
const ICON_LIMIT = 2 * 1024 * 1024

const CONVENTIONAL_ICONS = ['icon.png', 'logo.png', 'pack.png', 'META-INF/logo.png']

const ICON_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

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

export interface JarIcon {
  entry: string
  bytes: Buffer
  ext: string
}

export interface ParsedJar {
  meta: ModMetadata
  icon?: JarIcon
  broken?: string
}

export interface FileHashes {
  sha1: string
  sha512: string
  murmur2: number
  size: number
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

/**
 * Reads one jar: metadata, the declared icon and the jars it bundles. The
 * caller decides where the icon bytes end up; nothing is written here.
 */
export function parseJar(filePath: string, loader: Loader): ParsedJar {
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

  // Forge and NeoForge ship `${file.jarVersion}` and expect the loader to
  // replace it from MANIFEST.MF. Without this the version (and sometimes the
  // name) was shown as a placeholder.
  const jarVersion = resolveJarVersion(zip, meta.version)
  if (jarVersion) meta = { ...meta, version: jarVersion, versionFromFile: false }

  const icon = readIcon(zip, meta, loader)
  const nested = readNestedJars(zip, fileName)
  const broken = !meta.modId && !meta.version ? 'No loader metadata was found inside this jar.' : undefined
  return {
    meta: { ...meta, iconInZip: icon?.entry ?? meta.iconInZip, nested },
    icon,
    broken
  }
}

const PLACEHOLDER_VERSION = /^\$\{(?:file\.)?jarVersion\}$|^\$jarVersion$|^@VERSION@$/i

/** Reads `Implementation-Version` for a `${file.jarVersion}` placeholder. */
function resolveJarVersion(zip: AdmZip, version?: string): string | undefined {
  if (!version) return undefined
  const clean = version.trim()
  if (!PLACEHOLDER_VERSION.test(clean)) return undefined
  const manifest = readText(zip, 'META-INF/MANIFEST.MF')
  if (!manifest) return undefined
  const match = /^[ \t]*(?:Implementation-Version|Specification-Version)[ \t]*:[ \t]*(.+)$/im.exec(manifest)
  const resolved = match?.[1]?.trim()
  return resolved && !PLACEHOLDER_VERSION.test(resolved) ? resolved : undefined
}

/**
 * Used for jars whose manifest is unreadable, so the UI still shows a name.
 * It never invents a mod id: the first word of the file name is not an id
 * (entity_model_features, entity_sound_features and entity_texture_features
 * all start with "entity"), and that guess made three different mods look
 * like copies of one.
 */
export function fallbackByFileName(fileName: string): ModMetadata {
  const base = fileName.replace(/\.disabled$/i, '').replace(/\.jar$/i, '')
  const words = base.split(/[-_+ ]+/).filter(Boolean)
  const version = versionFromFileName(fileName)
  return {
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
    environment: str(raw.environment),
    authors: people(raw.authors)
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
    provides: Array.isArray(loader.provides)
      ? loader.provides.map((entry) => (isRecord(entry) ? str(entry.id) : undefined)).filter(isString)
      : [],
    depends: depends.map((entry) => dependency(entry, 'required')).filter(isDependency),
    breaks: breaks.map((entry) => dependency(entry, 'incompatible')).filter(isDependency),
    iconInZip: typeof metadata.icon === 'string' ? metadata.icon : iconFromMap(metadata.icon),
    environment: str(raw.environment),
    authors: people(metadata.authors ?? raw.authors)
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
    // Forge has no environment field, but packs ship `side` often enough
    // that reading it costs nothing and explains the Environment column.
    environment: sideOf(fields.side),
    authors: people(fields.authors)
  }
}

function sideOf(value: string | undefined): string | undefined {
  if (!value) return undefined
  const side = value.trim().toLowerCase()
  if (side === 'client' || side === 'server') return side
  if (side === 'both' || side === '*') return 'both'
  return undefined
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
    iconInZip: str(first.logoFile),
    authors: people(first.authorList ?? first.author)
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
  void fileName
  for (const entry of entries) {
    try {
      if (entry.header.size > NESTED_BYTES) continue
      if (entry.header.size > budget) break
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

/**
 * Icon paths are written by mod authors in every shape: "./icon.png",
 * "/assets/x/icon.png", "assets\\x\\icon.png" or a size map. They are compared
 * normalized, so the declared path always wins over a conventional one.
 */
function normalizeEntryPath(value: string): string {
  return value
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^\.\//, '')
    .replace(/\/{2,}/g, '/')
    .trim()
}

function readIcon(zip: AdmZip, meta: ModMetadata, loader: Loader): JarIcon | undefined {
  let entries: AdmZip.IZipEntry[]
  try {
    entries = zip.getEntries()
  } catch {
    return undefined
  }
  const byPath = new Map<string, AdmZip.IZipEntry>()
  for (const entry of entries) {
    if (entry.isDirectory) continue
    byPath.set(normalizeEntryPath(entry.entryName).toLowerCase(), entry)
  }

  const declared = meta.iconInZip ? normalizeEntryPath(meta.iconInZip).toLowerCase() : undefined
  const candidates: string[] = []
  if (declared) candidates.push(declared)
  if (meta.modId) {
    const id = meta.modId.toLowerCase()
    candidates.push(`assets/${id}/icon.png`, `assets/${id}/logo.png`, `assets/${id}/icon.gif`, `assets/${id}/icon.webp`)
  }
  candidates.push(...CONVENTIONAL_ICONS)

  for (const candidate of candidates) {
    const entry = byPath.get(candidate.toLowerCase())
    const icon = entry ? iconFromEntry(entry) : undefined
    if (icon) return icon
  }

  // Last resort inside the jar: a small image named like an icon, never a
  // texture atlas.
  const loose = entries.find((entry) => {
    const name = normalizeEntryPath(entry.entryName).toLowerCase()
    if (!/(^|\/)(icon|logo)\.(png|gif|webp|jpg|jpeg)$/.test(name)) return false
    if (name.includes('/textures/')) return false
    return entry.header.size > 0 && entry.header.size <= ICON_LIMIT
  })
  if (loose) {
    const direct = iconFromEntry(loose)
    if (direct) return direct
  }

  // A jar that bundles its own add-on may carry the icon inside it.
  return nestedIcon(zip, entries, meta, loader)
}

function nestedIcon(zip: AdmZip, entries: AdmZip.IZipEntry[], meta: ModMetadata, loader: Loader): JarIcon | undefined {
  const id = meta.modId?.toLowerCase()
  if (!id) return undefined
  void loader
  const inner = entries.filter((entry) => /^META-INF\/(jars|jarjar)\/[^/]+\.jar$/i.test(entry.entryName))
  for (const entry of inner.slice(0, 32)) {
    try {
      const archive = new AdmZip(entry.getData())
      const fabric = readJson(archive, 'fabric.mod.json')
      if (!fabric || str(fabric.id)?.toLowerCase() !== id) continue
      return readIcon(archive, fromFabric(fabric), 'fabric')
    } catch {
      // Ignore an unreadable inner jar.
    }
  }
  void zip
  return undefined
}

function iconFromEntry(entry: AdmZip.IZipEntry): JarIcon | undefined {
  const ext = path.extname(entry.entryName).slice(1).toLowerCase()
  if (!ICON_EXTENSIONS.has(ext)) return undefined
  const size = entry.header.size
  if (!size || size > ICON_LIMIT) return undefined
  try {
    const bytes = entry.getData()
    if (!bytes.length) return undefined
    if (!looksLikeImage(bytes)) return undefined
    return { entry: entry.entryName, bytes, ext }
  } catch {
    return undefined
  }
}

/** A PNG/JPEG/GIF/WebP signature; guards against renamed text files. */
export function looksLikeImage(buffer: Buffer): boolean {
  if (buffer.length < 16) return false
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return true
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return true
  const head = buffer.toString('ascii', 0, 6)
  if (head === 'GIF87a' || head === 'GIF89a') return true
  return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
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
  const parsed = parseTolerantJson(text)
  if (Array.isArray(parsed)) return { modList: parsed }
  return isRecord(parsed) ? parsed : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** Authors are a string, a list of strings or a list of `{ name }` objects. */
function people(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;]/) : []
  return list
    .map((entry) => (isRecord(entry) ? str(entry.name) : str(entry)))
    .filter(isString)
    .map((entry) => entry.replace(/<[^>]*>/g, '').trim())
    .filter(Boolean)
    .slice(0, 8)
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

/** Jars above this size are not fingerprinted; they are almost never mods. */
const MAX_HASH_BYTES = 160 * 1024 * 1024

export function murmur2Fingerprint(buffer: Buffer): number {
  // CurseForge strips tab, line feed, carriage return and space before hashing.
  const filtered = Buffer.allocUnsafe(buffer.length)
  let length = 0
  for (let index = 0; index < buffer.length; index++) {
    const byte = buffer[index]
    if (byte === 9 || byte === 10 || byte === 13 || byte === 32) continue
    filtered[length++] = byte
  }

  const m = 0x5bd1e995
  const r = 24
  let h = 1 ^ length
  let index = 0
  while (length - index >= 4) {
    let k =
      (filtered[index] & 0xff) |
      ((filtered[index + 1] & 0xff) << 8) |
      ((filtered[index + 2] & 0xff) << 16) |
      ((filtered[index + 3] & 0xff) << 24)
    k = Math.imul(k, m)
    k ^= k >>> r
    k = Math.imul(k, m)
    h = Math.imul(h, m) ^ k
    index += 4
  }
  const remaining = length - index
  if (remaining === 3) h ^= (filtered[index + 2] & 0xff) << 16
  if (remaining >= 2) h ^= (filtered[index + 1] & 0xff) << 8
  if (remaining >= 1) {
    h ^= filtered[index] & 0xff
    h = Math.imul(h, m)
  }
  h ^= h >>> 13
  h = Math.imul(h, m)
  h ^= h >>> 15
  return h >>> 0
}

export function computeHashes(file: string): FileHashes {
  const buffer = fs.readFileSync(file)
  if (buffer.length > MAX_HASH_BYTES) {
    throw new Error(`${path.basename(file)} is too large to fingerprint.`)
  }
  return {
    sha1: crypto.createHash('sha1').update(buffer).digest('hex'),
    sha512: crypto.createHash('sha512').update(buffer).digest('hex'),
    murmur2: murmur2Fingerprint(buffer),
    size: buffer.length
  }
}
