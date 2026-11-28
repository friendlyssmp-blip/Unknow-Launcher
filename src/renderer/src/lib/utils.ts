import type { Instance, Loader } from '@shared/types'

const LOADER_LABELS: Record<Loader, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  legacyfabric: 'Legacy Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt'
}

export function loaderLabel(loader: Loader): string {
  return LOADER_LABELS[loader] ?? loader
}

export function cn(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ')
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** index
  return `${value >= 100 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}K`
  return String(value)
}

export function formatPlaytime(ms: number): string {
  if (!ms || ms < 60_000) return '0m'
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  return `${minutes}m`
}

export function timeAgo(iso: string | number | undefined): string {
  if (!iso) return 'Never'
  const date = typeof iso === 'number' ? iso : new Date(iso).getTime()
  if (!Number.isFinite(date)) return 'Unknown'
  const diff = Date.now() - date
  if (diff < 60_000) return 'Just now'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}mo ago`
  return `${Math.floor(months / 12)}y ago`
}

export function formatDate(value: string | number | undefined): string {
  if (!value) return 'Unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function mediaUrl(filePath?: string): string | undefined {
  if (!filePath) return undefined
  if (/^(https?:|data:|unknow:)/i.test(filePath)) return filePath
  return `unknow://media/${encodeURIComponent(filePath)}`
}

export function instanceIcon(instance: Instance): string | undefined {
  return mediaUrl(instance.icon)
}

export function skinHead(uuid: string | undefined, size = 40): string | undefined {
  if (!uuid) return undefined
  return `https://mc-heads.net/avatar/${uuid.replace(/-/g, '')}/${size}`
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

export function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/ on\w+="[^"]*"/gi, '')
    .replace(/ on\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '')
}

export function simpleMarkdown(markdown: string): string {
  let html = sanitizeHtml(markdown)
  html = html.replace(/```([\s\S]*?)```/g, (_match, code: string) => `<pre><code>${escapeHtml(code)}</code></pre>`)
  html = html.replace(/^###### (.*)$/gm, '<h3>$1</h3>')
  html = html.replace(/^##### (.*)$/gm, '<h3>$1</h3>')
  html = html.replace(/^#### (.*)$/gm, '<h3>$1</h3>')
  html = html.replace(/^### (.*)$/gm, '<h3>$1</h3>')
  html = html.replace(/^## (.*)$/gm, '<h2>$1</h2>')
  html = html.replace(/^# (.*)$/gm, '<h1>$1</h1>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  html = html.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
  html = html.replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>')
  html = html.replace(/^- (.*)$/gm, '<li>$1</li>')
  html = html.replace(/(<li>[\s\S]*?<\/li>)/g, '<ul>$1</ul>')
  html = html.replace(/^\s*$/gm, '')
  return html
    .split(/\n{2,}/)
    .map((block) => (/^\s*<(h\d|ul|pre|blockquote|p|table|hr|div)/.test(block) ? block : `<p>${block.replace(/\n/g, '<br/>')}</p>`))
    .join('\n')
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function totalPlaytime(instances: Instance[]): number {
  return instances.reduce((sum, instance) => sum + instance.playtimeMs, 0)
}

export function groupInstances(instances: Instance[]): { name: string; items: Instance[] }[] {
  const groups = new Map<string, Instance[]>()
  for (const instance of instances) {
    const key = instance.group?.trim() || 'Ungrouped'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(instance)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === 'Ungrouped' ? 1 : b === 'Ungrouped' ? -1 : a.localeCompare(b)))
    .map(([name, items]) => ({ name, items }))
}
