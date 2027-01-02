import { ArrowUpRight, Search } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/InfoTip'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { cn, initialsOf } from '@/lib/utils'
import { count } from './payroll-month'
import { PageButtons } from './RunBoard'

// The pieces every tab of a pay run is made of (2027-01-02), so the eight of them are one page: the panel with its title and
// (i), the search, the filter chips, the figures, the pager and the bar of what is picked. Used by the tabs and their
// skeletons. Tables: `.run-tabs` in payroll-desk.css. Made for a run of thousands (the user, 2027-01-02): a list shows a
// page at a time, with a search once it has more than one.

export function RunPanel({ title, hint, sub, state, actions, label, children, className }: { title?: string; hint?: ReactNode; sub?: ReactNode; state?: ReactNode; actions?: ReactNode; label?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title ? undefined : label} className={cn('home-panel min-w-0 scroll-mt-24 space-y-3 p-3 sm:px-5 sm:py-4', className)}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-x-1 gap-y-1 text-lg font-medium tracking-tight">
              {title}
              {hint && <InfoTip label={`About ${title.toLowerCase()}`}>{hint}</InfoTip>}
              {state}
            </h2>
            {sub && <p className="text-xs text-muted-foreground tabular-nums">{sub}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function SearchPill({ value, onChange, label = 'Find an employee', placeholder = 'Code or name', className }: { value: string; onChange: (value: string) => void; label?: string; placeholder?: string; className?: string }) {
  return (
    <span className={cn('relative block w-full sm:w-60', className)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={label} placeholder={placeholder} maxLength={100} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 rounded-full border-transparent bg-surface-2 pr-4 pl-10 sm:h-9" />
    </span>
  )
}

// One filter, one chip each - only those that list someone; on a phone they scroll sideways. `inline`: they flow on from a
// search in the same wrapping row. `most`: of more filters than this, the rest are in "More filters" - one row, not three
export function FilterChips<T extends string>({ label, value, options, onChange, inline, most = 7 }: { inline?: boolean; label: string; value: T; options: readonly { value: T; label: string; n?: number }[]; onChange: (value: T) => void; most?: number }) {
  const chips = options.length > most + 1 ? options.slice(0, most) : options
  const rest = options.slice(chips.length)
  const inRest = rest.some((o) => o.value === value)
  return (
    <div role="group" aria-label={label} className="run-chips" data-inline={inline || undefined}>
      {chips.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.n !== undefined && <small>{count(o.n)}</small>}
        </button>
      ))}
      {rest.length > 0 && (
        <NativeSelect
          aria-label={`${label}: more filters`}
          className={cn('shrink-0 [&_select]:h-9 [&_select]:max-w-40 [&_select]:cursor-pointer [&_select]:truncate [&_select]:rounded-full [&_select]:border-transparent [&_select]:pl-3.5 [&_select]:text-[13px] pointer-coarse:[&_select]:h-10', inRest ? '[&_select]:bg-hero [&_select]:text-hero-foreground [&_svg]:text-hero-muted dark:[&_select]:bg-foreground dark:[&_select]:text-background dark:[&_svg]:text-background' : '[&_select]:bg-surface-2')}
          value={inRest ? value : '-'}
          onChange={(e) => onChange(e.target.value as T)}
        >
          {!inRest && <NativeSelectOption value="-" disabled hidden>More filters</NativeSelectOption>}
          {rest.map((o) => <NativeSelectOption key={o.value} value={o.value}>{o.label}{o.n !== undefined && ` (${count(o.n)})`}</NativeSelectOption>)}
        </NativeSelect>
      )}
    </div>
  )
}

// A tab's figures: large, light, unboxed
export function RunTiles({ tiles, className }: { tiles: readonly { label: string; value: ReactNode; note?: ReactNode; tone?: 'positive' | 'warning' | 'negative' }[]; className?: string }) {
  return (
    <dl className={cn('run-tiles', className)}>
      {tiles.map((t) => (
        <div key={t.label}>
          <dt>{t.label}</dt>
          <dd className={cn('tabular-nums', t.tone === 'positive' && 'text-positive-ink', t.tone === 'warning' && 'text-warning-ink', t.tone === 'negative' && 'text-negative-ink')}>{t.value}</dd>
          {t.note && <dd className="tabular-nums" data-note>{t.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

// Which rows are on show, and the other pages. Another page starts at its first row: the list (`data-list`, else its
// panel) is brought back into view when its top has scrolled away.
export function RangePager({ label, page, size, total, busy, onPage }: { label: string; page: number; size: number; total: number; busy?: boolean; onPage: (page: number) => void }) {
  const nav = useRef<HTMLElement>(null)
  if (total <= size) return null
  const go = (next: number) => {
    onPage(next)
    const list = nav.current?.previousElementSibling?.closest<HTMLElement>('[data-list]') ?? nav.current?.closest<HTMLElement>('[data-list], section')
    if (!list) return
    list.scrollTop = 0
    if (list.getBoundingClientRect().top < 80) list.scrollIntoView({ block: 'start' })
  }
  return (
    <nav ref={nav} aria-label={label} aria-busy={busy} className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground tabular-nums">
        {count((page - 1) * size + 1)}–{count(Math.min(page * size, total))} of {count(total)}
      </span>
      <PageButtons page={page} last={Math.ceil(total / size)} onPage={go} />
    </nav>
  )
}

// A line of a side card that opens something - a page or a tab (`to`), else a dialog: its words and an arrow
export function RowLink({ to, onClick, children }: { to?: string; onClick?: () => void; children: ReactNode }) {
  const look = 'group flex min-h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring'
  const inside = (
    <>
      <span className="min-w-0">{children}</span>
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 transition-colors group-hover:bg-hero group-hover:text-hero-foreground">
        <ArrowUpRight aria-hidden className="size-3.5" />
      </span>
    </>
  )
  return to ? <Link to={to} onClick={onClick} className={look}>{inside}</Link> : <button type="button" aria-haspopup="dialog" onClick={onClick} className={look}>{inside}</button>
}

// A dropdown beside the search and the chips, in their look
export function PillSelect({ label, value, onChange, disabled, className, children }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; className?: string; children: ReactNode }) {
  return (
    <NativeSelect aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={cn('w-full min-w-0 sm:w-auto [&_select]:h-9 [&_select]:truncate [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-surface-2', className)}>
      {children}
    </NativeSelect>
  )
}

export function Initials({ name }: { name: string }) {
  return <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-medium">{initialsOf(name)}</span>
}

// What is picked in a long list, and what to do with it: it stays at the foot of the screen while the list is on it, so
// nobody scrolls back up. Nothing picked: nothing. `children`: the action, a PickAction.
export function PickBar({ n, note, onClear, children }: { n: number; note?: string; onClear: () => void; children: ReactNode }) {
  if (!n) return null
  return (
    <div role="group" aria-label="Picked" className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-x-1 rounded-[1.5rem] bg-hero py-1.5 pr-1.5 pl-5 text-sm text-hero-foreground shadow-lg">
      <span className="mr-2 tabular-nums"><b className="font-medium">{count(n)}</b> picked{note && <span className="text-hero-muted"> · {note}</span>}</span>
      <button type="button" className="h-9 rounded-full px-3 text-xs text-hero-muted outline-none hover:text-hero-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={onClear}>Clear</button>
      {children}
    </div>
  )
}

export function PickAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-hero-foreground px-4 text-sm font-medium text-hero outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring" onClick={onClick}>{children}</button>
}
