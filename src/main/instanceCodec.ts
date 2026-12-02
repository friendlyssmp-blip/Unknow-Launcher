import zlib from 'node:zlib'
import {
  LONG_CODE_PREFIX,
  MAX_LONG_CODE_CHARS,
  validateInstanceCode,
  type InstanceCode
} from '../shared/instanceCode'

/**
 * Long instance codes: `UNK1-` + base64url(gzip(document)).
 *
 * The limits are enforced on both ends: a pasted code is refused before the
 * JSON is parsed, and gzip output is capped so a small code cannot expand into
 * an enormous string in memory.
 */

/** Decompressed documents are small: refuse anything that claims to be bigger. */
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024

export function encodeInstanceCode(code: InstanceCode): string {
  const json = Buffer.from(JSON.stringify(code), 'utf-8')
  const packed = zlib.gzipSync(json, { level: 9 })
  const text = LONG_CODE_PREFIX + packed.toString('base64url')
  if (text.length > MAX_LONG_CODE_CHARS) {
    throw new Error(
      `This instance is too large for a code (${text.length} characters). Export a file instead.`
    )
  }
  return text
}

export function decodeInstanceCode(input: string): InstanceCode {
  const text = input.replace(/\s+/g, '')
  if (!text) throw new Error('Paste an instance code first.')
  if (!text.startsWith(LONG_CODE_PREFIX)) {
    throw new Error(
      'This is not a long code. Long codes start with UNK1- and a share code is nine letters or numbers.'
    )
  }
  if (text.length > MAX_LONG_CODE_CHARS) {
    throw new Error(`This code has ${text.length} characters; the limit is ${MAX_LONG_CODE_CHARS}.`)
  }
  let raw: Buffer
  try {
    raw = zlib.gunzipSync(Buffer.from(text.slice(LONG_CODE_PREFIX.length), 'base64url'), {
      maxOutputLength: MAX_DOCUMENT_BYTES
    })
  } catch {
    throw new Error('This code is damaged: its compressed data could not be read.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.toString('utf-8'))
  } catch {
    throw new Error('This code is damaged: it does not contain valid JSON.')
  }
  const result = validateInstanceCode(parsed)
  if (!result.ok) throw new Error(result.errors.join(' '))
  return result.code
}
