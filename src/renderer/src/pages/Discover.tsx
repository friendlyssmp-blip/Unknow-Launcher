import { useEffect, useState } from 'react'
import { ArrowRight, Compass, Download, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useApp } from '../store'
import { Badge, Button, SectionHeading, Select, Skeleton } from '../components/ui'
import { ProjectDetailModal } from '../components/ProjectDetailModal'
import { formatNumber } from '../lib/utils'
import type { ContentType, Loader, SearchHit, VersionSummary } from '@shared/types'

const ROWS: { title: string; subtitle: string; type: ContentType }[] = [
  { title: 'Trending mods', subtitle: 'What the community is installing right now', type: 'mod' },
  { title: 'New modpacks', subtitle: 'Fresh adventures from CurseForge and Modrinth', type: 'modpack' },
  { title: 'Popular shaders', subtitle: 'Make your world look incredible', type: 'shader' },
  { title: 'Resource packs', subtitle: 'New textures and visuals', type: 'resourcepack' }
]

export function DiscoverPage(): React.JSX.Element {
  const { navigate } = useApp()
  const [rows, setRows] = useState<Record<string, SearchHit[]>>({})
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<SearchHit | null>(null)
  const [mcVersion, setMcVersion] = useState('')
  const [loader, setLoader] = useState<'all' | Loader>('all')
  const [versions, setVersions] = useState<VersionSummary[]>([])

  useEffect(() => {
    window.api.versions
      .list('release')
      .then((list) => setVersions(list.slice(0, 40)))
      .catch(() => undefined)
  }, [])

  // Changing the version or loader reloads every row with matching results.
  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.allSettled(
      ROWS.map((row) =>
        window.api.content.featured(row.type, 8, mcVersion || undefined, loader === 'all' ? undefined : loader)
      )
    )
      .then((results) => {
        if (!active) return
        const next: Record<string, SearchHit[]> = {}
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') next[ROWS[index].type] = result.value.hits
        })
        setRows(next)
      })
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [mcVersion, loader])

  return (
    <div className="px-6 py-5">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white">
            <Compass size={19} className="text-accent" /> Discover
          </h1>
          <p className="mt-0.5 text-xs text-neutral-500">Hand-picked mods, modpacks and visuals from both providers.</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate({ page: 'browse' })}>
          <Sparkles size={13} /> Advanced search
        </Button>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-white/5 bg-ink-850 p-2">
        <SlidersHorizontal size={13} className="ml-1 text-neutral-600" />
        <Select
          value={mcVersion}
          onChange={(event) => setMcVersion(event.target.value)}
          className="h-8 w-[150px] text-[11px]"
          aria-label="Minecraft version filter"
        >
          <option value="">All versions</option>
          {versions.map((version) => (
            <option key={version.id} value={version.id}>
              {version.id}
            </option>
          ))}
        </Select>
        <Select
          value={loader}
          onChange={(event) => setLoader(event.target.value as 'all' | Loader)}
          className="h-8 w-[150px] text-[11px]"
          aria-label="Mod loader filter"
        >
          <option value="all">All loaders</option>
          <option value="fabric">Fabric</option>
          <option value="legacyfabric">Legacy Fabric</option>
          <option value="forge">Forge</option>
          <option value="neoforge">NeoForge</option>
          <option value="quilt">Quilt</option>
        </Select>
        <span className="ml-auto pr-1 text-[10.5px] text-neutral-600">
          {mcVersion || loader !== 'all'
            ? `Showing ${mcVersion || 'all versions'}${loader !== 'all' ? ` · ${loader}` : ''}`
            : 'Showing everything from both providers'}
        </span>
      </div>

      <div className="space-y-8">
        {ROWS.map((row) => {
          const hits = rows[row.type] ?? []
          return (
            <section key={row.type}>
              <SectionHeading
                title={row.title}
                subtitle={row.subtitle}
                action={
                  <button onClick={() => navigate({ page: 'browse', query: '' })} className="flex items-center gap-1 text-[11px] text-neutral-500 hover:text-accent">
                    See all <ArrowRight size={11} />
                  </button>
                }
              />
              {loading ? (
                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
                  {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-[156px]" />)}
                </div>
              ) : hits.length === 0 ? (
                <p className="rounded-xl border border-white/5 bg-ink-800 p-4 text-center text-[11px] text-neutral-500">
                  Could not load this row right now.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
                  {hits.slice(0, 8).map((hit) => (
                    <button
                      key={`${hit.provider}-${hit.id}`}
                      onClick={() => setDetail(hit)}
                      className="card-hover flex flex-col rounded-xl border border-white/5 bg-ink-800 p-3 text-left"
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="checker h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-white/10">
                          {hit.iconUrl ? <img src={hit.iconUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-semibold text-neutral-100">{hit.name}</p>
                          <p className="truncate text-[10px] text-neutral-500">by {hit.author}</p>
                          <Badge className="mt-1" color={hit.provider === 'curseforge' ? 'accent' : 'green'}>
                            {hit.provider === 'curseforge' ? 'CurseForge' : 'Modrinth'}
                          </Badge>
                        </div>
                      </div>
                      <p className="mt-2 line-clamp-2 min-h-[28px] text-[10.5px] leading-relaxed text-neutral-500">{hit.summary}</p>
                      <div className="mt-2 flex items-center gap-1 text-[9.5px] text-neutral-600">
                        <Download size={9} /> {formatNumber(hit.downloads)} downloads
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )
        })}
      </div>

      <ProjectDetailModal
        open={Boolean(detail)}
        provider={detail?.provider ?? null}
        projectId={detail?.id ?? null}
        onClose={() => setDetail(null)}
      />
    </div>
  )
}
