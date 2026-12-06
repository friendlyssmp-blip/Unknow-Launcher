import type { ContentEnvironment } from './types'

/**
 * Where a mod has to be installed. The label, the hint and the mapping from
 * every source live here, so the table, the file details and the scanner can
 * never disagree about what "client", "server" or "both" means.
 */

export const ENV_LABELS: Record<ContentEnvironment, string> = {
  client: 'Client',
  server: 'Server',
  both: 'Client + Server',
  unknown: 'Unknown'
}

export const ENV_HINTS: Record<ContentEnvironment, string> = {
  client: 'Client only: a server does not need this file.',
  server: 'Server only: the client does not need this file.',
  both: 'Client and server: both sides need the same file.',
  unknown: 'No environment info found in the mod.'
}

/** Every spelling the loaders and Modrinth use for a side. */
const RAW: Record<string, ContentEnvironment> = {
  client: 'client',
  server: 'server',
  both: 'both',
  '*': 'both',
  any: 'both',
  universal: 'both',
  all: 'both'
}

/** `environment` from fabric.mod.json / quilt.mod.json, `side` from mods.toml. */
export function envFromRaw(value?: string | null): ContentEnvironment {
  if (!value) return 'unknown'
  return RAW[value.trim().toLowerCase()] ?? 'unknown'
}

function flag(value?: string | null): 'yes' | 'no' | 'unknown' {
  const raw = (value ?? '').trim().toLowerCase()
  if (raw === 'required' || raw === 'optional' || raw === 'yes' || raw === 'true') return 'yes'
  if (raw === 'unsupported' || raw === 'no' || raw === 'false') return 'no'
  return 'unknown'
}

/**
 * Modrinth publishes `client_side` and `server_side` per project and per
 * version as required/optional/unsupported. Both unknown means the provider
 * knows nothing about this file.
 */
export function envFromFlags(
  clientSide?: string | null,
  serverSide?: string | null
): ContentEnvironment {
  const client = flag(clientSide)
  const server = flag(serverSide)
  if (client === 'unknown' && server === 'unknown') return 'unknown'
  const onClient = client !== 'no'
  const onServer = server !== 'no'
  if (onClient && onServer) return 'both'
  if (onClient) return 'client'
  if (onServer) return 'server'
  return 'unknown'
}
