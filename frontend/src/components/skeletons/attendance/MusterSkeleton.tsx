import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { MUSTER_TOTALS } from '@/pages/attendance/components/labels'

const NAME = ['w-28', 'w-24', 'w-32', 'w-20']

// Loading placeholder for the month muster's table (PeopleView's Muster - change both together).
export function MusterSkeleton({ days, rows = 8, label = 'Loading' }: { days: Date[]; rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto rounded-2xl border border-border/80 bg-card/80">
      <table className="w-full border-collapse text-xs">
        <thead className="bg-surface-2/80 text-muted-foreground">
          <tr>
            <th className="sticky left-0 z-10 min-w-36 bg-surface-2 px-3 py-2 text-left font-semibold text-foreground sm:min-w-48">Employee</th>
            {MUSTER_TOTALS.map((h) => (
              <th key={h} className="hidden sm:table-cell bg-surface-2/60 px-2 py-2 text-center font-semibold text-foreground">
                {h}
              </th>
            ))}
            {days.map((d) => (
              <th key={d.toISOString()} className={cn('w-7 px-0.5 py-2 text-center font-medium tabular-nums', [0, 6].includes(d.getUTCDay()) && 'bg-surface-2/90')}>
                {d.getUTCDate()}
              </th>
            ))}

          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i}>
              <td className="sticky left-0 z-10 bg-card/95 px-3 py-1.5">
                <div className="flex items-center gap-2">
                  <Skeleton className="hidden size-6 shrink-0 rounded-full sm:block" />
                  <div className="space-y-1">
                    <Skeleton className={cn('h-3 rounded-full', NAME[i % NAME.length])} />
                    <Skeleton className="h-2.5 w-20 rounded-full" />
                  </div>
                </div>
                <Skeleton className="mt-1 h-7 w-32 rounded sm:hidden" />
              </td>
              {MUSTER_TOTALS.map((h) => (
                <td key={h} className="hidden sm:table-cell px-2 text-center">
                  <Skeleton className="mx-auto h-3 w-3 rounded-full" />
                </td>
              ))}
              {days.map((d) => (
                <td key={d.toISOString()} className="px-0.5 py-1 text-center">
                  <Skeleton className="mx-auto h-5 w-6 rounded-md" />
                </td>
              ))}

            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
