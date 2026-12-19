import type { ReactNode } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Skeleton } from '@/components/ui/skeleton'
import { INDIAN_STATE_OPTIONS } from '@/lib/choices'
import { cn, formatDate } from '@/lib/utils'
import type { Standing } from './statutory-labels'

// The parts every tab of Payroll › Statutory settings shares (redesigned 2026-12-19 in the Payroll page's language):
// one card per tab - its title, how many rows it has, an (i) with what it is, and the tab's main action on the right.
// `count`: a number, `null` while it loads (a bar), or left out when the tab has nothing to count.
export function StatutoryCard({ id, title, count, hint, actions, children, className }: { id: string; title: string; count?: number | null; hint?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn('surface-card min-w-0 space-y-3 p-4 sm:p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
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

// The From cell: the date, and a quiet mark when the row is not the one in force
export function FromDate({ date, standing }: { date: Date; standing: Standing | undefined }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="tabular-nums">{formatDate(date)}</span>
      {standing === 'upcoming' && <Pill tone="info">Upcoming</Pill>}
      {standing === 'replaced' && <Pill tone="neutral">Replaced</Pill>}
    </span>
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
