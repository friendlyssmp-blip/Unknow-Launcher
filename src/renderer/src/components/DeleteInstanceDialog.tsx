import { useEffect, useState } from 'react'
import { AlertTriangle, ArchiveRestore, FolderOpen, RefreshCw, Trash2 } from 'lucide-react'
import { useApp } from '../store'
import { Button, Modal, Spinner } from './ui'
import { formatBytes } from '../lib/utils'
import type { Instance, InstanceDeleteInfo } from '@shared/types'

/**
 * Confirmation used by every delete entry point. It measures the instance first,
 * lets the user keep its backups, and reports the files that stayed locked so
 * they can be retried without losing the instance entry.
 */
export function DeleteInstanceDialog({
  instance,
  open,
  onClose,
  onDeleted
}: {
  instance: Instance
  open: boolean
  onClose: () => void
  onDeleted?: () => void | Promise<void>
}): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [info, setInfo] = useState<InstanceDeleteInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [keepBackups, setKeepBackups] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])
  const [leftoverPath, setLeftoverPath] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setInfo(null)
    setLoadError(null)
    setWarnings([])
    setLeftoverPath(null)
    // Backups go with the instance unless the user opts to keep them.
    setKeepBackups(false)
    window.api.instances
      .deleteInfo(instance.id)
      .then((result) => active && setInfo(result))
      .catch((error) => active && setLoadError(error instanceof Error ? error.message : 'Could not read the instance'))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [open, instance.id])

  const removeInstance = async (): Promise<void> => {
    setDeleting(true)
    try {
      const result = await window.api.instances.remove(instance.id, { deleteBackups: !keepBackups })
      await useApp.getState().refreshInstances()
      if (result.warnings.length > 0 || result.leftoverPath) {
        setWarnings(result.warnings)
        setLeftoverPath(result.leftoverPath ?? null)
        toast('error', `${instance.name} was removed, but some files are still locked`)
        return
      }
      toast(
        'success',
        `${instance.name} deleted${result.backupsDeleted > 0 ? ` with ${result.backupsDeleted} backup${result.backupsDeleted === 1 ? '' : 's'}` : ''}${
          keepBackups && info && info.backups.count > 0 ? ', backups kept' : ''
        }`
      )
      onClose()
      await onDeleted?.()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the instance')
    } finally {
      setDeleting(false)
    }
  }

  const retryLeftovers = async (): Promise<void> => {
    if (!leftoverPath) return
    setDeleting(true)
    try {
      const result = await window.api.instances.purge(leftoverPath)
      if (result.leftoverPath) {
        setWarnings(result.warnings)
        toast('error', 'Some files are still locked by another program')
        return
      }
      toast('success', 'Remaining files deleted')
      onClose()
      await onDeleted?.()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the remaining files')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!deleting) onClose()
      }}
      title="Delete instance"
      subtitle={instance.name}
      size="sm"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] text-red-400/80">This action cannot be undone.</p>
          <div className="flex flex-wrap justify-end gap-2">
            {leftoverPath && (
              <Button
                variant="secondary"
                size="sm"
                disabled={deleting}
                onClick={() => void window.api.app.showItemInFolder(leftoverPath)}
              >
                <FolderOpen size={12} /> Open folder
              </Button>
            )}
            {leftoverPath && (
              <Button variant="secondary" size="sm" disabled={deleting} onClick={() => void retryLeftovers()}>
                {deleting ? <Spinner size={12} /> : <RefreshCw size={12} />} Retry
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={deleting}
              onClick={() => {
                onClose()
                if (leftoverPath) void onDeleted?.()
              }}
            >
              Cancel
            </Button>
            {!leftoverPath && (
              <Button
                variant="danger"
                size="sm"
                disabled={deleting || loading || !info || info.running}
                onClick={() => void removeInstance()}
              >
                {deleting ? <Spinner size={12} /> : <Trash2 size={12} />} {deleting ? 'Deleting…' : 'Delete'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border border-white/5 bg-ink-800/60 px-3 py-4 text-[11px] text-neutral-400">
            <Spinner size={14} /> Measuring the instance folder…
          </div>
        ) : loadError ? (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/[0.04] px-3 py-3 text-[11px] text-red-300">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            {loadError}
          </div>
        ) : info ? (
          <>
            <div className="rounded-lg border border-white/5 bg-ink-800/60 p-3">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-neutral-500">Size on disk</dt>
                  <dd className="font-medium text-neutral-200">{formatBytes(info.sizeBytes)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-neutral-500">Mods</dt>
                  <dd className="font-medium text-neutral-200">{info.mods}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-neutral-500">Worlds</dt>
                  <dd className="font-medium text-neutral-200">{info.worlds}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-neutral-500">Backups</dt>
                  <dd className="font-medium text-neutral-200">
                    {info.backups.count} · {formatBytes(info.backups.sizeBytes)}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 break-all border-t border-white/5 pt-2 text-[10px] text-neutral-600">{info.path}</p>
            </div>

            {info.running && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.04] px-3 py-2.5 text-[11px] text-amber-300">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                Stop the game before deleting this instance.
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-white/5 bg-ink-800/60 p-3">
              <input
                type="checkbox"
                checked={!keepBackups}
                disabled={deleting}
                onChange={(event) => setKeepBackups(!event.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-red-500"
              />
              <span>
                <span className="block text-[11px] font-medium text-neutral-200">Delete instance backups</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-neutral-500">
                  {info.backups.count > 0
                    ? `${info.backups.count} backup${info.backups.count === 1 ? '' : 's'} (${formatBytes(info.backups.sizeBytes)}) will also be removed.`
                    : 'This instance has no backups.'}{' '}
                  Uncheck to keep them in the backups folder.
                </span>
              </span>
            </label>

            {warnings.length > 0 && (
              <div className="space-y-1 rounded-lg border border-red-500/20 bg-red-500/[0.04] p-3 text-[10.5px] text-red-300">
                <p className="flex items-center gap-1.5 font-medium">
                  <ArchiveRestore size={11} /> The instance was removed, but these files are still locked:
                </p>
                {warnings.map((warning) => (
                  <p key={warning} className="break-all text-red-300/80">
                    {warning}
                  </p>
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  )
}
