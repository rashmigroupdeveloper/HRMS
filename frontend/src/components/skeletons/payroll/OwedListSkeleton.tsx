import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FINAL_WAGE_ROW, OWED_COLUMNS, OWED_STATE, OWED_STATES, OWED_TOTAL_LABEL, OWED_WIDTHS } from '@/pages/payroll/components/payments-labels'

const NAME = ['w-28', 'w-36', 'w-24', 'w-32']
const DETAIL = ['w-32', 'w-24', 'w-40', 'w-28']

// Loading placeholder for the owed list (Salary payments › To pay & owed), drawn like the real one: the state tiles with
// their real labels, then the table with its real headings and rows of bars - the filters stay usable above it
export function OwedListSkeleton({ rows = 8, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <div aria-hidden="true" className="space-y-2 surface-card p-3 shadow-card sm:p-4">
        <Skeleton className="h-5 w-32" />
        <div className={FINAL_WAGE_ROW}>
          <div className="space-y-1"><Skeleton className="h-4 w-28" /><Skeleton className="h-3 w-20" /></div>
          <Skeleton className="col-start-1 row-start-2 h-3 w-20 sm:col-start-2 sm:row-start-1 sm:self-center" />
          <Skeleton className="col-start-1 row-start-3 h-3 w-24 sm:col-start-3 sm:row-start-1 sm:self-center" />
          <div className="col-start-2 row-start-1 row-span-3 space-y-1 sm:col-start-4 sm:row-span-1 sm:self-center sm:justify-self-end">
            <Skeleton className="h-3 w-24" /><Skeleton className="ml-auto h-3 w-20" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {OWED_STATES.map((s) => OWED_STATE[s][0]).map((title) => (
          <div key={title} className="min-w-0 surface-card px-3 py-2 text-left shadow-card">
            <p className="text-xs text-muted-foreground">{title}</p>
            <p className="flex h-7 items-center"><Skeleton className="h-5 w-24" /></p>
            <p className="flex h-4 items-center"><Skeleton className="h-3 w-12" /></p>
          </div>
        ))}
        {/* the total is a dark tile - dark while loading too, its bars light on dark */}
        <div className="min-w-0 rounded-2xl bg-hero px-3 py-2 text-hero-foreground shadow-card">
          <p className="text-xs opacity-75">{OWED_TOTAL_LABEL}</p>
          <p className="flex h-7 items-center"><Skeleton className="h-5 w-24 bg-hero-foreground/10" /></p>
          <p className="flex h-4 items-center"><Skeleton className="h-3 w-12 bg-hero-foreground/10" /></p>
        </div>
      </div>
      <div className="overflow-x-auto surface-card p-3 shadow-card sm:p-4">
        <Table aria-label="Owed" className="min-w-[860px] table-fixed text-[13px]">
          <TableHeader>
            <TableRow>
              {OWED_COLUMNS.map((h, i) => <TableHead key={`${h}-${i}`} style={{ width: OWED_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rows }, (_, r) => (
              <TableRow key={r}>
                <TableCell className="px-2 py-1.5"><Skeleton className="size-4 rounded" /></TableCell>
                <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className={`h-3.5 ${NAME[r % 4]}`} /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-16" /></p></TableCell>
                <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-10" /></p></TableCell>
                <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-16" /></TableCell>
                <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-5 w-20 rounded-full" /></p><p className="flex h-4 items-center"><Skeleton className={`h-3 ${DETAIL[r % 4]}`} /></p></TableCell>
                <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-24" /></TableCell>
                <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-12" /></TableCell>
                <TableCell className="px-2 py-1.5"><Skeleton className="h-7 w-14 rounded-full" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
