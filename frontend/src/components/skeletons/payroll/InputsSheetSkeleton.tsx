import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { INPUTS_SHEET_ITEM_HEADS, INPUTS_SHEET_ITEM_WIDTHS, INPUTS_SHEET_TILES, TOTALS_CAPTION, TOTAL_HEADS, TOTAL_WIDTHS } from '@/pages/payroll/components/inputs-sheet-labels'

// The "monthly inputs from a sheet" drawer while it checks the rows: the real tile labels and table headings (shared
// with the drawer), only the values as bars. (While it reads the sheet's columns: skeletons/common/SheetColumnsSkeleton.)
export function InputsSheetSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-5">
        {INPUTS_SHEET_TILES.map((tile) => (
          <div key={tile} className="rounded-2xl bg-surface-2/60 px-3 py-2 last:col-span-2 sm:last:col-span-1">
            <dt className="text-xs text-muted-foreground">{tile}</dt>
            <dd className="mt-1"><Skeleton className="h-7 w-12 rounded" /></dd>
          </div>
        ))}
      </dl>
      <Skeleton className="h-14 w-full rounded-2xl" />
      <p className="text-xs text-muted-foreground">{TOTALS_CAPTION}</p>
      <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
        <Table className="min-w-[420px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2/50">
            <TableRow>{TOTAL_HEADS.map((h, i) => <TableHead key={h} style={{ width: TOTAL_WIDTHS[i] }} className={i > 0 ? 'h-8 px-3 text-right text-xs' : 'h-8 px-3 text-xs'}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 2 }, (_, i) => (
              <TableRow key={i} className="h-11">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-32 rounded" /><Skeleton className="mt-1.5 h-3 w-14 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="ml-auto h-4 w-8 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="ml-auto h-4 w-20 rounded" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
        <Table className="min-w-[720px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2">
            <TableRow>{INPUTS_SHEET_ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: INPUTS_SHEET_ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-28 rounded" /><Skeleton className="mt-1.5 h-3 w-16 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-5 w-28 rounded-full" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${60 + ((i * 13) % 30)}%` }} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
