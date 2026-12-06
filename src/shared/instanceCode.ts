import type { Loader } from './types'

/**
 * Portable instance code, shared by the exporter, the importer and the tests.
 *
 * Two shapes exist:
 * - long code: `UNK1-` + base64url(gzip(JSON)), self-contained and readable
 *   without an account.
 * - share code: nine characters, letters and numbers, no prefix. The first six
 *   are the id of an anonymous upload and the last three travel inside the
 *   document, so all nine mean something. It needs no account on either side;
 *   any launcher can read it. Codes from 0.9.5 and 0.9.6 were `UNK-` plus the
 *   six-character id, and still read.
 *
 * Codes made by 0.9.0–0.9.4 point at a private gist instead: 26 Crockford
 * characters that still decode for anyone who already has a GitHub token. They
 * are read-only compatibility, never created any more.
 *
 * The document only ever describes content the importer has to download again
 * or files it can write. Accounts, tokens, local paths and worlds are never
 * part of it: worlds travel only inside a file export.
 */

export const INSTANCE_CODE_SCHEMA = 1
export const INSTANCE_CODE_KIND = 'unknow-instance'
export const LONG_CODE_PREFIX = 'UNK1-'
/** Only the 0.9.5 and 0.9.6 codes carried it on screen; a share code has none. */
export const SHORT_CODE_PREFIX = 'UNK-'

/** Where the UI starts warning about a long code, and where it refuses it. */
export const WARN_LONG_CODE_CHARS = 4_000
export const MAX_LONG_CODE_CHARS = 100_000

export const MAX_CODE_MODS = 600
export const MAX_CODE_FILES = 60
export const MAX_CODE_FILE_BYTES = 200 * 1024
export const MAX_CODE_FILES_BYTES = 2 * 1024 * 1024
export const MAX_CODE_NAME_CHARS = 80

const LOADERS: Loader[] = ['vanilla', 'fabric', 'legacyfabric', 'forge', 'neoforge', 'quilt']
/** Windows refuses these names with or without an extension. */
const RESERVED_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/** Content a code can point at; a world is never one of them. */
export type CodePart = 'mod' | 'resourcepack' | 'shader' | 'datapack'

const CODE_PARTS: CodePart[] = ['mod', 'resourcepack', 'shader', 'datapack']

export interface InstanceCodeMod {
  provider: 'curseforge' | 'modrinth'
  projectId: string
  fileId: string
  sha1?: string
  size?: number
  fileName?: string
  name?: string
  /** Missing on older codes, which only ever carried mods. */
  type?: CodePart
}

/** A small text config, embedded so the code works without a file archive. */
export interface InstanceCodeFile {
  path: string
  text: string
}

/** Package metadata typed in the export dialog. */
export interface InstanceCodePack {
  name?: string
  /** Author of the pack; never the person who imported it. */
  author?: string
  /** Shown as the pack version by the importer and in a .mrpack index. */
  version?: string
  /** Recommended heap in MB, applied to a new instance when accepted. */
  ramMb?: number
}

export interface InstanceCode {
  schemaVersion: number
  kind: typeof INSTANCE_CODE_KIND
  name: string
  description?: string
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  group?: string
  mods: InstanceCodeMod[]
  files: InstanceCodeFile[]
  pack?: InstanceCodePack
  /** Present on short codes that stop working after this moment. */
  expiresAt?: number
  /** When the code was built, so an import shows how old it is. */
  builtAt: number
  launcher: string
  /** The last three characters of a share code, carried inside the document. */
  shareToken?: string
}

export interface InstanceCodeSummary {
  name: string
  mcVersion: string
  loader: Loader
  loaderVersion?: string
  description?: string
  mods: number
  configs: number
  builtAt: number
}

export type CodeValidation =
  { ok: true; code: InstanceCode; warnings: string[] } | { ok: false; errors: string[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Byte length that works in the main process and in the renderer alike. */
export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, limit)
}

/**
 * Accepts only relative paths that stay inside the instance folder. Absolute
 * paths, drive letters, `..` segments, control characters and Windows reserved
 * names are refused instead of being normalised into something surprising.
 */
export function safeCodePath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const raw = value.replace(/\\/g, '/').trim()
  if (!raw || raw.length > 240) return null
  if (raw.startsWith('/') || /^[a-z]:/i.test(raw)) return null
  const segments = raw.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null
  if (segments.some((segment) => /[<>:"|?*\u0000-\u001f]/.test(segment))) return null
  if (segments.some((segment) => /[. ]$/.test(segment))) return null
  if (segments.some((segment) => RESERVED_NAMES.test(segment))) return null
  if (segments.some((segment) => utf8Length(segment) > 120)) return null
  return segments.join('/')
}

/** Strips `ghp_`/`gho_` tokens from anything that may reach a log file. */
export function redactSecrets(value: string): string {
  return value.replace(/\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, 'ghp_[redacted]')
}

export function validateInstanceCode(raw: unknown): CodeValidation {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isRecord(raw)) return { ok: false, errors: ['The code does not contain a JSON object.'] }

  if (raw.schemaVersion !== INSTANCE_CODE_SCHEMA) {
    errors.push(
      `Unsupported schemaVersion ${String(raw.schemaVersion)}. This launcher reads version ${INSTANCE_CODE_SCHEMA}.`
    )
  }
  if (raw.kind !== INSTANCE_CODE_KIND) {
    errors.push('This is not an Unknow Launcher instance code.')
  }

  const name = text(raw.name, MAX_CODE_NAME_CHARS)
  if (!name) errors.push('The code does not name the instance.')

  const mcVersion = text(raw.mcVersion, 32)
  if (!/^\d+\.\d+(\.\d+)?(-[A-Za-z0-9._-]+)?$/.test(mcVersion)) {
    errors.push('The code does not name a valid Minecraft version.')
  }

  const loader = LOADERS.includes(raw.loader as Loader) ? (raw.loader as Loader) : null
  if (!loader) errors.push('The code uses an unknown mod loader.')

  const loaderVersion = text(raw.loaderVersion, 64)
  if (loader && loader !== 'vanilla' && !loaderVersion) {
    errors.push('The code does not name a loader version.')
  }

  const rawMods = Array.isArray(raw.mods) ? raw.mods : []
  if (!Array.isArray(raw.mods)) errors.push('The code has no mod list.')
  if (rawMods.length > MAX_CODE_MODS) {
    errors.push(`The code lists ${rawMods.length} mods; the limit is ${MAX_CODE_MODS}.`)
  }
  const mods: InstanceCodeMod[] = []
  const seen = new Set<string>()
  for (const entry of rawMods) {
    if (!isRecord(entry)) {
      errors.push('One entry in the mod list is not an object.')
      continue
    }
    const provider =
      entry.provider === 'curseforge' || entry.provider === 'modrinth' ? entry.provider : null
    const projectId = text(entry.projectId, 64)
    const fileId = text(entry.fileId, 64)
    if (!provider || !projectId || !fileId) {
      errors.push('One mod is missing its provider, project or file.')
      continue
    }
    const key = `${provider}:${projectId}:${fileId}`
    if (seen.has(key)) continue
    seen.add(key)
    const sha1 = text(entry.sha1, 40)
    const size = Number(entry.size)
    const type = CODE_PARTS.includes(entry.type as CodePart) ? (entry.type as CodePart) : undefined
    mods.push({
      provider,
      projectId,
      fileId,
      sha1: /^[0-9a-f]{40}$/i.test(sha1) ? sha1.toLowerCase() : undefined,
      size: Number.isFinite(size) && size > 0 ? size : undefined,
      fileName: text(entry.fileName, 160) || undefined,
      name: text(entry.name, 120) || undefined,
      type: type && type !== 'mod' ? type : undefined
    })
  }

  const rawFiles = Array.isArray(raw.files) ? raw.files : []
  if (rawFiles.length > MAX_CODE_FILES) {
    errors.push(`The code embeds ${rawFiles.length} files; the limit is ${MAX_CODE_FILES}.`)
  }
  const files: InstanceCodeFile[] = []
  let filesBytes = 0
  for (const entry of rawFiles) {
    if (!isRecord(entry) || typeof entry.text !== 'string') {
      errors.push('One embedded file has no text content.')
      continue
    }
    const filePath = safeCodePath(entry.path)
    if (!filePath) {
      errors.push(`Unsafe path in the code: ${String(entry.path).slice(0, 80)}`)
      continue
    }
    const bytes = utf8Length(entry.text)
    if (bytes > MAX_CODE_FILE_BYTES) {
      errors.push(`${filePath} is larger than ${MAX_CODE_FILE_BYTES / 1024} KB.`)
      continue
    }
    filesBytes += bytes
    files.push({ path: filePath, text: entry.text })
  }
  if (filesBytes > MAX_CODE_FILES_BYTES) {
    errors.push('The embedded files are larger than the 2 MB budget of a code.')
  }
  if (mods.length === 0 && files.length === 0) {
    warnings.push('This code carries no mods and no config: the instance would be empty.')
  }

  const pack = validatePack(raw.pack)
  const expiresAt = Number(raw.expiresAt)
  const builtAt = Number(raw.builtAt)
  const code: InstanceCode = {
    schemaVersion: INSTANCE_CODE_SCHEMA,
    kind: INSTANCE_CODE_KIND,
    name,
    description: text(raw.description, 400) || undefined,
    mcVersion,
    loader: loader ?? 'vanilla',
    loaderVersion: loaderVersion || undefined,
    group: text(raw.group, MAX_CODE_NAME_CHARS) || undefined,
    mods,
    files,
    pack,
    expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? Math.round(expiresAt) : undefined,
    builtAt: Number.isFinite(builtAt) && builtAt > 0 ? builtAt : Date.now(),
    launcher: text(raw.launcher, 40) || 'Unknow Launcher',
    shareToken: SHARE_TOKEN.test(text(raw.shareToken, 8).toUpperCase())
      ? text(raw.shareToken, 8).toUpperCase()
      : undefined
  }
  if (errors.length) return { ok: false, errors }
  return { ok: true, code, warnings }
}

function validatePack(raw: unknown): InstanceCodePack | undefined {
  if (!isRecord(raw)) return undefined
  const name = text(raw.name, MAX_CODE_NAME_CHARS)
  const version = text(raw.version, 32)
  const ram = Number(raw.ramMb)
  const ramMb = Number.isFinite(ram) ? Math.round(ram) : 0
  const author = text(raw.author, MAX_CODE_NAME_CHARS)
  const pack: InstanceCodePack = {
    name: name || undefined,
    version: version || undefined,
    ramMb: ramMb >= 512 && ramMb <= 32_768 ? ramMb : undefined
  }
  // Only written when the code carries one, so an older code compares equal.
  if (author) pack.author = author
  return pack.name || pack.author || pack.version || pack.ramMb ? pack : undefined
}

/** True once an expiry date has passed; a code without one never expires. */
export function codeExpired(code: InstanceCode, now = Date.now()): boolean {
  return typeof code.expiresAt === 'number' && code.expiresAt <= now
}

/**
 * The code as the result card shows it: nine characters are short enough to
 * read as they are, and a long code is returned untouched so the characters
 * that were copied are the characters that get pasted.
 */
export function groupCode(code: string): string {
  const value = code.trim()
  const target = decodeShortCode(value)
  return target?.host === 'share' ? normalizeShortCode(value) : value
}

export function summarizeInstanceCode(code: InstanceCode): InstanceCodeSummary {
  return {
    name: code.name,
    mcVersion: code.mcVersion,
    loader: code.loader,
    loaderVersion: code.loaderVersion,
    description: code.description,
    mods: code.mods.length,
    configs: code.files.length,
    builtAt: code.builtAt
  }
}

/* ------------------------------- short code ------------------------------- */

/** Crockford base32: no I, L, O or U, so a typed code has one reading. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** Legacy gist codes from 0.9.0–0.9.4. */
const LEGACY_CODE_LENGTH = 26
/**
 * Share codes: nine characters, letters and numbers.
 *
 * The first six are the id the host gives an uploaded document. The host makes
 * that id up, so it is never longer; the last three are ours and travel inside
 * the document. That way all nine characters mean something: a typo in the last
 * three is refused instead of loading whatever pack the mistyped id points at.
 * An id alone (0.9.5 and 0.9.6 codes) still reads, without that check.
 */
export const SHARE_ID_LENGTH = 6
export const SHARE_TOKEN_LENGTH = 3
export const SHARE_CODE_LENGTH = SHARE_ID_LENGTH + SHARE_TOKEN_LENGTH

/** The id is lower case on the host; the code is upper case so it reads well. */
const SHARE_ID = /^[a-z0-9]{6}$/
const SHARE_TOKEN = /^[0-9A-Z]{3}$/
const SHARE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export type ShortCodeTarget =
  | { host: 'share'; id: string; token?: string }
  | { host: 'github'; id: string }

/**
 * Three characters that go inside the document, so the code proves itself.
 * Rejection sampling keeps every character equally likely: 252 is the highest
 * multiple of 36 below 256, so bytes above it would bias the alphabet.
 */
export function newShareToken(): string {
  let out = ''
  while (out.length < SHARE_TOKEN_LENGTH) {
    const bytes = new Uint8Array(SHARE_TOKEN_LENGTH * 2)
    globalThis.crypto.getRandomValues(bytes)
    for (const byte of bytes) {
      if (byte >= 252) continue
      out += SHARE_ALPHABET[byte % SHARE_ALPHABET.length]
      if (out.length === SHARE_TOKEN_LENGTH) break
    }
  }
  return out
}

/** Builds the nine-character code for a host id such as `0lkk7q`. */
export function encodeShareCode(id: string, token: string): string {
  const cleanId = id.trim().toLowerCase()
  const cleanToken = token.trim().toUpperCase()
  if (!SHARE_ID.test(cleanId)) throw new Error('A share code needs a six-character host id.')
  if (!SHARE_TOKEN.test(cleanToken)) {
    throw new Error('A share code needs three more characters for its token.')
  }
  return cleanId.toUpperCase() + cleanToken
}

export function encodeShortCode(id: string): string {
  const hex = id.replace(/-/g, '').toLowerCase()
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error('A short code needs a 32-character hex id.')
  const bytes: number[] = []
  for (let index = 0; index < hex.length; index += 2) {
    bytes.push(Number.parseInt(hex.slice(index, index + 2), 16))
  }
  let value = 0
  let bits = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
    value &= (1 << bits) - 1
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31]
  if (out.length !== LEGACY_CODE_LENGTH) throw new Error('The short code could not be built.')
  return out
}

export function normalizeShortCode(input: string): string {
  return input
    .trim()
    .toUpperCase()
    // The dash is what makes this a prefix: a share code may start with the
    // letters UNK on its own, and eating them would shorten it by three.
    .replace(/^UNK-/, '')
    .replace(/[^0-9A-Z]/g, '')
}

/**
 * Reads every shape a code comes in. Nine characters are a share code, six are
 * the codes 0.9.5 and 0.9.6 printed, and the 26-character form is a legacy gist
 * that only works for a launcher that still has a GitHub token, so the caller
 * decides.
 */
export function decodeShortCode(input: string): ShortCodeTarget | null {
  const code = normalizeShortCode(input)
  if (code.length === SHARE_CODE_LENGTH) {
    const id = code.slice(0, SHARE_ID_LENGTH).toLowerCase()
    const token = code.slice(SHARE_ID_LENGTH)
    return SHARE_ID.test(id) && SHARE_TOKEN.test(token) ? { host: 'share', id, token } : null
  }
  if (code.length === SHARE_ID_LENGTH) {
    const lower = code.toLowerCase()
    return SHARE_ID.test(lower) ? { host: 'share', id: lower } : null
  }
  // Legacy codes were read out loud and typed by hand: accept the Crockford
  // look-alikes there only, since a share id may legitimately use i, l or o.
  const decoded = code.replace(/[IL]/g, '1').replace(/O/g, '0')
  if (decoded.length !== LEGACY_CODE_LENGTH) return null
  let value = 0
  let bits = 0
  const bytes: number[] = []
  for (const char of decoded) {
    const index = CROCKFORD.indexOf(char)
    if (index < 0) return null
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
      value &= (1 << bits) - 1
    }
  }
  // 128 bits are 16 bytes; the two spare bits of the last character must be 0.
  if (bytes.length !== 16 || value !== 0) return null
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return {
    host: 'github',
    id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
}

/** The code exactly as it was printed: nine characters, no dashes, no prefix. */
export function formatShortCode(input: string): string {
  return normalizeShortCode(input)
}

export function shortCodeLength(): number {
  return SHARE_CODE_LENGTH
}
