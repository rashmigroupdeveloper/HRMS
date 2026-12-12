import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FOLLOWUP_COLUMNS } from '@/pages/payroll/components/readiness-labels'

// Mirrors PayrollReadinessPage 1:1 while the audit loads.
export function PayrollReadinessSkeleton({ label = 'Checking payroll readiness' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="surface-card space-y-2 p-4 shadow-card">
            <Skeleton className="h-3.5 w-28 rounded" />
            <Skeleton className="h-8 w-16 rounded" />
            <Skeleton className="h-3 w-24 rounded" />
          </div>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="surface-card space-y-2.5 p-4 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-44 rounded" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="h-3.5 w-full rounded" />
            <Skeleton className="h-3.5 w-2/3 rounded" />
          </div>
        ))}
      </div>
      <div className="surface-card overflow-x-auto shadow-card">
        <Table className="min-w-[820px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2/50">
            <TableRow>
              {FOLLOWUP_COLUMNS.map((c) => (
                <TableHead key={c.label} style={{ width: c.width }} className="h-9 px-3 text-xs">{c.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell className="px-3 py-2"><Skeleton className="h-4 w-32 rounded" /><Skeleton className="mt-1 h-3 w-20 rounded" /></TableCell>
                <TableCell className="px-3 py-2"><Skeleton className="h-4 w-28 rounded" /></TableCell>
                <TableCell className="px-3 py-2"><Skeleton className="h-4 w-24 rounded" /></TableCell>
                <TableCell className="px-3 py-2"><Skeleton className="h-5 w-28 rounded-full" /></TableCell>
                <TableCell className="px-3 py-2"><Skeleton className="h-4 w-44 rounded" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
