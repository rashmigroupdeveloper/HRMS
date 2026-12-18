import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { STATUS } from '@/pages/attendance/components/labels'
import { isWeekend, MONTH_MARK, LOCK_CHECKS, REVIEW_PEOPLE, REVIEW_STILL_OPEN, REVIEW_TABLE_BOX, REVIEW_TOTALS, SESSION_HEADS, SESSION_STATUSES, SESSIONS_HINT, SESSIONS_TITLE, SESSION_UNITS, type SessionUnit, WEEKDAY } from '@/pages/payroll/components/payroll-labels'

// Loading placeholders of the month's review page before locking (pages/payroll/components/LockReview.tsx - change both
// together): the readiness card (dark), the sessions card and everyone's month - real titles, labels and day headings,
// only the figures, names and sessions as bars.

export function LockReadinessSkeleton({ className, label = 'Loading the month' }: { className?: string; label?: string }) {
  return (
    <section role="status" aria-label={label} className={cn('crextio-dark-surface flex min-w-0 flex-col gap-3 p-4 text-hero-foreground', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <Skeleton className="h-5 w-28 bg-hero-foreground/10" />
        <Skeleton className="h-4 w-44 bg-hero-foreground/10" />
      </div>
      <div className="flex items-stretch gap-4">
        <div className="shrink-0">
          <p className="text-xs text-hero-muted">{REVIEW_PEOPLE}</p>
          <Skeleton className="mt-1 h-9 w-20 bg-hero-foreground/10" />
        </div>
        <div className="min-w-0 flex-1 border-l border-hero-foreground/10 pl-4">
          <p className="text-xs text-hero-muted">{REVIEW_STILL_OPEN}</p>
          <dl className="mt-1 grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2">
            {LOCK_CHECKS.map(([name]) => (
              <div key={name} className="flex min-w-0 items-center justify-between gap-2 text-xs">
                <dt className="flex min-w-0 items-center gap-1.5 text-hero-foreground/80">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-hero-foreground/20" />
                  <span className="truncate">{name}</span>
                </dt>
                <dd className="py-0.5">
                  <Skeleton className="h-4 w-4 bg-hero-foreground/10" />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

// the Days / Sessions switch stays usable while the numbers load
export function MonthSessionsSkeleton({ unit, onUnit, className, label = 'Loading the month by status' }: { unit: SessionUnit; onUnit: (unit: SessionUnit) => void; className?: string; label?: string }) {
  return (
    <section role="status" aria-label={label} className={cn('home-panel flex min-w-0 flex-col gap-3 p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 className="flex items-center gap-1 text-sm font-medium">
          {SESSIONS_TITLE}
          <InfoTip label="About the month by status">{SESSIONS_HINT}</InfoTip>
        </h2>
        <div className="flex items-center gap-3">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Skeleton className="h-4 w-10" /> {unit === 'DAYS' ? 'days' : 'sessions'} worked out
          </p>
          <SegmentedControl label="Count in" value={unit} onChange={onUnit} options={SESSION_UNITS} />
        </div>
      </div>
      <Skeleton className="h-2 w-full rounded-full" />
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {SESSION_STATUSES.map((s) => (
          <div key={s} className="flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--day-ink-${s})` }} />
            <dt className="text-muted-foreground">{STATUS[s].label}</dt>
            <dd>
              <Skeleton className="h-3 w-6" />
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
        <span className="mr-1 text-xs text-muted-foreground">People with</span>
        {Object.values(MONTH_MARK).map((name) => (
          <span key={name} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-2/80 px-2.5 text-xs lg:min-h-7">
            {name}
            <Skeleton className="h-3 w-4" />
          </span>
        ))}
      </div>
    </section>
  )
}

const NAME = ['w-28', 'w-24', 'w-32', 'w-20']
// `days`: the month's days (from the attendance month's start day), or null while that is not known
// 24 rows fill the table's box (the screen below the top bar) as the loaded rows do
export function ReviewTableSkeleton({ days, rows = 24, label = 'Loading everyone’s month' }: { days: Date[] | null; rows?: number; label?: string }) {
  const columns = days ?? Array.from({ length: 31 }, () => null)
  return (
    <div role="status" aria-label={label} className={cn('overflow-hidden border-y border-border/60', REVIEW_TABLE_BOX)}>
      <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
        <thead className="bg-surface-2 text-muted-foreground">
          <tr>
            <th rowSpan={2} className="sticky left-0 z-30 min-w-40 border-b border-border/60 bg-surface-2 px-3 py-1 text-left font-semibold text-foreground sm:min-w-56">
              Employee
            </th>
            {REVIEW_TOTALS.map((h) => (
              <th key={h} rowSpan={2} className="hidden border-b border-border/60 px-2 py-1 text-center font-semibold text-foreground sm:table-cell">
                {h}
              </th>
            ))}
            {columns.map((d, i) => (
              <th key={i} colSpan={2} className={cn('border-l border-border/60 px-1 pt-1 text-center leading-4 font-medium whitespace-nowrap tabular-nums', d && isWeekend(d) && 'bg-surface-2/60')}>
                {d ? (
                  <>
                    {d.getUTCDate()} <span className="font-normal">{WEEKDAY[d.getUTCDay()]}</span>
                  </>
                ) : (
                  <Skeleton className="mx-auto h-3 w-6" />
                )}
              </th>
            ))}
          </tr>
          <tr>
            {columns.map((d, i) =>
              SESSION_HEADS.map((h, j) => (
                <th key={`${i}${h}`} className={cn('w-7 border-b border-border/60 px-0 pb-1 text-center leading-4 font-normal', j === 0 && 'border-l', d && isWeekend(d) && 'bg-surface-2/60')}>
                  {h}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              <td className="sticky left-0 z-10 border-b border-border/50 bg-card px-3 py-0.5">
                <span className="flex items-center gap-2">
                  <Skeleton className="hidden size-7 shrink-0 rounded-full sm:block" />
                  <span className="flex flex-col justify-center gap-1 py-0.5">
                    <Skeleton className={cn('h-3 rounded-full', NAME[r % NAME.length])} />
                    <Skeleton className="h-3 w-24 rounded-full" />
                  </span>
                </span>
                <Skeleton className="mt-0.5 h-7 w-32 rounded sm:hidden" />
              </td>
              {REVIEW_TOTALS.map((h) => (
                <td key={h} className="hidden border-b border-border/50 px-2 text-center sm:table-cell">
                  <Skeleton className="mx-auto h-3 w-3 rounded-full" />
                </td>
              ))}
              {columns.map((_, i) =>
                [true, false].map((first) => (
                  <td key={`${i}${first}`} className={cn('border-b border-border/50 p-0.5 text-center', first && 'border-l border-l-border/60')}>
                    <Skeleton className="mx-auto h-6 w-6 rounded-md" />
                  </td>
                )),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
