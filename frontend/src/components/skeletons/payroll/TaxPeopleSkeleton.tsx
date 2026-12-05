import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TAX_PEOPLE_COLUMNS, TAX_PEOPLE_WIDTHS } from '@/pages/payroll/components/tax-labels'

const NAME = ['w-36', 'w-28', 'w-40', 'w-32']

// Loading placeholder for the people of Payroll › Income tax, drawn like the real table: the real headings, and for each
// row the name over the code, the regime pill, and bars for the claims, the rent and the last change
export function TaxPeopleSkeleton({ rows = 10, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto">
      <Table className="min-w-[720px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{TAX_PEOPLE_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: TAX_PEOPLE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r}>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className={`h-3.5 ${NAME[r % 4]}`} /></p><p className="flex h-4 items-center"><Skeleton className="h-3 w-20" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-[22px] w-24 rounded-full" /></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-20" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
              <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-20" /></p></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
