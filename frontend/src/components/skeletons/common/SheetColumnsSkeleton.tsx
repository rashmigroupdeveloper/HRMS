import { SHEET_COLUMN_HEADS, SHEET_COLUMN_WIDTHS } from '@/lib/sheet-columns'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

// The columns of an uploaded sheet while it is read (SheetColumns - the opening salaries, the register comparison): the
// real headings, each column's name, count and choice as bars. The same least width as the real table, so on a phone it
// scrolls sideways and the headings never overlap.
export function SheetColumnsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
      <Table className="min-w-[520px] table-fixed text-[13px]">
        <TableHeader className="bg-surface-2/50">
          <TableRow>{SHEET_COLUMN_HEADS.map((h, i) => <TableHead key={h} style={{ width: SHEET_COLUMN_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: 8 }, (_, i) => (
            <TableRow key={i} className="h-11">
              <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${48 + ((i * 17) % 40)}%` }} /></TableCell>
              <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-10 rounded" /></TableCell>
              <TableCell className="px-3 py-1.5"><Skeleton className="h-8 w-full rounded-lg" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
