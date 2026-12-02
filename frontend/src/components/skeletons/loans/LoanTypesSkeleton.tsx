import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TYPE_COLUMNS, TYPE_WIDTHS } from '@/pages/loans/loan-labels'

// Loading placeholder for the loan types (role portal), drawn like the real table: the real headings and rows of bars
export function LoanTypesSkeleton({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto">
      <Table aria-label="Loan types" className="min-w-[860px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{TYPE_COLUMNS.map((h, i) => <TableHead key={i} style={{ width: TYPE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r}>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-32" /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-40" /></p></TableCell>
              {[10, 14, 8, 6, 12, 24].map((w, i) => <TableCell key={i} className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5" style={{ width: `${w * 4}px` }} /></p></TableCell>)}
              <TableCell className="px-2 py-1.5" />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
