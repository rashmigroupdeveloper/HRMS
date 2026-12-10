import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { BATCH_COLUMNS, BATCH_GRID } from '@/pages/payroll/components/ctc-statement-labels'

const TEMPLATE = ['w-36', 'w-44', 'w-32']

// Loading placeholder for Payroll › CTC statements, the "Issued to the whole company" list: the real column headings and
// rows of bars shaped like the real rows (tax year, letter date, template, who asked and when, the status pill, made)
export function CtcStatementsSkeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      <div className={cn('hidden gap-x-3 border-b pb-1.5 text-xs text-muted-foreground md:grid', BATCH_GRID)}>
        {BATCH_COLUMNS.map((h) => <span key={h}>{h}</span>)}
      </div>
      <ul className="divide-y">
        {Array.from({ length: rows }, (_, r) => (
          <li key={r} className={cn('grid grid-cols-2 gap-x-3 gap-y-1.5 py-2.5 text-sm md:items-center', BATCH_GRID)}>
            <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[0]}</p><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-14" /></p></div>
            <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[1]}</p><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-20" /></p></div>
            <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[2]}</p><p className="flex h-5 items-center"><Skeleton className={`h-3.5 ${TEMPLATE[r % 3]}`} /></p></div>
            <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[3]}</p><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-28" /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-24" /></p></div>
            <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[4]}</p><Skeleton className="h-6 w-28 rounded-full" /></div>
            <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[5]}</p><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-8" /></p></div>
          </li>
        ))}
      </ul>
    </div>
  )
}
