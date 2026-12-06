import type { AppSettings, ModScanResult } from '../../shared/types'
import { DEFAULT_SETTINGS } from '../../shared/defaults'
import { settingsStore } from '../store'
import { getInstance, instanceRoot } from '../instances'
import { clearModToolCaches } from './cache'
import { scanInstanceMods } from './scan'

/**
 * One read of the mods folder, shared by every caller that still needs it (the
 * reverse dependency lookup shown before a delete). Two callers asking at the
 * same time join the same scan instead of parsing the jars twice.
 */

const scans = new Map<string, Promise<ModScanResult>>()

function currentSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS, ...settingsStore.get() }
}

export function modToolScan(instanceId: string): Promise<ModScanResult> {
  const running = scans.get(instanceId)
  if (running) return running
  const instance = getInstance(instanceId)
  if (!instance) return Promise.reject(new Error('Instance not found'))
  const work = scanInstanceMods(instance, instanceRoot(instanceId), currentSettings()).finally(() => {
    if (scans.get(instanceId) === work) scans.delete(instanceId)
  })
  scans.set(instanceId, work)
  return work
}

export function clearModToolsCache(): void {
  clearModToolCaches()
}
