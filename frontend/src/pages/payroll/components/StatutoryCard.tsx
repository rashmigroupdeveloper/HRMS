import type { ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { INDIAN_STATE_OPTIONS } from '@/lib/choices'
import { cn } from '@/lib/utils'
import { balanceColumns, type Standing } from './statutory-labels'

// The parts every tab of Payroll › Statutory settings shares (redesigned 2026-12-19 in the Payroll page's language, then
// again the same day - the user: the wide table was "boring, not modern, not aligned"): the tab's heading on the page
// canvas - its title, how many it has, an (i) with what it is, and the tab's main action on the right - over its cards.
// Rates and due dates are one card per group, in two balanced columns on a wide screen; professional tax, the labour
// welfare fund and income tax a grid of cards, one a State or regime. A figure's old values fold under it as a history
// list (`OldValuesToggle`, `HistoryList`), each with the days it applied.
// `count`: a number, `null` while it loads (a bar), or left out when the tab has nothing to count.
export function StatutorySection({ id, title, count, hint, actions, children }: { id: string; title: string; count?: number | null; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-3">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id={id} className="flex min-w-0 items-center gap-2 text-xl font-medium tracking-tight">
          {title}
          {count === null ? <Skeleton className="h-4 w-6" /> : count !== undefined && <span className="text-sm font-normal text-muted-foreground tabular-nums">{count.toLocaleString('en-IN')}</span>}
          {hint && <InfoTip label={`About ${title.toLowerCase()}`}>{hint}</InfoTip>}
        </h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

// A tab that is one card (tax claims, opening tax figures, run settings): the heading above it, the content inside
export function StatutoryCard({ children, className, ...section }: Parameters<typeof StatutorySection>[0] & { className?: string }) {
  return (
    <StatutorySection {...section}>
      <div className={cn('surface-card min-w-0 space-y-3 p-4 sm:p-5', className)}>{children}</div>
    </StatutorySection>
  )
}

// One group's card (PF, ESIC... - Rates and Due dates): its icon, name and how many figures it has
export function GroupPanel({ title, icon: Icon, count, children }: { title: string; icon: LucideIcon; count: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="surface-card min-w-0 p-4 sm:p-5">
      <h3 className="flex items-center gap-2.5 text-base font-medium">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2"><Icon aria-hidden className="size-4" /></span>
        {title}
        <span className="text-sm font-normal text-muted-foreground tabular-nums">{count}</span>
      </h3>
      {children}
    </section>
  )
}

// The group cards in two balanced columns from xl (statutory-labels' `balanceColumns`), one column in their own order below
export function GroupColumns<T>({ groups, weight, render }: { groups: readonly T[]; weight: (group: T) => number; render: (group: T) => ReactNode }) {
  return (
    <>
      <div className="grid gap-4 xl:hidden">{groups.map(render)}</div>
      <div className="hidden items-start gap-4 xl:grid xl:grid-cols-2">
        {balanceColumns(groups, weight).map((column, i) => <div key={i} className="grid min-w-0 gap-4">{column.map(render)}</div>)}
      </div>
    </>
  )
}

// A figure in a group card: its name on the left with the days it applies and where it comes from under it (one line -
// the whole notification on hover and in the change drawer), the value
// on the right - the figure itself in one place, its unit under it, so the figures of a card line up. Without a `value`
// (a State without the tax, in `NilPanel`) the row is the name and its line alone.
export function ValueRow({ title, standing, period, note, extra, value, unit, actions, toggle, history, className }: {
  title: ReactNode; standing: Standing | undefined; period: string; note?: string; extra?: ReactNode; value?: ReactNode; unit?: ReactNode; actions: ReactNode; toggle?: ReactNode; history?: ReactNode; className?: string
}) {
  return (
    <li className={cn('py-3 first:pt-2 last:pb-0', className)}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">{title}{standing === 'upcoming' && <Pill tone="info">Upcoming</Pill>}</div>
          {extra}
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground sm:line-clamp-1" title={note}><span className="tabular-nums whitespace-nowrap">{period}</span>{note && <> · {note}</>}</p>
          {toggle}
        </div>
        {value !== undefined && (
          <div className="shrink-0 text-right">
            <p className="text-lg leading-6 font-medium tracking-tight tabular-nums">{value}</p>
            {unit && <p className="text-xs text-muted-foreground">{unit}</p>}
          </div>
        )}
        {actions}
      </div>
      {history}
    </li>
  )
}

// Under a figure in force: its old values (rows a later figure replaced), folded away until opened (the user, 2026-12-19)
export function OldValuesToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="-mb-1.5 -ml-2.5 mt-0.5 h-9 gap-1 rounded-full px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground" aria-expanded={open} onClick={onToggle}>
      <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
      {open ? 'Hide old values' : `${count} old ${count === 1 ? 'value' : 'values'}`}
    </Button>
  )
}

// A figure's old values, newest first, as a history line: each with the days it applied
export function HistoryList({ children }: { children: ReactNode }) {
  return <ol aria-label="Old values" className="mt-2 ml-1 border-l-2 border-border/70">{children}</ol>
}
export function HistoryRow({ period, note, children, value, unit, actions }: { period: string; note?: string; children?: ReactNode; value?: ReactNode; unit?: ReactNode; actions: ReactNode }) {
  return (
    <li className="relative flex items-start gap-3 py-2 pl-4 before:absolute before:top-3.5 before:-left-[5px] before:size-2 before:rounded-full before:bg-border">
      <div className="min-w-0 flex-1 text-xs text-muted-foreground">
        <p className="font-medium text-foreground/75 tabular-nums">{period}</p>
        {children}
        {note && <p className="mt-0.5 line-clamp-2 sm:line-clamp-1" title={note}>{note}</p>}
      </div>
      {value !== undefined && (
        <div className="shrink-0 text-right text-muted-foreground">
          <p className="text-sm font-medium tabular-nums">{value}</p>
          {unit && <p className="text-xs">{unit}</p>}
        </div>
      )}
      {actions}
    </li>
  )
}

// A State's (or a regime's) card: its name and actions on top, the days it applies, its figures, and where they come
// from at the foot with the old values
export function ItemCard({ title, standing, period, actions, children, note, toggle, history }: {
  title: ReactNode; standing: Standing | undefined; period: string; actions: ReactNode; children: ReactNode; note: string; toggle?: ReactNode; history?: ReactNode
}) {
  return (
    <li className="surface-card flex min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {title}
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className="tabular-nums">{period}</span>{standing === 'upcoming' && <Pill tone="info">Upcoming</Pill>}</p>
        </div>
        {actions}
      </div>
      <div className="mt-4">{children}</div>
      <div className="mt-auto pt-4">
        <p className="line-clamp-2 border-t border-border/60 pt-3 text-xs text-muted-foreground" title={note}>{note}</p>
        {toggle}
        {history}
      </div>
    </li>
  )
}

// The States without the tax or the fund (a nil row): one card under the States' cards, the States in columns - so a
// State with nothing to show does not take a card of its own (the user, 2026-12-19). Its rows are `ValueRow`s without a
// value, given `NIL_ROW`.
export function NilPanel({ title, icon, count, children }: { title: string; icon: LucideIcon; count: ReactNode; children: ReactNode }) {
  return (
    <GroupPanel title={title} icon={icon} count={count}>
      <ul className="mt-3 grid gap-x-8 md:grid-cols-2 xl:grid-cols-3">{children}</ul>
    </GroupPanel>
  )
}

// A value of a column that is hidden below md, written under the row's first cell instead
export function Below({ children }: { children: ReactNode }) {
  return <span className="mt-0.5 block text-xs text-muted-foreground md:hidden">{children}</span>
}

// "West Bengal" for WB - the State list of the forms (TS, Telangana's code before TG, as notifications still write it);
// a code it does not know stays the code alone
const STATE_NAMES = new Map([...INDIAN_STATE_OPTIONS.map((o): [string, string] => [o.value, o.label.replace(/ \([A-Z]{2}\)$/, '')]), ['TS', 'Telangana']])
export function StateName({ code }: { code: string }) {
  const name = STATE_NAMES.get(code)
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid h-7 w-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-xs font-medium tabular-nums">{code}</span>
      {name && <span className="min-w-0 font-medium">{name}</span>}
    </span>
  )
}
