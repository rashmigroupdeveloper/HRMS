import { Skeleton } from '@/components/ui/skeleton'

// Payroll's attendance month lock while the year's months load (change both together with pages/payroll/components/
// MonthLockSection - moved from Attendance setup, 2026-12-17): the twelve month tiles with their name, days and state as bars
export function MonthTilesSkeleton({ label }: { label?: string }) {
  return (
    <ul role="status" aria-label={label} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
      {Array.from({ length: 12 }, (_, i) => (
        <li key={i} className="flex min-w-0 flex-col justify-between gap-2 rounded-2xl bg-surface-2 p-3">
          <div className="space-y-1.5 pt-0.5">
            <Skeleton className="h-3.5 w-24 rounded-full bg-foreground/10" />
            <Skeleton className="h-3 w-28 max-w-full rounded-full bg-foreground/10" />
          </div>
          {/* "Locked 25 Nov 2026, 10:35 am · Super Admin" takes two lines, then the button */}
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-28 max-w-full rounded-full bg-foreground/10" />
            <Skeleton className="h-3 w-16 rounded-full bg-foreground/10" />
            <Skeleton className="mt-0.5 h-8 w-20 rounded-full bg-foreground/10" />
          </div>
        </li>
      ))}
    </ul>
  )
}
