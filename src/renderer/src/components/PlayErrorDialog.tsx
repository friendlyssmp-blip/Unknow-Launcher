import { useState } from 'react'
import { AlertTriangle, ClipboardCopy, RefreshCw } from 'lucide-react'
import { Button, Modal } from './ui'
import { useApp } from '../store'
import type { PlayFailure } from '@shared/playFailure'

/**
 * Shown wherever Play was started from. The message already names the step
 * and the host; Retry repeats the launch and Copy diagnostics puts the whole
 * report on the clipboard.
 */
export function PlayErrorDialog({
  failure,
  instanceId,
  onClose
}: {
  failure: PlayFailure | null
  instanceId: string | null
  onClose: () => void
}): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [copied, setCopied] = useState(false)

  const copy = async (): Promise<void> => {
    try {
      const report = await window.api.diagnostics.report()
      await navigator.clipboard.writeText(report.text)
      setCopied(true)
      toast('success', 'Diagnostics copied to the clipboard')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not copy the diagnostics')
    }
  }

  const retry = (): void => {
    if (!instanceId) return
    onClose()
    void window.api.instances.play(instanceId).catch(() => undefined)
  }

  return (
    <Modal
      open={Boolean(failure)}
      onClose={onClose}
      title="Minecraft couldn't start"
      size="sm"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => void copy()}>
            <ClipboardCopy size={12} /> {copied ? 'Copied' : 'Copy diagnostics'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          {failure?.retryable && (
            <Button variant="primary" size="sm" onClick={retry}>
              <RefreshCw size={12} /> Retry
            </Button>
          )}
        </div>
      }
    >
      {failure && (
        <div className="space-y-3 text-[11.5px] leading-relaxed text-neutral-300">
          <p className="flex items-start gap-2 text-neutral-100">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-400" />
            <span>{failure.message}</span>
          </p>
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            <span className="rounded bg-ink-800 px-2 py-0.5 text-neutral-400">step: {failure.stage}</span>
            {failure.host && (
              <span className="rounded bg-ink-800 px-2 py-0.5 text-neutral-400">host: {failure.host}</span>
            )}
            {failure.httpStatus && (
              <span className="rounded bg-ink-800 px-2 py-0.5 text-neutral-400">HTTP {failure.httpStatus}</span>
            )}
            <span className="rounded bg-ink-800 px-2 py-0.5 text-neutral-400">code: {failure.code}</span>
          </div>
          <p className="text-neutral-500">{failure.hint}</p>
        </div>
      )}
    </Modal>
  )
}
