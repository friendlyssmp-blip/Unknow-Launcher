import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { instancesDir } from './paths'
import { mainLog } from './logger'

/**
 * Builds up to 0.9.14 shipped a capes mod next to the app and handed it to the
 * game with `-Dfabric.addMods`. Nothing loads it any more, but the jar, its
 * config and its cache outlive an in-place update, so they are removed here.
 *
 * Exactly these names are touched and nothing else inside a mods or config
 * folder: a jar can still be open when a game started by the old build is
 * running, so every call is safe to repeat and the caller retries once the
 * game exits.
 */
const RETIRED_JAR = 'unknow-capes.jar'
const RETIRED_CONFIG = 'unknow-capes.json'
const RETIRED_CACHE = 'unknow-capes-cache'

function appModsDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'mods')
    : path.join(app.getAppPath(), 'resources', 'mods')
}

/** Every folder under the instances directory, listed or not. */
function instanceFolders(): string[] {
  const root = instancesDir()
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(root, entry.name))
  } catch {
    return []
  }
}

/** Removes one file or folder; a locked jar is reported and left for the next try. */
function drop(target: string, dropEmptyParent = false): boolean {
  try {
    if (!fs.existsSync(target)) return true
    // A short retry covers the antivirus scan the installer leaves behind.
    fs.rmSync(target, { force: true, recursive: true, maxRetries: 5, retryDelay: 250 })
    mainLog.info(`Removed the retired capes mod: ${target}`)
    if (dropEmptyParent) {
      const parent = path.dirname(target)
      if (fs.existsSync(parent) && !fs.readdirSync(parent).length) fs.rmdirSync(parent)
    }
    return true
  } catch {
    // A game started by 0.9.14 keeps the jar open until it closes; the next
    // call (game exit or a retry) finds it free.
    mainLog.info(`The retired capes mod is still open, retrying later: ${target}`)
    return false
  }
}

/**
 * Deletes the retired mod everywhere it can live: next to the app, and inside
 * every instance folder, listed or left behind. Returns true when nothing is
 * left, so the caller knows whether a retry is worth scheduling.
 */
export function removeRetiredCapesMod(): boolean {
  let clean = drop(path.join(appModsDir(), RETIRED_JAR), true)

  for (const folder of instanceFolders()) {
    clean = drop(path.join(folder, 'mods', RETIRED_JAR)) && clean
    clean = drop(path.join(folder, 'config', RETIRED_CONFIG)) && clean
    clean = drop(path.join(folder, 'config', RETIRED_CACHE)) && clean
  }

  return clean
}
