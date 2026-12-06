import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { Instance } from '../shared/types'

/**
 * Launcher-owned client mod that renders the shared capes.
 *
 * It ships with the app (extraResources → mods/unknow-capes.jar) and is added to
 * the game with -Dfabric.addMods, the same way the agent uses -javaagent: the
 * instance's mods folder is never touched and removing the launcher removes the
 * mod with it.
 */

/** Versions with a verified mixin target. One jar per minecraft version. */
const SUPPORTED_MC_VERSIONS = new Set(['26.3'])

/** The mod jar ships with the app, never inside an instance's mods folder. */
export function capesJarPath(): string | null {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'mods', 'unknow-capes.jar')]
    : [path.join(app.getAppPath(), 'resources', 'mods', 'unknow-capes.jar')]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null
}

/** Only Fabric-family loaders that understand -Dfabric.addMods. */
export function capesLaunch(instance: Instance): { jar: string } | null {
  if (instance.loader !== 'fabric' && instance.loader !== 'quilt') return null
  if (!SUPPORTED_MC_VERSIONS.has(instance.mcVersion)) return null
  const jar = capesJarPath()
  if (!jar) return null
  return { jar }
}
