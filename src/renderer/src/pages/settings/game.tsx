import { Field, TextInput, Toggle } from '../../components/ui'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'

export function GameSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  return (
    <>
      <SectionHeader
        title="Game defaults"
        subtitle="Applied to new instances. Existing instances keep their own window settings."
      />
      <Panel
        id="game-resolution"
        title="Window"
        onReset={() => {
          reset('resolutionWidth')
          reset('resolutionHeight')
          reset('fullscreen')
        }}
      >
        <div className="grid gap-3 py-3 sm:grid-cols-2">
          <Field label="Width">
            <TextInput
              type="number"
              min={320}
              max={7680}
              value={settings.resolutionWidth}
              onChange={(event) => patch({ resolutionWidth: Math.max(320, Number(event.target.value) || 1280) })}
            />
          </Field>
          <Field label="Height">
            <TextInput
              type="number"
              min={240}
              max={4320}
              value={settings.resolutionHeight}
              onChange={(event) => patch({ resolutionHeight: Math.max(240, Number(event.target.value) || 720) })}
            />
          </Field>
        </div>
        <Row
          id="game-fullscreen"
          title="Fullscreen by default"
          description="Launch new instances in fullscreen."
          onReset={() => reset('fullscreen')}
        >
          <Toggle checked={settings.fullscreen} onChange={(value) => patch({ fullscreen: value })} />
        </Row>
      </Panel>
    </>
  )
}
