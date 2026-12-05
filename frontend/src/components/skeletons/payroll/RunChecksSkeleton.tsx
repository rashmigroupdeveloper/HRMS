import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CHECK_COLUMNS, CHECK_WIDTHS } from '@/pages/payroll/components/payroll-labels'

// Phone warning cards and desktop table match RunChecks (change both together).
export function RunChecksSkeleton({ label = 'Loading checks' }: { label?: string }) {
  return (
    <div role="status" aria-label={label}>
      <div className="space-y-2 sm:hidden">
        <div className="flex min-h-11 items-center gap-3 text-sm"><Skeleton className="size-4 rounded" />Pick every warning shown</div>
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-2 border-b border-border/60 py-3 first:pt-0">
          <div className="flex min-h-11 items-center gap-3"><div className="flex min-h-11 min-w-11 items-center justify-center"><Skeleton className="size-4 rounded" /></div><div><Skeleton className="h-5 w-36" /><Skeleton className="mt-1 h-4 w-20" /></div></div>
          <Skeleton className="h-5 w-32" /><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-4/5" />
          <div><p className="mb-1 text-xs text-muted-foreground">Acknowledgement</p><Skeleton className="h-5 w-20" /></div>
        </div>)}
      </div>
      <div className="hidden overflow-x-auto sm:block">
      <Table className="min-w-[720px] table-fixed text-[13px]">
        <TableHeader>
          <TableRow>{CHECK_COLUMNS.map((h, i) => <TableHead key={`${h}-${i}`} style={{ width: CHECK_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: 6 }, (_, i) => (
            <TableRow key={i}>
              <TableCell className="px-2 py-1.5"><Skeleton className="size-4 rounded" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-4 w-36" /><Skeleton className="mt-1 h-3 w-20" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-4 w-32" /><Skeleton className="mt-1 h-3 w-52 max-w-full" /></TableCell>
              <TableCell className="px-2 py-1.5"><Skeleton className="h-4 w-14" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
    </div>
  )
}
