import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CHECK_COLUMNS, CHECK_WIDTHS_OPEN } from '@/pages/payroll/components/payroll-labels'

// Phone warning cards and desktop table match RunChecks as it opens, on those to acknowledge (change both together).
export function RunChecksSkeleton({ label = 'Loading checks' }: { label?: string }) {
  return (
    <div role="status" aria-label={label}>
      <div className="space-y-2 sm:hidden">
        <div className="flex min-h-11 items-center gap-3 text-sm"><Skeleton className="size-4 rounded" />Pick every warning shown</div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="border-t border-foreground/8 pt-3 pb-2">
            <Skeleton className="h-4 w-44" />
            <div className="flex items-start gap-1">
              <div className="-ml-2.5 flex size-11 shrink-0 items-center justify-center"><Skeleton className="size-4 rounded" /></div>
              <div className="space-y-1.5 pt-3"><Skeleton className="block h-3.5 w-36" /><Skeleton className="block h-3 w-52" /></div>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden sm:block">
      <Table className="min-w-[720px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{CHECK_COLUMNS.slice(0, 3).map((h, i) => <TableHead key={`${h}-${i}`} style={{ width: CHECK_WIDTHS_OPEN[i] }}>{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: 6 }, (_, i) => (
            <TableRow key={i}>
              <TableCell className="align-top"><Skeleton className="size-4 rounded" /></TableCell>
              <TableCell className="align-top"><Skeleton className="block h-4 w-36 max-w-full" /><Skeleton className="mt-1.5 block h-3 w-20" /></TableCell>
              <TableCell className="align-top"><Skeleton className="block h-4 w-32" /><Skeleton className="mt-1.5 block h-3 w-52 max-w-full" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
    </div>
  )
}
