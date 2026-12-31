import type { Loader } from '@shared/types'
// Own Vanilla emblem: a simple flat cube instead of the Minecraft grass block.
const vanilla = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="8" y="8" width="48" height="48" rx="12" fill="#1C1F26" stroke="#F4F5F7" stroke-width="2"/><path d="M32 15 48 24v16L32 49 16 40V24Z" fill="none" stroke="#F4F5F7" stroke-width="3" stroke-linejoin="round"/><path d="M16 24 32 33l16-9M32 33v16" fill="none" stroke="#F4F5F7" stroke-width="3" stroke-linejoin="round"/></svg>'
)}`
import fabric from '../assets/logos/Fabric_logo.png'
import forge from '../assets/logos/Forge_logo.svg'
import neoforge from '../assets/logos/NeoForge_logo.png'
import quilt from '../assets/logos/Quilt_logo.svg'

export const LOADER_LOGOS: Record<Loader, string> = {
  vanilla,
  fabric,
  legacyfabric: fabric,
  forge,
  neoforge,
  quilt
}
