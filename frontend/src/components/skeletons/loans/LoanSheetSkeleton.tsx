import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ITEM_HEADS, ITEM_WIDTHS, RESULT_TILES } from '@/pages/loans/components/loan-sheet-labels'

// The "Bring loans over from a sheet" drawer while it checks the rows: the real tile labels and table headings (shared
// with the drawer), only the values as bars. (While it reads the sheet's columns: skeletons/common/SheetColumnsSkeleton.)
export function LoanSheetSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
        {RESULT_TILES.map((tile) => (
          <div key={tile} className="rounded-2xl bg-surface-2/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{tile}</dt>
            <dd className="mt-1"><Skeleton className="h-7 w-12 rounded" /></dd>
          </div>
        ))}
      </dl>
      <div className="rounded-2xl bg-surface-2/60 px-4 py-3">
        <Skeleton className="h-4 w-4/5 rounded" />
        <Skeleton className="mt-1.5 h-4 w-3/5 rounded" />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
        <Table className="min-w-[760px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2">
            <TableRow>{ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-28 rounded" /><Skeleton className="mt-1.5 h-3 w-16 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-20 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${60 + ((i * 13) % 30)}%` }} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
