import type { ContentType } from './types'

/**
 * One table for how each content type behaves once installed.
 *
 * Only mods are read when the game starts, so only mods can be "pending
 * restart". Resource packs, shaders, data packs and worlds appear on disk
 * immediately and are picked up by the game itself (F3+T, the shader screen,
 * /reload or the world list). Every screen reads `requiresRestart` instead of
 * repeating a per-type condition.
 */
export interface ContentTypeBehavior {
  /** Lower-case name used in sentences ("this resource pack"). */
  label: string
  /** True only for mods: the game has to start again to load the file. */
  requiresRestart: boolean
  /** Optional one-line hint shown right after installing while the game runs. */
  reloadHint?: string
}

export const CONTENT_TYPE_BEHAVIOR: Record<ContentType, ContentTypeBehavior> = {
  mod: {
    label: 'mod',
    requiresRestart: true
  },
  resourcepack: {
    label: 'resource pack',
    requiresRestart: false,
    reloadHint: 'Press F3+T in game (or use Options → Resource Packs) to load the new pack.'
  },
  shader: {
    label: 'shader pack',
    requiresRestart: false,
    reloadHint: 'Open Video Settings → Shaders to load the new pack.'
  },
  datapack: {
    label: 'data pack',
    requiresRestart: false,
    reloadHint: 'Run /reload or re-enter the world to apply the new data pack.'
  },
  world: {
    label: 'world',
    requiresRestart: false
  },
  // A modpack becomes a new instance; it never marks existing content pending.
  modpack: {
    label: 'modpack',
    requiresRestart: false
  }
}

/** Safe default: an unknown type never shows "Pending restart". */
export function requiresRestart(type: ContentType | string | undefined): boolean {
  if (!type) return false
  return CONTENT_TYPE_BEHAVIOR[type as ContentType]?.requiresRestart ?? false
}

export function reloadHint(type: ContentType | string | undefined): string | undefined {
  if (!type) return undefined
  return CONTENT_TYPE_BEHAVIOR[type as ContentType]?.reloadHint
}

export function contentLabel(type: ContentType | string | undefined): string {
  if (!type) return 'content'
  return CONTENT_TYPE_BEHAVIOR[type as ContentType]?.label ?? 'content'
}

/**
 * Keeps only the keys whose content type really needs a restart (mods).
 * Unknown keys are dropped so a stale resource pack can never inherit the
 * label from an earlier mod install.
 */
export function restartSensitiveKeys(
  items: { key: string; type: ContentType }[],
  keys: string[]
): string[] {
  const typeByKey = new Map(items.map((item) => [item.key, item.type]))
  return keys.filter((key) => requiresRestart(typeByKey.get(key)))
}
