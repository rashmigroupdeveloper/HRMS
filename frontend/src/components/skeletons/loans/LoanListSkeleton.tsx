import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LOAN_COLUMNS, LOAN_WIDTHS } from '@/pages/loans/loan-labels'

const NAME = ['w-32', 'w-24', 'w-36', 'w-28']

// Loading placeholder for the loans list (role portal), drawn like the real table: the real headings and rows of bars
export function LoanListSkeleton({ rows = 8, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto">
      <Table aria-label="Loans" className="min-w-[760px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{LOAN_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: LOAN_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r}>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className={`h-3.5 ${NAME[r % 4]}`} /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-20" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-28" /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-24" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-14" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
