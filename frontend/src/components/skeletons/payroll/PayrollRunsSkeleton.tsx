import { Banknote, Building2, Info, Layers, Users } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { MONTH_FIGURES, MONTH_STEPS, NET_PAY, RUN_ROW, RUN_ROW_NET, STEPS_TITLE } from '@/pages/payroll/components/payroll-labels'
import { STEP_ICONS, addMonths, shortMonth } from '@/pages/payroll/components/payroll-month'

// The Payroll page's loading shapes (redesigned with it, 2026-12-31): the month's strip and figures, the charcoal steps
// card, the twelve months, the runs' rows and the other runs. Change them together with MonthHeadline, MonthSteps,
// MonthRail, RunRow and OtherRuns.

// bars straight on the page's canvas, not on a card, need more of the text colour to be seen
const ON_CANVAS = 'bg-foreground/8'

// `money`: the viewer may see salaries - the net pay is there too
export function MonthHeadlineSkeleton({ money }: { money: boolean }) {
  return (
    <div role="status" aria-label="Loading the pay month" className="grid min-w-0 items-end gap-x-[5vw] gap-y-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0 lg:max-w-[46rem]">
        <Skeleton className={cn('ml-2 h-4 w-16', ON_CANVAS)} />
        <Skeleton className={cn('mt-1.5 h-9 w-full rounded-full', ON_CANVAS)} />
      </div>
      <ul className="pay-figures">
        {money && (
          <li data-net>
            <Banknote aria-hidden strokeWidth={1.5} />
            <Skeleton className={cn('h-9 w-24 rounded-xl lg:h-14 lg:w-40', ON_CANVAS)} />
            <span className="flex items-center gap-1">
              {NET_PAY}
              <span className="-my-1.5 grid size-7 place-items-center text-muted-foreground">
                <Info aria-hidden className="size-4" />
              </span>
            </span>
          </li>
        )}
        {[Users, Building2, Layers].map((Icon, i) => (
          <li key={MONTH_FIGURES[i]}>
            <Icon aria-hidden strokeWidth={1.5} />
            <Skeleton className={cn('h-9 w-14 rounded-xl lg:h-14 lg:w-20', ON_CANVAS)} />
            <span>{MONTH_FIGURES[i]}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function MonthStepsSkeleton({ className }: { className?: string }) {
  return (
    <section role="status" aria-label="Loading the month’s steps" className={cn('crextio-dark-surface min-w-0 p-3 text-hero-foreground', className)}>
      <div className="flex items-start justify-between gap-3 px-2.5 pt-2 pb-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-xl font-medium tracking-tight">
            {STEPS_TITLE}
            <span className="grid size-7 place-items-center text-hero-muted">
              <Info aria-hidden className="size-4" />
            </span>
          </p>
          <Skeleton className="h-4 w-40 bg-hero-foreground/10" />
        </div>
        <Skeleton className="h-9 w-12 bg-hero-foreground/10" />
      </div>
      <ol className="pay-steps">
        {MONTH_STEPS.map((label, i) => {
          const Icon = STEP_ICONS[i]!
          return (
            <li key={label} data-step="later">
              <span className="pay-chip">
                <Icon aria-hidden className="size-4" strokeWidth={1.75} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{label}</span>
                <Skeleton className="my-0.5 block h-3 w-24 bg-hero-foreground/10" />
              </span>
              <span className="pay-tick" />
            </li>
          )
        })}
      </ol>
      {/* the lit step's button */}
      <Skeleton className="mx-2.5 mt-3 mb-1.5 h-9 w-36 rounded-full bg-hero-foreground/10" />
    </section>
  )
}

const HEIGHTS = [58, 62, 60, 66, 70, 68, 74, 72, 78, 82, 80, 30]
// `from`: the first month on show, once it is known
export function MonthRailSkeleton({ from }: { from: Date | undefined }) {
  return (
    <div role="status" aria-label="Loading the pay months">
      <ul data-loading className="pay-months mt-3">
        {HEIGHTS.map((height, i) => (
          <li key={i} className="grid grid-rows-[1.25rem_4.5rem_auto] justify-items-center gap-1.5 pt-1.5 pb-2 text-xs sm:grid-rows-[1.25rem_5rem_auto]">
            <Skeleton className="h-3 w-5 self-end" />
            <span className="pay-bar" style={{ '--i': i, height: `${height}%` } as CSSProperties}>
              <Skeleton className="block flex-1 rounded-full" />
            </span>
            {from ? shortMonth(addMonths(from, i)) : <Skeleton className="h-3 w-5" />}
          </li>
        ))}
      </ul>
    </div>
  )
}

// The rows of a board, under their real heading; `months`: with a line per pay month (all runs); `byMonth`: one company's
// history, named by the month; `money`: with the net pay column
export function RunRowsSkeleton({ months = false, byMonth = false, money, label = 'Loading payroll runs' }: { months?: boolean; byMonth?: boolean; money: boolean; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      {months && (
        <p className="flex items-baseline gap-2 px-2 pt-4 pb-1">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-3 w-40" />
        </p>
      )}
      <ul className="divide-y divide-border/50">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <li key={i}>
            <div className={cn(money ? RUN_ROW_NET : RUN_ROW, 'min-h-12 px-2 py-1.5')}>
              <span className="row-span-2 flex items-center gap-3 lg:row-span-1">
                {!byMonth && <Skeleton className="hidden h-8 w-14 shrink-0 rounded-xl sm:block" />}
                <span className="min-w-0 space-y-1.5">
                  <Skeleton className={cn('block h-4 max-w-full', byMonth ? 'w-28' : 'w-40')} />
                  <Skeleton className={cn('block h-3 w-24', !byMonth && 'lg:hidden')} />
                </span>
              </span>
              <Skeleton className="ml-auto hidden h-4 w-10 lg:block" />
              {money && <Skeleton className="ml-auto hidden h-4 w-20 lg:block" />}
              <span className="pay-run-steps order-3 grid grid-cols-4 w-28 justify-self-end opacity-50 lg:order-none lg:w-auto lg:justify-self-stretch">
                {[0, 1, 2, 3].map((n) => (
                  <i key={n} data-step="later">
                    <Skeleton className="rounded-full" />
                  </i>
                ))}
              </span>
              <Skeleton className="ml-auto h-6 w-24 rounded-full lg:ml-0" />
              <Skeleton className="ml-auto hidden size-9 rounded-full lg:block" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OtherRunsSkeleton() {
  return (
    <ul role="status" aria-label="Loading the other runs" className="mt-2">
      <li className="flex min-h-12 items-center gap-3 px-2 py-1.5">
        <Skeleton className="size-9 shrink-0 rounded-full" />
        <span className="flex-1 space-y-1.5">
          <Skeleton className="block h-4 w-32 max-w-full" />
          <Skeleton className="block h-3 w-24" />
        </span>
        <Skeleton className="h-6 w-20 rounded-full" />
      </li>
    </ul>
  )
}
