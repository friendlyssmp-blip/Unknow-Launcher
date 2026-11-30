import { Lock, Server } from 'lucide-react'
import { Badge, Button, Field, TextInput } from '../../components/ui'
import { Note, Panel, Row, SectionHeader, type SectionProps } from './parts'

export function NetworkSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  return (
    <>
      <SectionHeader
        title="Network"
        subtitle="Proxy settings and what stays on this PC. No ads, analytics or crash uploads."
      />
      <Panel id="network-proxy" title="Proxy" onReset={() => reset('proxy')}>
        <Field
          label="HTTP proxy"
          hint="Format: http://host:port. Leave empty for a direct connection. Applied as soon as you finish typing."
        >
          <TextInput
            value={settings.proxy}
            onChange={(event) => patch({ proxy: event.target.value })}
            placeholder="Direct connection"
            aria-label="HTTP proxy"
          />
        </Field>
        <Note>
          <Server size={11} className="mr-1 inline" /> CurseForge runs through a community proxy only. No API key is
          stored or sent by the launcher.
        </Note>
      </Panel>

      <Panel title="Your data">
        <Row
          id="privacy-data"
          title="Everything stays on this PC"
          description="Accounts, instance metadata, logs and caches are written to the data folder and never uploaded."
        >
          <div className="flex items-center gap-2">
            <Badge color="green">No telemetry</Badge>
            <Button variant="secondary" size="sm" onClick={() => void window.api.app.openPath('data')}>
              <Lock size={12} /> Open data folder
            </Button>
          </div>
        </Row>
      </Panel>
    </>
  )
}
