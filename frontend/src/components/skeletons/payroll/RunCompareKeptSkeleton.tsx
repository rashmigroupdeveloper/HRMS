import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { COMPARE_TILES, KEPT_FACT_LABELS, KEPT_FILTERS, KEPT_HEADS, KEPT_TITLE, KEPT_WIDTHS } from '@/pages/payroll/components/compare-labels'

// The kept comparison of a pay run while it loads (the Compare tab): the real title, fact labels, tile labels, filter
// names and table headings (shared with the panel), only the values as bars - the same least widths as the real table.
export function RunCompareKeptSkeleton({ label }: { label: string }) {
  return (
    <section role="status" aria-label={label} className="min-w-0 space-y-3 surface-card p-3 shadow-card sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-base font-medium">{KEPT_TITLE}</h2>
          <Skeleton className="h-6 w-40 rounded-full" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-28 rounded-full" />
          <Skeleton className="h-9 w-36 rounded-full" />
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {KEPT_FACT_LABELS.map((fact, i) => (
          <div key={fact} className="flex min-w-0 items-center gap-1.5">
            <dt className="text-muted-foreground">{fact}</dt>
            <dd><Skeleton className="h-4 rounded" style={{ width: [176, 208, 56][i] }} /></dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {COMPARE_TILES.map((tile) => (
          <div key={tile} className="min-w-0 rounded-2xl bg-surface-2/60 px-3 py-2">
            <dt className="truncate text-xs text-muted-foreground">{tile}</dt>
            <dd className="mt-1"><Skeleton className="h-7 w-10 rounded" /></dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-1 rounded-full bg-surface-2/60 p-1 text-xs text-muted-foreground">
          {Object.values(KEPT_FILTERS).map((name) => <span key={name} className="px-3 py-1">{name}</span>)}
        </div>
        <Skeleton className="h-9 w-44 rounded-lg" />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border/80">
        <Table className="min-w-[860px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2">
            <TableRow>
              <TableHead style={{ width: 36 }} className="h-8 px-2" />
              {KEPT_HEADS.map((h, i) => <TableHead key={h} style={{ width: KEPT_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 6 }, (_, i) => (
              <TableRow key={i} className="h-[62px]">
                <TableCell className="px-2 py-1.5"><Skeleton className="size-4 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-6 rounded" /></TableCell>
                {/* the name over the employee code, as the real row */}
                <TableCell className="space-y-1.5 px-3 py-1.5">
                  <Skeleton className="h-4 rounded" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
                  <Skeleton className="h-3 w-20 rounded" />
                </TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${50 + ((i * 23) % 40)}%` }} /></TableCell>
                {[0, 1, 2].map((n) => <TableCell key={n} className="px-3 py-1.5"><Skeleton className="h-4 w-16 rounded" /></TableCell>)}
                <TableCell className="space-y-1.5 px-3 py-1.5">
                  <Skeleton className="h-3.5 rounded" style={{ width: `${55 + ((i * 29) % 40)}%` }} />
                  <Skeleton className="h-3 w-32 rounded" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}
