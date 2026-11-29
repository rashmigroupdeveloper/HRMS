import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ARREAR_COLUMNS, ARREAR_WIDTHS } from '@/pages/payroll/components/payroll-labels'

const NAME = ['w-28', 'w-36', 'w-24']

// Loading placeholder for a run's arrears (the Arrears tab), drawn like the real table: the real headings and rows of bars
// (the employee on the first row of each person, the month, the component, three amounts) - the card's heading and note
// stay real above it
export function RunArrearsSkeleton({ rows = 6, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto">
      <Table aria-label="Arrears" className="min-w-[720px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{ARREAR_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: ARREAR_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r}>
              <TableCell className="px-2 py-1.5">{r % 3 === 0 && <><p className="flex h-5 items-center"><Skeleton className={`h-3.5 ${NAME[(r / 3) % 3]}`} /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-16" /></p></>}</TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-24" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-14" /></p></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
