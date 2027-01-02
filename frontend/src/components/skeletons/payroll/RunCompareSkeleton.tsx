import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { COMPARE_TILES, MEASURE_HEADS, MEASURE_WIDTHS, PEOPLE_HEADS, PEOPLE_WIDTHS } from '@/pages/payroll/components/compare-labels'
import { RunTiles } from '@/pages/payroll/components/RunPanel'

// The result of a register comparison while it is worked out (the pay run's Compare tab): the real tile labels and table
// headings (shared with the tab), only the figures as bars - the same least widths as the real tables.
export function RunCompareSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <RunTiles tiles={COMPARE_TILES.map((label) => ({ label, value: <Skeleton className="inline-block h-6 w-10 align-middle" /> }))} />
      <div>
        <Table className="run-stack table-fixed text-[13px] sm:min-w-[560px]">
          <TableHeader>
            <TableRow>{MEASURE_HEADS.map((h, i) => <TableHead key={h} style={{ width: MEASURE_WIDTHS[i] }} className={i > 0 ? 'text-right' : undefined}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} className="h-10">
                <TableCell><Skeleton className="h-4 rounded" style={{ width: `${45 + ((i * 19) % 40)}%` }} /></TableCell>
                {[0, 1, 2].map((n) => <TableCell key={n} data-label={MEASURE_HEADS[n + 1]}><Skeleton className="ml-auto h-4 w-20 rounded" /></TableCell>)}
                <TableCell data-label={MEASURE_HEADS[4]}><Skeleton className="ml-auto h-4 w-8 rounded" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">{['w-full sm:w-60', 'w-28', 'w-32'].map((w) => <Skeleton key={w} className={`h-9 rounded-full ${w}`} />)}</div>
      <div>
        <Table className="run-stack table-fixed text-[13px] sm:min-w-[640px]">
          <TableHeader>
            <TableRow>{PEOPLE_HEADS.map((h, i) => <TableHead key={h} style={{ width: PEOPLE_WIDTHS[i] }}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell data-label={PEOPLE_HEADS[0]}><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell><Skeleton className="h-4 w-28 rounded" /><Skeleton className="mt-1.5 h-3 w-16 rounded" /></TableCell>
                <TableCell data-corner><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell data-wide><Skeleton className="h-4 rounded" style={{ width: `${55 + ((i * 13) % 35)}%` }} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
