// Regenerates ProviderIcon.tsx from the official simple-icons SVGs kept in
// src/renderer/src/assets/logos. Run with: node scripts/gen-provider-icons.mjs
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (name) => {
  const svg = fs.readFileSync(path.join(root, 'src/renderer/src/assets/logos', name), 'utf8')
  const match = /d="([^"]+)"/.exec(svg)
  if (!match) throw new Error(`No path found in ${name}`)
  return match[1]
}

const template = (curseforge, modrinth) => `/**
 * Official provider marks, inlined so they keep their brand colors instead of
 * relying on an <img> that cannot inherit currentColor.
 */
type IconProps = { size?: number; className?: string }

export function CurseForgeIcon({ size = 14, className }: IconProps): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true" fill="currentColor">
      <path d="${curseforge}" />
    </svg>
  )
}

export function ModrinthIcon({ size = 14, className }: IconProps): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true" fill="currentColor">
      <path d="${modrinth}" />
    </svg>
  )
}

export const PROVIDER_META: Record<'curseforge' | 'modrinth', { label: string; color: string }> = {
  curseforge: { label: 'CurseForge', color: '#f16436' },
  modrinth: { label: 'Modrinth', color: '#1bd96a' }
}
`

fs.writeFileSync(
  path.join(root, 'src/renderer/src/components/ProviderIcon.tsx'),
  template(read('CurseForge_logo.svg'), read('Modrinth_logo.svg'))
)
console.log('ProviderIcon.tsx written')
