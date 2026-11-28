import type { Loader } from '@shared/types'
import vanilla from '../assets/logos/Vanilla_logo.png'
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
