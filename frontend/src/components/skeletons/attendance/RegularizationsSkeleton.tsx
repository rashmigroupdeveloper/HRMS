import { Skeleton } from '@/components/ui/skeleton'

// The loading parts of My regularizations (/ess/regularizations): the dark summary's figures, the days open now and the
// request rows - each the real markup with the data as bars (change together with RegularizationsPage.tsx).

// one figure's value on the dark summary card (its label stays real)
export function RegularizationFigureSkeleton() {
  return <Skeleton className="mt-1 h-9 w-10 rounded-xl bg-hero-foreground/10" />
}

export function OpenDaysSkeleton({ label }: { label: string }) {
  return (
    <ul role="status" aria-label={label} className="flex flex-wrap gap-2">
      {[0, 1].map((i) => (
        <li key={i} className="min-w-36 rounded-2xl bg-surface-2 px-3 py-2.5">
          <Skeleton className="h-4 w-24 rounded-full" />
          <Skeleton className="mt-1.5 h-3 w-28 rounded-full" />
        </li>
      ))}
    </ul>
  )
}

export function RegularizationRowsSkeleton({ label }: { label: string }) {
  return (
    <ul role="status" aria-label={label} className="divide-y divide-border/60">
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex flex-wrap items-center gap-3 px-2 py-3 sm:px-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 basis-56 space-y-1.5">
            <Skeleton className="h-4 w-52 max-w-full rounded-full" />
            <Skeleton className="h-3 w-64 max-w-full rounded-full" />
          </div>
          <Skeleton className="h-7 w-32 rounded-full" />
        </li>
      ))}
    </ul>
  )
}
