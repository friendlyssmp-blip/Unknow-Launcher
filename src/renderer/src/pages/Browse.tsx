import { useEffect, useState } from 'react'
import { useApp } from '../store'
import { ContentBrowser } from '../components/ContentBrowser'

export function BrowsePage(): React.JSX.Element {
  const route = useApp((state) => state.route)
  const [key, setKey] = useState(0)

  useEffect(() => {
    setKey((value) => value + 1)
  }, [route.query])

  return (
    <div className="flex h-full min-h-0 flex-col px-10 pb-6">
      <div className="mb-5 mt-7">
        <h1 className="font-display text-[28px] font-semibold leading-tight text-[#F4F5F7]">Browse</h1>
        <p className="mt-1 text-[13px] text-[#8B909C]">Find mods on CurseForge and Modrinth</p>
      </div>
      <div className="min-h-0 flex-1">
        <ContentBrowser key={key} initialType="mod" initialQuery={route.query} />
      </div>
    </div>
  )
}
