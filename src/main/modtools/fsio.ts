import path from 'node:path'

/**
 * Resolves a path inside `root` and refuses anything that escapes it. It is
 * the only survivor of the old plan/apply journal: showing a file in Explorer
 * still has to be unable to open a path outside the instance.
 */
export function safeRel(root: string, relPath: string): string {
  const base = path.resolve(root)
  const resolved = path.resolve(base, relPath)
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('The path is outside the instance.')
  }
  return resolved
}
