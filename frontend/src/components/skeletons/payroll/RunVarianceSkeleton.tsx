import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { VARIANCE_COLUMNS, VARIANCE_SUMMARY_LABELS, VARIANCE_WIDTHS } from '@/pages/payroll/components/payroll-labels'
import { RunTiles } from '@/pages/payroll/components/RunPanel'

// Loading placeholder for the run's Variance tab - keeps static headings and summary labels aligned with RunVariance.
export function RunVarianceSkeleton({ rows = 6, label = 'Loading variance report' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <RunTiles tiles={VARIANCE_SUMMARY_LABELS.map((label) => ({ label, value: <Skeleton className="inline-block h-6 w-24 max-w-full align-middle" />, note: <Skeleton className="inline-block h-3 w-32 max-w-full align-middle" /> }))} />
      <ul className="divide-y divide-foreground/8 md:hidden">
        {Array.from({ length: 4 }, (_, r) => (
          <li key={r} className="space-y-2 py-3">
            <div className="flex items-start justify-between gap-3">
              <div><Skeleton className="h-4 w-32" /><Skeleton className="mt-1.5 h-3 w-24" /></div>
              <div><Skeleton className="ml-auto h-4 w-20" /><Skeleton className="mt-1.5 h-3 w-28" /></div>
            </div>
            <div className="flex items-center gap-2"><Skeleton className="h-6 w-24 rounded-full" /><Skeleton className="h-3 w-28" /></div>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <Table aria-label="Payroll variance" className="min-w-[760px] table-fixed text-[13px]">
          <TableHeader>
            <TableRow>
              {VARIANCE_COLUMNS.map((h, i) => (
                <TableHead
                  key={h}
                  style={{ width: VARIANCE_WIDTHS[i] }}
                  className={i >= 3 ? 'text-right' : undefined}
                >
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rows }, (_, r) => (
              <TableRow key={r}>
                <TableCell>
                  <Skeleton className="h-4 w-32 max-w-full rounded" />
                  <Skeleton className="mt-1.5 h-3 w-24 max-w-full rounded" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-6 w-24 rounded-full" />
                  <Skeleton className="mt-1.5 h-3 w-32 max-w-full rounded" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-20 rounded" />
                  <Skeleton className="mt-1.5 h-3 w-14 rounded" />
                </TableCell>
                <TableCell className="text-right">
                  <Skeleton className="ml-auto h-4 w-20 rounded" />
                  <Skeleton className="mt-1.5 ml-auto h-3 w-24 rounded" />
                </TableCell>
                <TableCell className="text-right">
                  <Skeleton className="ml-auto h-4 w-16 rounded" />
                  <Skeleton className="mt-1.5 ml-auto h-3 w-20 rounded" />
                </TableCell>
                <TableCell className="text-right">
                  <Skeleton className="ml-auto h-4 w-20 rounded" />
                  <Skeleton className="mt-1.5 ml-auto h-3 w-24 rounded" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
