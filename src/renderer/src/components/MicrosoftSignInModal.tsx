import { ExternalLink } from 'lucide-react'
import { Button, Modal, Spinner } from './ui'
import type { DeviceCodeInfo } from '@shared/types'

/** Device-code modal shared by the account menu and Settings so both feel the same. */
export function MicrosoftSignInModal({
  open,
  deviceCode,
  onCancel,
  onCopyCode
}: {
  open: boolean
  deviceCode: DeviceCodeInfo | null
  onCancel: () => void
  onCopyCode?: () => void
}): React.JSX.Element {
  const openUrl = (): void => {
    if (!deviceCode) return
    const link =
      deviceCode.verificationUriComplete ||
      `${deviceCode.verificationUri}?otc=${encodeURIComponent(deviceCode.userCode)}`
    void window.api.app.openExternal(link)
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Sign in with Microsoft"
      subtitle="A browser window will open. Enter the code below to continue."
      size="sm"
    >
      {deviceCode ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-accent/20 bg-accent-soft p-4 text-center">
            <p className="text-[10px] uppercase tracking-widest text-neutral-500">Your code</p>
            <p className="mt-1 font-mono text-2xl font-bold tracking-[0.15em] text-white">{deviceCode.userCode}</p>
            <p className="mt-1.5 text-[11px] text-neutral-500">
              Expires in about {Math.round(deviceCode.expiresIn / 60)} minutes
            </p>
          </div>
          <Button variant="primary" className="w-full" onClick={openUrl}>
            <ExternalLink size={14} /> Open login page
          </Button>
          <Button variant="secondary" className="w-full" onClick={onCopyCode}>
            Copy code
          </Button>
          <p className="flex items-center gap-2 text-[11px] text-neutral-500">
            <Spinner size={12} className="text-accent" /> Waiting for sign-in...
          </p>
          <Button variant="ghost" className="w-full" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center py-8">
          <Spinner size={24} className="text-accent" />
          <p className="mt-3 text-xs text-neutral-400">Requesting a sign-in code from Microsoft...</p>
        </div>
      )}
    </Modal>
  )
}
