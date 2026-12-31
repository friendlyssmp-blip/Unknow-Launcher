import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { useApp } from '../store'
import { Button, Modal } from './ui'
import { simpleMarkdown } from '../lib/utils'

function ReleaseNotes({ notes }: { notes?: string }): React.JSX.Element {
  if (!notes?.trim()) {
    return <p className="text-[11px] text-[#8B909C]">No release notes for this version.</p>
  }
  return (
    <div
      className="markdown-body max-h-[45vh] overflow-y-auto rounded-lg border border-[#242832] bg-[#0D0F13]/70 p-4 text-[11.5px]"
      dangerouslySetInnerHTML={{ __html: simpleMarkdown(notes) }}
    />
  )
}

/**
 * Two one-per-version notices:
 * - an update prompt when a newer release is found (Download & install / Later)
 * - a “What's new” recap on the first launch of a freshly installed version
 * The prompt wins so the user never sees two dialogs at once.
 */
export function UpdateNotice(): React.JSX.Element | null {
  const settings = useApp((state) => state.settings)

  const setSettings = useApp((state) => state.setSettings)

  const update = useApp((state) => state.update)

  const toast = useApp((state) => state.toast)
  const [changelog, setChangelog] = useState<{ version: string; notes?: string } | null>(null)
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null)
  const [changelogDismissed, setChangelogDismissed] = useState(false)

  useEffect(() => {
    void window.api.updater
      .changelog()
      .then(setChangelog)
      .catch(() => undefined)
  }, [])

  if (!settings) return null

  const availableVersion = update.status === 'available' ? update.version : undefined
  const promptOpen = Boolean(availableVersion && availableVersion !== dismissedVersion)
  const changelogOpen =
    !promptOpen &&
    !changelogDismissed &&
    Boolean(changelog?.notes) &&
    changelog?.version !== settings.lastSeenChangelogVersion

  const dismissChangelog = (): void => {
    setChangelogDismissed(true)
    if (changelog?.version) void setSettings({ lastSeenChangelogVersion: changelog.version })
  }

  const startDownload = (): void => {
    setDismissedVersion(availableVersion ?? null)
    void window.api.updater
      .download()
      .catch((error) => toast('error', error instanceof Error ? error.message : 'Update download failed'))
  }

  return (
    <>
      <Modal
        open={promptOpen}
        onClose={() => setDismissedVersion(availableVersion ?? null)}
        title={`Update available — v${availableVersion ?? ''}`}
        subtitle={`You are on v${update.currentVersion ?? ''}. Download and install now, or keep working and update later.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDismissedVersion(availableVersion ?? null)}>
              Later
            </Button>
            <Button variant="primary" size="sm" onClick={startDownload}>
              <Download size={12} /> Download &amp; install
            </Button>
          </div>
        }
      >
        <ReleaseNotes notes={update.notes} />
      </Modal>

      <Modal
        open={changelogOpen}
        onClose={dismissChangelog}
        title={`What's new in v${changelog?.version ?? ''}`}
        subtitle="Release notes for the version you are running."
        footer={
          <div className="flex justify-end">
            <Button variant="primary" size="sm" onClick={dismissChangelog}>
              Got it
            </Button>
          </div>
        }
      >
        <ReleaseNotes notes={changelog?.notes} />
      </Modal>
    </>
  )
}
