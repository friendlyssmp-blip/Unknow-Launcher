import { FolderOpen } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Toggle } from '../../components/ui'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'

export function AdvancedSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const { toast } = useApp()

  const openLogs = async (): Promise<void> => {
    try {
      await window.api.app.openPath('logs')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The logs folder could not be opened.')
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
          <Button variant="secondary" size="sm" onClick={() => void openLogs()}>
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
    </>
  )
}
