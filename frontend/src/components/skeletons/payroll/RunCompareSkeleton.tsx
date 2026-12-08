import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { COMPARE_TILES, MEASURE_HEADS, MEASURE_WIDTHS, PEOPLE_HEADS, PEOPLE_WIDTHS } from '@/pages/payroll/components/compare-labels'

// The result of a register comparison while it is worked out (the pay run's Compare tab): the real tile labels and table
// headings (shared with the tab), only the figures as bars - the same least widths as the real tables.
export function RunCompareSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {COMPARE_TILES.map((tile) => (
          <div key={tile} className="min-w-0 rounded-2xl bg-surface-2/60 px-3 py-2">
            <dt className="truncate text-xs text-muted-foreground">{tile}</dt>
            <dd className="mt-1"><Skeleton className="h-7 w-10 rounded" /></dd>
          </div>
        ))}
      </dl>
      <div className="overflow-x-auto rounded-2xl border border-border/80">
        <Table className="min-w-[560px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2/50">
            <TableRow>{MEASURE_HEADS.map((h, i) => <TableHead key={h} style={{ width: MEASURE_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} className="h-10">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${45 + ((i * 19) % 40)}%` }} /></TableCell>
                {[0, 1, 2].map((n) => <TableCell key={n} className="px-3 py-1.5"><Skeleton className="h-4 w-20 rounded" /></TableCell>)}
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-8 rounded" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border/80">
        <Table className="min-w-[640px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2/50">
            <TableRow>{PEOPLE_HEADS.map((h, i) => <TableHead key={h} style={{ width: PEOPLE_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-28 rounded" /><Skeleton className="mt-1.5 h-3 w-16 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${55 + ((i * 13) % 35)}%` }} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
