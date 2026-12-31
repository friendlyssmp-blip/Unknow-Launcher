import { Download, Upload } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Select, Toggle } from '../../components/ui'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'

export function GeneralSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const toast = useApp((state) => state.toast)

  const setSettings = useApp((state) => state.setSettings)

  const exportSettings = async (): Promise<void> => {
    try {
      const file = await window.api.settings.export()
      if (file) toast('success', 'Settings exported', undefined, 'Backup')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The settings could not be exported.')
    }
  }

  const importSettings = async (): Promise<void> => {
    try {
      const result = await window.api.settings.import()
      if (!result) return
      await setSettings(result.settings)
      const note = result.notes[0]
      toast('success', note ? `Settings imported. ${note}.` : 'Settings imported.', undefined, 'Backup')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That settings backup could not be read.')
    }
  }

  return (
    <>
      <Panel
        title="Launcher behavior"
        onReset={() => {
          reset('afterLaunch')
          reset('closeToTray')
          reset('startWithWindows')
        }}
      >
        <Row
          id="general-after-launch"
          title="After launching the game"
          description="When Minecraft starts"
          onReset={() => reset('afterLaunch')}
        >
          <Select
            value={settings.afterLaunch}
            onChange={(event) => patch({ afterLaunch: event.target.value as typeof settings.afterLaunch })}
            className="h-11 w-[190px] rounded-[12px] bg-transparent text-[14px]"
            aria-label="After launching the game"
          >
            <option value="keep">Keep open</option>
            <option value="minimize">Minimize</option>
            <option value="close">Close to tray</option>
          </Select>
        </Row>
        <Row
          id="general-close-to-tray"
          title="When the launcher closes"
          description="Finish downloads or exit"
          onReset={() => reset('closeToTray')}
        >
          <Select
            value={settings.closeToTray ? 'background' : 'close'}
            onChange={(event) => patch({ closeToTray: event.target.value === 'background' })}
            className="h-11 w-[200px] rounded-[12px] bg-transparent text-[14px]"
            aria-label="When the launcher closes"
          >
            <option value="background">Stay in background</option>
            <option value="close">Close completely</option>
          </Select>
        </Row>
        <Row
          id="general-start-with-windows"
          title="Start with Windows"
          description="Open the launcher when you sign in."
          onReset={() => reset('startWithWindows')}
        >
          <Toggle checked={settings.startWithWindows} onChange={(value) => patch({ startWithWindows: value })} />
        </Row>
      </Panel>

      <Panel
        title="Discord"
        description="Show the launcher and the running game in your Discord status."
        onReset={() => reset('discordRpc')}
      >
        <Row
          id="general-discord-rpc"
          title="Rich Presence"
          description="Show what you're playing in your status"
          onReset={() => reset('discordRpc')}
        >
          <Toggle checked={settings.discordRpc} onChange={(value) => patch({ discordRpc: value })} />
        </Row>
        <details className="group px-4 pb-3 text-[10.5px] leading-relaxed text-[#6B707C]">
          <summary className="cursor-pointer list-none text-[11px] font-medium text-[#8B909C] transition-colors hover:text-accent">
            What is shared?
          </summary>
          <p className="mt-1.5">
            The section you are on, the game you are playing with its loader, and installs in progress. Turning it off removes the presence immediately, even while playing. Only the section, the instance name, the Minecraft version and the loader are sent. Never paths, accounts, Microsoft usernames, server addresses or the mods you have installed.
          </p>
        </details>
      </Panel>

      <Panel title="Backup" description="A JSON file with every option on these pages.">
        <Row id="general-export" title="Export settings" description="Save a copy">
          <Button variant="secondary" onClick={() => void exportSettings()}>
            Export
          </Button>
        </Row>
        <Row id="general-import" title="Import settings" description="Restore a copy">
          <Button variant="secondary" onClick={() => void importSettings()}>
            Import
          </Button>
        </Row>
      </Panel>
    </>
  )
}
