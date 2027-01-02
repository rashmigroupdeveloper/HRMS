import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { COMPARE_TILES, KEPT_FACT_LABELS, KEPT_FILTERS, KEPT_HEADS, KEPT_TITLE, KEPT_WIDTHS, isKeptAmount } from '@/pages/payroll/components/compare-labels'
import { RunPanel, RunTiles } from '@/pages/payroll/components/RunPanel'

// The kept comparison of a pay run while it loads (the Compare tab): the real title, fact labels, tile labels, filter
// names and table headings (shared with the panel), only the values as bars - the same least widths as the real table.
export function RunCompareKeptSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
    <RunPanel
      title={KEPT_TITLE}
      state={<Skeleton className="ml-1 h-6 w-40 rounded-full" />}
      actions={<><Skeleton className="h-9 w-32 rounded-full" /><Skeleton className="h-9 w-40 rounded-full" /></>}
    >
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {KEPT_FACT_LABELS.map((fact, i) => (
          <div key={fact} className="flex min-w-0 items-center gap-1.5">
            <dt className="text-muted-foreground">{fact}</dt>
            <dd><Skeleton className="h-4 rounded" style={{ width: [176, 208, 56][i] }} /></dd>
          </div>
        ))}
      </dl>
      <RunTiles tiles={COMPARE_TILES.map((tile) => ({ label: tile, value: <Skeleton className="inline-block h-6 w-10 align-middle" /> }))} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-1 rounded-full bg-surface-2/60 p-1 text-xs text-muted-foreground">
          {Object.values(KEPT_FILTERS).map((name) => <span key={name} className="px-3 py-1">{name}</span>)}
        </div>
        <Skeleton className="h-9 w-44 rounded-full" />
      </div>
      <div>
        <Table className="run-stack table-fixed text-[13px] sm:min-w-[760px]">
          <TableHeader>
            <TableRow>
              <TableHead style={{ width: 36 }} />
              {KEPT_HEADS.map((h, i) => <TableHead key={h} style={{ width: KEPT_WIDTHS[i] }} className={isKeptAmount(i) ? 'text-right' : undefined}>{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 6 }, (_, i) => (
              <TableRow key={i} className="h-[54px]">
                <TableCell data-corner><Skeleton className="size-4 rounded" /></TableCell>
                {/* the name over the employee code, as the real row */}
                <TableCell className="space-y-1.5">
                  <Skeleton className="h-4 rounded" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
                  <Skeleton className="h-3 w-20 rounded" />
                </TableCell>
                <TableCell data-label={KEPT_HEADS[1]}><Skeleton className="h-4 rounded" style={{ width: `${50 + ((i * 23) % 40)}%` }} /></TableCell>
                {[0, 1, 2].map((n) => <TableCell key={n} data-label={KEPT_HEADS[n + 2]}><Skeleton className="ml-auto h-4 w-16 rounded" /></TableCell>)}
                <TableCell data-label={KEPT_HEADS[5]} className="space-y-1.5">
                  <Skeleton className="h-3.5 rounded" style={{ width: `${55 + ((i * 29) % 40)}%` }} />
                  <Skeleton className="h-3 w-32 rounded" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </RunPanel>
    </div>
  )
}
