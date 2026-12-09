import { useState } from 'react'
import { ClipboardCopy, FolderOpen, Loader2, RefreshCw, Waypoints } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Modal, Toggle } from '../../components/ui'
import { Panel, Row, SectionHeader, type SectionProps } from './parts'
import type { ConnectionCheck } from '@shared/types'

export function AdvancedSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [copied, setCopied] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checks, setChecks] = useState<ConnectionCheck[] | null>(null)

  const openLogs = async (): Promise<void> => {
    try {
      await window.api.app.openPath('logs')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The logs folder could not be opened.')
    }
  }

  const copyDiagnostics = async (): Promise<void> => {
    try {
      const report = await window.api.diagnostics.report()
      await navigator.clipboard.writeText(report.text)
      setCopied(true)
      toast('success', 'Diagnostics copied to the clipboard')
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The diagnostics could not be copied.')
    }
  }

  const testConnection = async (): Promise<void> => {
    setChecking(true)
    try {
      setChecks(await window.api.diagnostics.testConnection())
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The connection test failed.')
    } finally {
      setChecking(false)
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
          id="advanced-copy"
          title="Copy diagnostics"
          description="Launcher and Windows versions, RAM, disk, clock, proxy, Java, account and the last 200 log lines. No tokens or e-mails."
        >
          <Button variant="secondary" size="sm" onClick={() => void copyDiagnostics()}>
            <ClipboardCopy size={12} /> {copied ? 'Copied' : 'Copy'}
          </Button>
        </Row>
        <Row
          id="advanced-connection"
          title="Test connection"
          description="DNS, TCP, TLS and HTTP for every host Play needs, on IPv4 and IPv6."
        >
          <Button variant="secondary" size="sm" disabled={checking} onClick={() => void testConnection()}>
            {checking ? <Loader2 size={12} className="animate-spin" /> : <Waypoints size={12} />} Test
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

      <Modal
        open={Boolean(checks)}
        onClose={() => setChecks(null)}
        title="Connection test"
        subtitle="Each host is checked on its own; a timeout on one does not hide the others."
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={checking} onClick={() => void testConnection()}>
              {checking ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Run again
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setChecks(null)}>
              Close
            </Button>
          </div>
        }
      >
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="sticky top-0 bg-ink-850 text-[10px] uppercase tracking-wider text-neutral-600">
              <tr>
                <th className="py-1.5 pr-2 font-medium">Host</th>
                <th className="py-1.5 pr-2 font-medium">IPv4</th>
                <th className="py-1.5 pr-2 font-medium">IPv6</th>
                <th className="py-1.5 pr-2 font-medium">TCP</th>
                <th className="py-1.5 pr-2 font-medium">TLS</th>
                <th className="py-1.5 pr-2 font-medium">HTTP</th>
              </tr>
            </thead>
            <tbody>
              {(checks ?? []).map((check) => (
                <tr key={check.host} className="border-t border-white/[0.04]">
                  <td className="py-1.5 pr-2">
                    <span className="block text-neutral-200">{check.host}</span>
                    <span className="text-[9.5px] text-neutral-600">{check.stage}</span>
                  </td>
                  <td className={check.ipv4 ? 'text-emerald-400' : 'text-red-400'}>{check.ipv4 ? 'ok' : 'no'}</td>
                  <td className={check.ipv6 ? 'text-emerald-400' : 'text-neutral-600'}>
                    {check.ipv6 ? 'ok' : 'no'}
                  </td>
                  <td className="text-neutral-400">{check.connectMs !== undefined ? `${check.connectMs} ms` : '—'}</td>
                  <td className="text-neutral-400">{check.tlsMs !== undefined ? `${check.tlsMs} ms` : '—'}</td>
                  <td className={check.error ? 'text-amber-300' : 'text-neutral-300'}>
                    {check.status !== undefined ? `HTTP ${check.status}` : (check.error ?? '—')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>
    </>
  )
}
