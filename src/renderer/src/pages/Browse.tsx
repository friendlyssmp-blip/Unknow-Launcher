import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { useApp } from '../store'
import { ContentBrowser } from '../components/ContentBrowser'

export function BrowsePage(): React.JSX.Element {
  const route = useApp((state) => state.route)
  const [key, setKey] = useState(0)

  useEffect(() => {
    setKey((value) => value + 1)
  }, [route.query])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-6 pb-3 pt-5">
        <h1 className="flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-white">
          <Search size={19} className="text-accent" /> Browse
        </h1>
        <p className="mt-0.5 text-xs text-neutral-500">
          Search CurseForge and Modrinth together. Compatible versions and loaders are preselected
          per instance.
        </p>
      </div>
      <div className="min-h-0 flex-1">
        <ContentBrowser key={key} initialType="mod" initialQuery={route.query} />
      </div>
    </div>
  )
}
