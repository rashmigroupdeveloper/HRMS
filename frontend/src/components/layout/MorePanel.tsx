import { ChevronDown, Search } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { byGroup, GROUP_TINT, isCurrent, type NavItem } from './nav'

// "More" in the pill bar (the user, 2026-12-14 - a flat list of twenty pages was hard to search): a panel with the pages
// not in the bar, in groups, each with its icon and what it is for, and a box to find one by name (Enter opens the first).
// It is always called "More" - the page open is marked, the panel shows which. Ctrl K still searches every page and task
// from anywhere (WorkspaceSearch).
export function MorePanel({ items, pathname, triggerClassName, activeSurface }: { items: NavItem[]; pathname: string; triggerClassName: string; activeSurface: React.ReactNode }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const current = items.find((item) => isCurrent(item, pathname))
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const groups = byGroup(items)
    .map((g) => ({ ...g, items: g.items.filter((item) => words.every((w) => `${item.label} ${item.hint ?? ''} ${g.title}`.toLowerCase().includes(w))) }))
    .filter((g) => g.items.length > 0)
  // what waits in a page moved here (Approvals) - shown on the trigger as well as on its row
  const count = items.reduce((sum, item) => sum + (item.count ?? 0), 0)
  const close = () => { setOpen(false); setQ('') }

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQ('') }}>
      <PopoverTrigger className={cn(triggerClassName, 'nav-dropdown')} aria-label={current ? `More pages - ${current.label} is open` : 'More pages'}>
        {current && activeSurface}
        More
        {count > 0 && <span className="rounded-full bg-gold px-1.5 text-xs font-semibold text-gold-foreground tabular-nums">{count}</span>}
        <ChevronDown className="size-4 opacity-70" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} initialFocus={input} className="nav-popup w-[min(42rem,calc(100vw-2rem))] gap-0 overflow-hidden rounded-3xl p-0 shadow-float ring-0">
        <div className="border-b border-border/60 p-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              ref={input}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                const first = groups[0]?.items[0]
                if (e.key === 'Enter' && first) { e.preventDefault(); close(); void navigate(first.to, { viewTransition: true }) }
              }}
              aria-label="Find a page"
              placeholder="Find a page"
              className="h-10 w-full rounded-full bg-surface-2/70 pr-4 pl-10 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          </label>
        </div>
        {/* as tall as the window allows below the header, so every group shows without scrolling on a laptop */}
        <div className="max-h-[calc(100dvh-11rem)] overflow-y-auto p-2">
          {groups.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">No page called “{q.trim()}” here.</p>
          ) : (
            <div className="gap-x-2 sm:columns-2">
              {groups.map((g) => (
                <section key={g.key} aria-label={g.title} className="mb-2 break-inside-avoid">
                  <h3 className="px-2.5 pt-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</h3>
                  <ul>
                    {g.items.map((item) => {
                      const active = item === current
                      const Icon = item.icon
                      return (
                        <li key={item.to}>
                          <Link
                            to={item.to}
                            viewTransition
                            onClick={close}
                            aria-current={active ? 'page' : undefined}
                            className={cn('flex min-h-11 items-center gap-3 rounded-2xl px-2.5 py-1.5 outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50', active && 'bg-surface-2')}
                          >
                            <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-xl', active ? 'bg-hero text-hero-foreground' : GROUP_TINT[item.group ?? 'setup'])}>
                              {Icon && <Icon className="size-4" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">{item.label}</span>
                              {item.hint && <span className="block truncate text-xs text-muted-foreground">{item.hint}</span>}
                            </span>
                            {!!item.count && <span className="ml-auto rounded-full bg-gold px-1.5 text-xs font-semibold text-gold-foreground tabular-nums">{item.count}</span>}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
        <p className="flex items-center gap-1.5 border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
          <kbd className="rounded-md border border-border bg-surface-2 px-1.5 font-sans">Ctrl</kbd>
          <kbd className="rounded-md border border-border bg-surface-2 px-1.5 font-sans">K</kbd>
          searches every page and task, from anywhere
        </p>
      </PopoverContent>
    </Popover>
  )
}
