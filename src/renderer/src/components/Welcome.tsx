import { useState } from 'react'
import { LogIn } from 'lucide-react'
import { useApp } from '../store'
import { Button } from './ui'
import { MicrosoftSignInModal } from './MicrosoftSignInModal'
import { BrandLogo } from './BrandLogo'
import type { DeviceCodeInfo } from '@shared/types'

/** First screen without an account: one action, Sign in with Microsoft. */
export function Welcome(): React.JSX.Element {
  const refreshAccounts = useApp((state) => state.refreshAccounts)
  const toast = useApp((state) => state.toast)
  const [signingIn, setSigningIn] = useState(false)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeInfo | null>(null)

  const signIn = async (): Promise<void> => {
    const configured = await window.api.accounts.hasMicrosoftConfig().catch(() => false)
    if (!configured) {
      toast('error', 'Microsoft sign-in is not configured in this build.')
      return
    }
    setDeviceCode(null)
    setSigningIn(true)
    try {
      await window.api.accounts.signInMicrosoft()
      await refreshAccounts()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Microsoft sign-in failed'
      toast(message.toLowerCase().includes('cancel') ? 'info' : 'error', message)
    } finally {
      setSigningIn(false)
      setDeviceCode(null)
    }
  }

  const cancel = async (): Promise<void> => {
    await window.api.accounts.cancelSignIn().catch(() => undefined)
    setSigningIn(false)
    setDeviceCode(null)
  }

  return (
    <div className="flex h-screen flex-col items-center justify-center bg-[#0D0F13] px-6 text-center text-[#F4F5F7]">
      <BrandLogo size={72} alt="Unknow Launcher" />
      <h1 className="mt-6 font-display text-[32px] font-semibold">Welcome to Unknow Launcher</h1>
      <p className="mt-2 max-w-md text-[14px] text-[#8B909C]">
        Sign in with your Microsoft account to play Minecraft Java Edition.
      </p>
      <Button variant="primary" size="lg" className="mt-8" onClick={() => void signIn()} disabled={signingIn}>
        <LogIn size={18} /> Sign in with Microsoft
      </Button>
      <p className="mt-10 max-w-lg text-[11px] leading-relaxed text-[#6B707C]">
        Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
      </p>
      <MicrosoftSignInModal
        open={signingIn}
        deviceCode={deviceCode}
        onCancel={() => void cancel()}
        onCopyCode={() =>
          void navigator.clipboard.writeText(deviceCode?.userCode ?? '').then(() => toast('success', 'Code copied'))
        }
      />
    </div>
  )
}
