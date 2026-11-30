import { useState } from 'react'
import { FolderOpen, Trash2 } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Modal, Toggle } from '../../components/ui'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'

export function AdvancedSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const { toast } = useApp()
  const [resetOpen, setResetOpen] = useState(false)

  const resetLauncher = async (): Promise<void> => {
    try {
      await window.api.app.resetLauncher()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The launcher could not be reset.')
    }
  }

  return (
    <>
      <SectionHeader title="Advanced" subtitle="Diagnostics and maintenance. Everything here is local." />
      <Panel
        title="Diagnostics"
        onReset={() => {
          reset('debugLogging')
          reset('showPerfOverlay')
        }}
      >
        <Row
          id="advanced-debug"
          title="Debug logging"
          description="Writes verbose lines to launcher.log. Useful when something fails; noisy otherwise."
          onReset={() => reset('debugLogging')}
        >
          <Toggle checked={settings.debugLogging} onChange={(value) => patch({ debugLogging: value })} />
        </Row>
        <Row id="advanced-logs" title="Open logs" description="Main process log file.">
          <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('logs')}>
            <FolderOpen size={12} /> Open logs
          </Button>
        </Row>
        <Row
          id="advanced-perf"
          title="Performance overlay"
          description="FPS, CPU, memory and event-loop lag in the corner. Nothing is uploaded."
          onReset={() => reset('showPerfOverlay')}
        >
          <Toggle checked={settings.showPerfOverlay} onChange={(value) => patch({ showPerfOverlay: value })} />
        </Row>
      </Panel>

      <Panel title="Reset">
        <Row
          id="advanced-reset"
          title="Reset launcher"
          description="Restores default settings and clears caches. Instances, worlds and accounts are kept."
        >
          <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}>
            <Trash2 size={12} /> Reset and restart
          </Button>
        </Row>
      </Panel>

      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title="Reset launcher" size="sm">
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-neutral-400">
            This resets settings and clears caches, then restarts. Instances, worlds and accounts are kept.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void resetLauncher()}>
              Reset and restart
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
