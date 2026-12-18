import { Info } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { COMPANIES_TITLE, COMPANY_COLUMNS, HERO_FIGURE, HERO_STATES, RUN_ROW } from '@/pages/payroll/components/payroll-labels'

// The Payroll page's loading shapes (redesigned with it, 2026-12-18 - change them together with PayrollDesk and
// PayrollRunList): the dark pay-month card, the companies card, the runs' rows.

// the dark pay-month card: drawn dark from the start, its texts real, its values bars
export function PayrollHeroSkeleton({ className }: { className?: string }) {
  return (
    <section role="status" aria-label="Loading the pay month" className={cn('crextio-dark-surface flex min-w-0 flex-col justify-between gap-4 p-5 text-hero-foreground', className)}>
      <div className="space-y-1.5">
        <span className="flex items-center gap-2">
          <Skeleton className="h-7 w-40 bg-hero-foreground/10" />
          <Info aria-hidden className="size-4 text-hero-muted" />
        </span>
        <Skeleton className="h-3 w-40 bg-hero-foreground/10" />
      </div>
      <div>
        <p className="text-xs font-medium text-hero-muted">{HERO_FIGURE}</p>
        <Skeleton className="mt-1 h-12 w-32 bg-hero-foreground/10" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-2 w-full rounded-full bg-hero-foreground/10" />
        <dl className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-4">
          {HERO_STATES.map((label) => (
            <div key={label} className="flex min-w-0 flex-col">
              <dt className="order-2 mt-1 flex items-center gap-1.5 truncate text-xs text-hero-muted">
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-hero-foreground/30" />
                {label}
              </dt>
              <dd className="order-1"><Skeleton className="h-6 w-8 bg-hero-foreground/10" /></dd>
            </div>
          ))}
        </dl>
        <Skeleton className="h-3 w-48 bg-hero-foreground/10" />
      </div>
    </section>
  )
}

export function PayrollCompaniesSkeleton({ className }: { className?: string }) {
  return (
    <section role="status" aria-label="Loading the companies" className={cn('home-panel min-w-0 p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xl font-medium tracking-tight">
          {COMPANIES_TITLE}
          <Skeleton className="h-4 w-5" />
          <Info aria-hidden className="size-4 text-muted-foreground" />
        </span>
      </div>
      <table className="mt-3 w-full table-fixed text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="pb-2 font-normal">{COMPANY_COLUMNS[0]}</th>
            <th className="hidden w-28 pb-2 text-right font-normal sm:table-cell">{COMPANY_COLUMNS[1]}</th>
            <th className="hidden w-28 pb-2 text-right font-normal sm:table-cell">{COMPANY_COLUMNS[2]}</th>
            <th className="hidden w-36 pb-2 pl-3 text-right font-normal sm:table-cell">{COMPANY_COLUMNS[3]}</th>
            <th className="w-11 pb-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {[0, 1, 2].map((i) => (
            <tr key={i}>
              <td className="py-1.5 pr-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="hidden h-8 w-14 rounded-lg sm:block" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-44 max-w-full" />
                    <Skeleton className="h-3 w-12" />
                    <Skeleton className="h-6 w-24 rounded-full sm:hidden" />
                  </div>
                </div>
              </td>
              <td className="hidden py-1.5 text-right sm:table-cell"><Skeleton className="ml-auto h-4 w-8" /></td>
              <td className="hidden py-1.5 text-right sm:table-cell"><Skeleton className="ml-auto h-4 w-8" /></td>
              <td className="hidden py-1.5 pl-3 text-right sm:table-cell"><Skeleton className="ml-auto h-6 w-24 rounded-full" /></td>
              <td className="py-1.5 pl-2"><Skeleton className="ml-auto size-9 rounded-full" /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* the fold link ("15 more companies with nobody on the rolls") */}
      <Skeleton className="mt-2 h-4 w-64 max-w-full" />
    </section>
  )
}

// The rows of PayrollRunList under a month heading (its header row and filters stay real above them)
export function PayrollRunsSkeleton({ label = 'Loading payroll runs' }: { label?: string }) {
  return (
    <ul role="status" aria-label={label}>
      <li className="flex items-baseline gap-2 px-2 pb-1">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-3 w-40" />
      </li>
      {[0, 1, 2].map((i) => (
        <li key={i} className={`${RUN_ROW} min-h-13 border-t border-border/50 px-2 py-1.5`}>
          <span className="flex items-center gap-3">
            <Skeleton className="hidden h-8 w-14 shrink-0 rounded-lg sm:block" />
            <span className="space-y-1.5">
              <Skeleton className="block h-4 w-44 max-w-full" />
              <Skeleton className="block h-3 w-12" />
            </span>
          </span>
          <Skeleton className="hidden h-4 w-8 sm:ml-auto sm:block" />
          <Skeleton className="ml-auto h-6 w-24 rounded-full" />
          <span className="hidden sm:block" />
        </li>
      ))}
    </ul>
  )
}
