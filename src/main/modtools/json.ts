/**
 * Reads the JSON that mod jars ship in the wild.
 *
 * Fabric, Quilt, Forge and old Forge manifests are written by hand often
 * enough to carry what `JSON.parse` refuses: a BOM from a Windows editor, a
 * raw tab or line break inside a description, a trailing comma, or a Windows
 * path whose backslashes were never doubled. Refusing those manifests lost
 * the mod id, and the launcher then invented one from the file name: three
 * different `entity_*` mods were all read as `entity`, which made them look
 * like copies of each other.
 *
 * Only that damage is repaired; anything else still returns null, so a
 * genuinely broken file is reported as broken instead of guessed.
 */

/** Escapes JSON accepts after a backslash. */
const VALID_ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u'])

export function parseTolerantJson(text: string): unknown | null {
  const clean = text.replace(/^\uFEFF/, '')
  try {
    return JSON.parse(clean) as unknown
  } catch {
    // Repaired below; a clean document never reaches the second parse.
  }
  const repaired = repairJson(clean)
  if (repaired === clean) return null
  try {
    return JSON.parse(repaired) as unknown
  } catch {
    return null
  }
}

/**
 * Rewrites the damage without changing anything else: control characters
 * inside strings are escaped, an invalid backslash becomes a literal one and
 * a comma right before `}` or `]` is dropped. Strings and brackets are
 * tracked, so nothing outside a string is ever touched as text.
 */
export function repairJson(text: string): string {
  const out: string[] = []
  let inString = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (char === '\\') {
        const next = text[index + 1]
        if (next && VALID_ESCAPES.has(next)) {
          out.push(char, next)
          index += 1
        } else {
          // A lone backslash (a Windows path) means the literal character.
          out.push('\\\\')
        }
        continue
      }
      if (char === '"') {
        inString = false
        out.push(char)
        continue
      }
      out.push(char.charCodeAt(0) < 0x20 ? escapeControl(char) : char)
      continue
    }
    if (char === '"') {
      inString = true
      out.push(char)
      continue
    }
    if (char === '}' || char === ']') {
      let end = out.length
      while (end > 0 && /\s/.test(out[end - 1])) end -= 1
      if (end > 0 && out[end - 1] === ',') out.splice(end - 1, 1)
    }
    out.push(char)
  }
  return out.join('')
}

function escapeControl(char: string): string {
  switch (char) {
    case '\n':
      return '\\n'
    case '\r':
      return '\\r'
    case '\t':
      return '\\t'
    case '\b':
      return '\\b'
    case '\f':
      return '\\f'
    default:
      return `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
  }
}
