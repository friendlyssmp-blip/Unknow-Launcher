import { FolderOpen, Trash2 } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Select, Toggle } from '../../components/ui'
import { Note, Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { AppSettings } from '@shared/types'

export function ContentSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const { toast } = useApp()

  const pickFolder = async (key: 'instancesDir' | 'cacheDir'): Promise<void> => {
    try {
      const dir = await window.api.app.pickDirectory()
      if (!dir) return
      patch({ [key]: dir } as Partial<AppSettings>)
      toast('info', 'Restart the launcher to apply the new location.')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That folder could not be opened.')
    }
  }

  const clearCache = async (): Promise<void> => {
    try {
      await window.api.app.clearCache()
      toast('success', 'Cache cleared')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The cache could not be cleared.')
    }
  }

  const clearModCaches = async (): Promise<void> => {
    try {
      await window.api.content.clearCaches()
      toast('success', 'Mod caches cleared')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The mod caches could not be cleared.')
    }
  }

  return (
    <>
      <SectionHeader
        title="Content & downloads"
        subtitle="Transfers, folders and the defaults for the Mod Manager."
      />

      <Panel title="Transfers" onReset={() => reset('parallelDownloads')}>
        <Row
          id="downloads-parallel"
          title="Parallel downloads"
          description="How many files download at once. Higher values use more bandwidth."
          onReset={() => reset('parallelDownloads')}
        >
          <input
            type="range"
            min={1}
            max={8}
            step={1}
            value={settings.parallelDownloads}
            onChange={(event) => patch({ parallelDownloads: Number(event.target.value) })}
            className="w-44 accent-[rgb(var(--accent))]"
            aria-label="Parallel downloads"
          />
          <input
            type="number"
            min={1}
            max={8}
            value={settings.parallelDownloads}
            onChange={(event) =>
              patch({ parallelDownloads: Math.min(8, Math.max(1, Math.round(Number(event.target.value) || 1))) })
            }
            className="h-8 w-14 rounded-lg border border-ink-600 bg-ink-800 px-2 text-center text-[11.5px] text-neutral-200 focus:border-accent/60"
            aria-label="Parallel downloads value"
          />
        </Row>
        <Note>
          Mods, resource packs and modpack files share this queue. Game files, libraries and Java runtimes keep their
          own higher limit so first launches stay fast.
        </Note>
        <Row
          id="downloads-cache"
          title="Cache location"
          description="API responses, version manifests and temporary files."
          onReset={() => reset('cacheDir')}
        >
          <button
            onClick={() => void pickFolder('cacheDir')}
            className="max-w-[280px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white"
          >
            {settings.cacheDir ?? 'Default (AppData)'}
          </button>
        </Row>
        <Row
          id="downloads-clear"
          title="Clear cache"
          description="Remove cached manifests, news and temporary downloads."
        >
          <Button variant="secondary" size="sm" onClick={() => void clearCache()}>
            <Trash2 size={12} /> Clear cache
          </Button>
        </Row>
      </Panel>

      <Panel title="Instances on disk" onReset={() => reset('instancesDir')}>
        <Row
          id="instances-folder"
          title="Instances folder"
          description="New instances are created here. Existing folders are not moved."
          onReset={() => reset('instancesDir')}
        >
          <div className="flex items-center gap-2">
            <button
              onClick={() => void pickFolder('instancesDir')}
              className="max-w-[280px] truncate rounded-lg border border-white/10 bg-ink-800 px-2.5 py-1.5 text-[10.5px] text-neutral-400 hover:text-white"
            >
              {settings.instancesDir ?? 'Default (AppData)'}
            </button>
            <Button variant="ghost" size="sm" onClick={() => void window.api.app.openPath('instances')}>
              <FolderOpen size={12} /> Open
            </Button>
          </div>
        </Row>
        <Row
          id="instances-watch-content"
          title="Detect file changes automatically"
          description="The content list follows the folder when files are added, removed or renamed on disk. Refresh still forces a full rescan."
          onReset={() => reset('watchContentChanges')}
        >
          <Toggle checked={settings.watchContentChanges} onChange={(value) => patch({ watchContentChanges: value })} />
        </Row>
        <Row
          id="instances-watch-backup"
          title="Backup scan every"
          description="Extra folder scan while an instance is open. Helps on OneDrive or network folders, where the watcher can miss events."
          onReset={() => reset('watchBackupSeconds')}
        >
          <Select
            className="h-8 w-[130px] text-[11px]"
            value={String(settings.watchBackupSeconds)}
            onChange={(event) => patch({ watchBackupSeconds: Number(event.target.value) })}
            aria-label="Backup scan interval"
          >
            <option value="5">5 seconds</option>
            <option value="10">10 seconds</option>
            <option value="15">15 seconds</option>
            <option value="30">30 seconds</option>
            <option value="60">1 minute</option>
            <option value="0">Off</option>
          </Select>
        </Row>
      </Panel>

      <Panel
        title="Installed content"
        description="The channel and the caches used by the checks in the Mods, Resource Packs, Shaders and Data Packs tabs."
        onReset={() => {
          reset('modtoolsChannel')
          reset('modtoolsCheckUpdates')
          reset('modtoolsSnapshots')
          reset('modtoolsSnapshotCount')
          reset('modtoolsAutoResolve')
          reset('modtoolsPreview')
        }}
      >
        <Row
          id="modtools-channel"
          title="Preferred release channel"
          description="Which builds count as an update when checking mods."
          onReset={() => reset('modtoolsChannel')}
        >
          <Select
            className="h-8 w-[120px] text-[11px]"
            value={settings.modtoolsChannel}
            onChange={(event) => patch({ modtoolsChannel: event.target.value as AppSettings['modtoolsChannel'] })}
            aria-label="Preferred release channel"
          >
            <option value="release">Release</option>
            <option value="beta">Beta</option>
            <option value="alpha">Alpha</option>
          </Select>
        </Row>
        <Row
          id="modtools-check-updates"
          title="Check for updates while cleaning"
          description="Marks mods that have a newer build for this Minecraft version."
          onReset={() => reset('modtoolsCheckUpdates')}
        >
          <Toggle checked={settings.modtoolsCheckUpdates} onChange={(value) => patch({ modtoolsCheckUpdates: value })} />
        </Row>
        <Row
          id="modtools-snapshots"
          title="Snapshot the mods folder before changes"
          description="Keeps a zip of the mod set so a cleaning can always be undone."
          onReset={() => reset('modtoolsSnapshots')}
        >
          <Toggle checked={settings.modtoolsSnapshots} onChange={(value) => patch({ modtoolsSnapshots: value })} />
        </Row>
        <Row
          id="modtools-snapshot-count"
          title="Snapshots to keep"
          description="Older mod snapshots are removed."
          onReset={() => reset('modtoolsSnapshotCount')}
        >
          <Select
            className="h-8 w-[84px] text-[11px]"
            value={String(settings.modtoolsSnapshotCount)}
            onChange={(event) => patch({ modtoolsSnapshotCount: Number(event.target.value) })}
            aria-label="Snapshots to keep"
          >
            {[3, 5, 10, 15].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </Select>
        </Row>
        <Row
          id="modtools-auto-resolve"
          title="Resolve dependencies and conflicts"
          description="Installs missing required mods and swaps conflicting builds."
          onReset={() => reset('modtoolsAutoResolve')}
        >
          <Toggle checked={settings.modtoolsAutoResolve} onChange={(value) => patch({ modtoolsAutoResolve: value })} />
        </Row>
        <Row
          id="modtools-preview"
          title="Show the review before applying"
          description="Every change is listed with checkboxes before anything moves."
          onReset={() => reset('modtoolsPreview')}
        >
          <Toggle checked={settings.modtoolsPreview} onChange={(value) => patch({ modtoolsPreview: value })} />
        </Row>
        <Row id="modtools-clear-cache" title="Clear mod caches" description="Forgets hashes and provider answers so the next scan is fresh.">
          <Button variant="secondary" size="sm" onClick={() => void clearModCaches()}>
            <Trash2 size={12} /> Clear
          </Button>
        </Row>
      </Panel>
    </>
  )
}
