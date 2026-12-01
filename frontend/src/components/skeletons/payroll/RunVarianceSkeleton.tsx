import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { VARIANCE_COLUMNS, VARIANCE_SUMMARY_LABELS, VARIANCE_WIDTHS } from '@/pages/payroll/components/payroll-labels'

// Loading placeholder for the run's Variance tab - keeps static headings and summary labels aligned with RunVariance.
export function RunVarianceSkeleton({ rows = 6, label = 'Loading variance report' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 lg:grid-cols-4">
        {VARIANCE_SUMMARY_LABELS.map((title) => (
          <div key={title} className="rounded-2xl bg-surface-2/50 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{title}</dt>
            <dd className="mt-1 space-y-1">
              <Skeleton className="h-6 w-28 max-w-full rounded" />
              <Skeleton className="h-3 w-36 max-w-full rounded" />
            </dd>
          </div>
        ))}
      </dl>
      <div className="overflow-x-auto">
        <Table aria-label="Payroll variance" className="min-w-[920px] table-fixed text-[13px]">
          <TableHeader>
            <TableRow>
              {VARIANCE_COLUMNS.map((h, i) => (
                <TableHead
                  key={h}
                  style={{ width: VARIANCE_WIDTHS[i] }}
                  className={`h-8 px-2 text-xs ${i >= 3 && i <= 5 ? 'text-right' : ''}`}
                >
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rows }, (_, r) => (
              <TableRow key={r} className="h-14">
                <TableCell className="px-2 py-2">
                  <Skeleton className="h-4 w-32 max-w-full rounded" />
                  <Skeleton className="mt-1.5 h-3 w-24 max-w-full rounded" />
                </TableCell>
                <TableCell className="px-2 py-2">
                  <Skeleton className="h-5 w-20 rounded-full" />
                </TableCell>
                <TableCell className="px-2 py-2">
                  <Skeleton className="h-4 w-20 rounded" />
                  <Skeleton className="mt-1.5 h-3 w-14 rounded" />
                </TableCell>
                <TableCell className="px-2 py-2 text-right">
                  <Skeleton className="ml-auto h-4 w-20 rounded" />
                  <Skeleton className="mt-1.5 ml-auto h-3 w-24 rounded" />
                </TableCell>
                <TableCell className="px-2 py-2 text-right">
                  <Skeleton className="ml-auto h-4 w-16 rounded" />
                  <Skeleton className="mt-1.5 ml-auto h-3 w-20 rounded" />
                </TableCell>
                <TableCell className="px-2 py-2 text-right">
                  <Skeleton className="ml-auto h-4 w-20 rounded" />
                  <Skeleton className="mt-1.5 ml-auto h-3 w-24 rounded" />
                </TableCell>
                <TableCell className="px-2 py-2">
                  <Skeleton className="h-4 w-28 max-w-full rounded" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
