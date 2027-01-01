import { Skeleton } from '@/components/ui/skeleton'
import { ARREAR_TILES } from '@/pages/payroll/components/payroll-labels'
import { RunTiles } from '@/pages/payroll/components/RunPanel'

const NAME = ['w-28', 'w-36', 'w-24']

// Loading placeholder for a run's arrears (the Arrears tab): its figures, and one row a person - the name over the code, the
// months, the net - as RunArrears draws them closed (change both together); the card's heading stays real above it
export function RunArrearsSkeleton({ rows = 6, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <RunTiles tiles={ARREAR_TILES.map((label) => ({ label, value: <Skeleton className="inline-block h-6 w-16 align-middle" /> }))} />
      <ul className="divide-y divide-foreground/8 border-t border-foreground/8">
        {Array.from({ length: rows }, (_, r) => (
          <li key={r} className="flex items-center gap-3 py-2.5 pr-1">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <span className="min-w-0 flex-1 space-y-1.5 md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] md:items-center md:gap-4 md:space-y-0">
              <span className="block space-y-1.5"><Skeleton className={`block h-4 ${NAME[r % 3]}`} /><Skeleton className="block h-3 w-16" /></span>
              <Skeleton className="block h-3 w-28" />
            </span>
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className="size-4 shrink-0 rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  )
}
