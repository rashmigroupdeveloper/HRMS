import { Skeleton } from '@/components/ui/skeleton'

// The attendance month lock's body while the year's months load (change both together with pages/payroll/components/
// MonthLockSection - its title, year and Export stay real above it): the twelve-month strip (the months' names are fixed,
// only their state is a bar) and a month's row, with the values as bars
// the strip's month names, as MonthLockSection writes them ("Jan" ... in en-IN)
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' }))

export function MonthLockSkeleton({ label }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <ul className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
        {MONTHS.map((name) => (
          <li key={name} className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl bg-surface-2 text-xs text-muted-foreground">
            {name}
            <Skeleton className="size-3 rounded-full bg-foreground/10" />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-surface-2/60 px-4 py-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-5 w-32 rounded-full bg-foreground/10" />
            <Skeleton className="h-3 w-40 rounded-full bg-foreground/10" />
            <Skeleton className="h-6 w-24 rounded-full bg-foreground/10" />
          </div>
        </div>
        <Skeleton className="h-9 w-20 rounded-full bg-foreground/10" />
      </div>
    </div>
  )
}
