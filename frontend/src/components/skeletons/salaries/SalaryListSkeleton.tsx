import { Skeleton } from '@/components/ui/skeleton'
import { TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const NAME = ['w-32', 'w-40', 'w-28', 'w-36']
const PLACE = ['w-36', 'w-28', 'w-44', 'w-32']
// the component columns while their headings are still loading (a typical breakup has about six)
export const COMPONENT_COLUMNS = 6

// Loading placeholder for the Salaries page's list rows (SalaryList), drawn inside the real table under its real
// headings: per row the name and code, the placement, the salary's start, its structure, the three amounts and the
// component columns.
// Rows are as tall as the loaded ones (two lines in the first columns).
export function SalaryListRowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <TableRow key={r} role="status" aria-label={r === 0 ? 'Loading salaries' : undefined}>
          <TableCell className="sticky left-0 z-10 bg-card py-1.5">
            <Skeleton className={cn('h-3.5 rounded-full', NAME[r % NAME.length])} />
            <Skeleton className="mt-1.5 h-3 w-24 rounded-full" />
          </TableCell>
          <TableCell className="py-1.5">
            <Skeleton className={cn('h-3 rounded-full', PLACE[r % PLACE.length])} />
            <Skeleton className="mt-1.5 h-3 w-20 rounded-full" />
          </TableCell>
          <TableCell className="py-1.5">
            <Skeleton className="h-3 w-20 rounded-full" />
            <Skeleton className="mt-1.5 h-3 w-14 rounded-full" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-3 w-28 rounded-full" />
          </TableCell>
          {Array.from({ length: 3 + COMPONENT_COLUMNS + 1 }, (_, c) => (
            <TableCell key={c}>
              <Skeleton className={cn('ml-auto h-3 rounded-full', c === 0 ? 'w-20' : 'w-16')} />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  )
}
