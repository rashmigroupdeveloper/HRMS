import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { OUTSIDE_COLUMNS, OUTSIDE_WIDTHS } from '@/pages/payroll/components/outside-labels'

const NAMES = ['w-28', 'w-36', 'w-24', 'w-32']

// Loading placeholder for "Paid outside HRMS": the real headings, rows of bars shaped like the real rows (the name over the
// code, company, months, reason, what is open, the button) - change both together
export function PaidOutsideSkeleton({ rows = 5, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto">
      <Table aria-label="Paid outside HRMS" className="min-w-[860px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{OUTSIDE_COLUMNS.map((h, i) => <TableHead key={h || 'actions'} style={{ width: OUTSIDE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r}>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className={`h-3.5 ${NAMES[r % 4]}`} /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-10" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-16" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-16" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-32 max-w-full" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-3.5 w-24 max-w-full" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="ml-auto size-8 rounded-full" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
