import { useEffect, useRef, useState } from 'react'
import { Boxes, ChevronDown, FileArchive, Globe2, Image as ImageIcon, Package, Sparkles } from 'lucide-react'
import { cn } from '../lib/utils'
import type { ContentType } from '@shared/types'

export interface ContentTypeOption {
  value: ContentType | 'worlds'
  label: string
  count?: number
}

const ICONS: Record<ContentType | 'worlds', React.ReactNode> = {
  mod: <Boxes size={17} />,
  modpack: <Package size={17} />,
  resourcepack: <ImageIcon size={17} />,
  shader: <Sparkles size={17} />,
  datapack: <FileArchive size={17} />,
  world: <Globe2 size={17} />,
  worlds: <Globe2 size={17} />
}

/**
 * One "Mods ▾" button instead of a row of chips. The menu lists every content
 * type with its icon and installed count, and the chosen one renames the
 * button, the search box and the Add content action.
 */
export function ContentTypeMenu({
  value,
  options,
  onChange,
  className,
  disabled = false
}: {
  value: ContentType | 'worlds'
  options: ContentTypeOption[]
  onChange: (value: ContentType | 'worlds') => void
  className?: string
  disabled?: boolean
}): React.JSX.Element {
  const current = options.find((option) => option.value === value) ?? options[0]
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onScroll = (): void => setOpen(false)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  useEffect(() => {
    if (open) {
      setActive(Math.max(0, options.findIndex((option) => option.value === value)))
      list.current?.focus()
    }
  }, [open, options, value])

  const choose = (next: ContentType | 'worlds'): void => {
    setOpen(false)
    if (next !== value) onChange(next)
  }

  return (
    <div ref={root} className={cn('relative inline-block', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) setOpen(true)
          }
          if (event.key === 'Escape') setOpen(false)
        }}
        className={cn(
          'flex h-10 min-w-[168px] items-center justify-between gap-3 rounded-[12px] border bg-[#12151B] px-4 text-[14px] font-medium text-[#F4F5F7] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45',
          open ? 'border-accent/70' : 'border-[#242832] hover:border-[#323845]'
        )}
      >
        <span className="flex items-center gap-2">
          <span className="text-accent">{current ? ICONS[current.value] : null}</span>
          {current?.label ?? 'Content'}
          {typeof current?.count === 'number' && (
            <span className="rounded-md bg-[#1C1F26] px-1.5 py-0.5 text-[11px] text-[#A7ACB8]">{current.count}</span>
          )}
        </span>
        <ChevronDown
          size={15}
          className={cn('text-[#8B909C] transition-transform duration-150', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div
          ref={list}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={`content-type-${active}`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false)
              return
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              setActive((index) => (index + step + options.length) % options.length)
              return
            }
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              const option = options[active]
              if (option) choose(option.value)
            }
          }}
          className="dropdown-panel absolute left-0 top-[calc(100%+6px)] z-[70] min-w-[230px] rounded-[12px] border border-[#242832] bg-[#12151B] p-1.5 outline-none"
        >
          <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B707C]">
            Content type
          </p>
          {options.map((option, index) => (
            <button
              key={option.value}
              id={`content-type-${index}`}
              type="button"
              role="option"
              aria-selected={option.value === value}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(option.value)}
              className={cn(
                'flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors',
                index === active ? 'bg-[#1C1F26] text-[#F4F5F7]' : 'text-[#A7ACB8]',
                option.value === value && 'font-medium text-accent'
              )}
            >
              <span className={option.value === value ? 'text-accent' : 'text-[#8B909C]'}>{ICONS[option.value]}</span>
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              <span className="rounded-md bg-[#0D0F13] px-1.5 py-0.5 text-[11px] text-[#A7ACB8]">
                {option.count ?? 0}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
