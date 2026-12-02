import { useState } from 'react'
import { Download, Upload } from 'lucide-react'
import type { RpcStatus } from '@shared/types'
import { useApp } from '../../store'
import { Button, Select, Toggle } from '../../components/ui'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'

export function GeneralSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const { toast, setSettings } = useApp()
  const [rpc, setRpc] = useState<RpcStatus | null>(null)
  const [testing, setTesting] = useState(false)

  const testPresence = async (): Promise<void> => {
    setTesting(true)
    try {
      setRpc(await window.api.rpc.test())
    } catch (error) {
      setRpc(null)
      toast('error', error instanceof Error ? error.message : 'Discord did not answer.')
    } finally {
      setTesting(false)
    }
  }

  const rpcHint = !rpc
    ? 'Publishes what Discord would show right now, and whether it answered.'
    : !rpc.enabled
      ? 'Discord Rich Presence is off; nothing is sent.'
      : rpc.connected
        ? `Connected as ${rpc.account ?? 'your Discord account'} · ${rpc.activity ?? 'nothing shown right now'}`
        : 'Discord isn’t running. The launcher will connect on its own once it opens.'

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
      <SectionHeader title="General" subtitle="How the launcher starts, behaves and stays out of the way." />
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
          description="What should the launcher do once Minecraft starts?"
          onReset={() => reset('afterLaunch')}
        >
          <Select
            value={settings.afterLaunch}
            onChange={(event) => patch({ afterLaunch: event.target.value as typeof settings.afterLaunch })}
            className="h-8 w-[160px] text-[11px]"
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
          description="Stay in the background to finish downloads, or exit completely."
          onReset={() => reset('closeToTray')}
        >
          <Select
            value={settings.closeToTray ? 'background' : 'close'}
            onChange={(event) => patch({ closeToTray: event.target.value === 'background' })}
            className="h-8 w-[180px] text-[11px]"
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
        title="Discord Rich Presence"
        description="Your Discord profile shows the section you are on, the game you are playing and the loader. Nothing else is shared."
        onReset={() => {
          reset('discordRpc')
          reset('discordShowInstance')
          reset('discordShowTime')
          reset('discordShowActivity')
        }}
      >
        <Row
          id="general-discord-rpc"
          title="Enable Discord Rich Presence"
          description="Turning it off removes the presence immediately, even while playing."
          onReset={() => reset('discordRpc')}
        >
          <Toggle checked={settings.discordRpc} onChange={(value) => patch({ discordRpc: value })} />
        </Row>
        <Row
          id="general-discord-instance"
          title="Show instance name"
          description="Off reads “Playing Minecraft” instead of the pack name."
          onReset={() => reset('discordShowInstance')}
        >
          <Toggle
            checked={settings.discordShowInstance}
            disabled={!settings.discordRpc}
            onChange={(value) => patch({ discordShowInstance: value })}
          />
        </Row>
        <Row
          id="general-discord-time"
          title="Show time played"
          description="A timer that starts when Minecraft opens."
          onReset={() => reset('discordShowTime')}
        >
          <Toggle
            checked={settings.discordShowTime}
            disabled={!settings.discordRpc}
            onChange={(value) => patch({ discordShowTime: value })}
          />
        </Row>
        <Row
          id="general-discord-activity"
          title="Show launcher activity"
          description="Sections, installs and launches. Off keeps the presence only while a game runs."
          onReset={() => reset('discordShowActivity')}
        >
          <Toggle
            checked={settings.discordShowActivity}
            disabled={!settings.discordRpc}
            onChange={(value) => patch({ discordShowActivity: value })}
          />
        </Row>
        <Row id="general-discord-test" title="Test presence" description={rpcHint}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void testPresence()}
            disabled={testing}
          >
            {testing ? 'Checking…' : 'Test presence'}
          </Button>
        </Row>
        <p className="px-4 pb-3 text-[10.5px] leading-relaxed text-neutral-600">
          Only the section, the instance name, the Minecraft version and the loader are sent. Never
          paths, accounts, Microsoft usernames, server addresses or the mods you have installed.
        </p>
      </Panel>

      <Panel title="Backup" description="A JSON file with every option on these pages.">
        <Row id="general-export" title="Export settings" description="Save a copy you can restore later.">
          <Button variant="secondary" size="sm" onClick={() => void exportSettings()}>
            <Download size={12} /> Export
          </Button>
        </Row>
        <Row
          id="general-import"
          title="Import settings"
          description="Old backups are migrated: retired keys are dropped and colours moved to the current palette."
        >
          <Button variant="secondary" size="sm" onClick={() => void importSettings()}>
            <Upload size={12} /> Import
          </Button>
        </Row>
      </Panel>
    </>
  )
}
