import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { INPUT_COLUMNS, INPUT_WIDTHS, INPUT_WIDTHS_CLOSED } from '@/pages/payroll/components/payroll-labels'

// The inputs of a run while they load - same cards (phone), columns and row height as RunInputs (change both together).
// `open`: the inputs can be changed - a column for the buttons
export function RunInputsSkeleton({ open, label = 'Loading inputs' }: { open: boolean; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      <ul className="divide-y divide-foreground/8 md:hidden">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="space-y-2 py-3">
            <span className="flex items-center justify-between gap-3"><Skeleton className="h-4 w-36" /><Skeleton className="h-4 w-20" /></span>
            <Skeleton className="block h-3 w-48 max-w-full" />
            <Skeleton className="block h-4 w-60 max-w-full" />
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <Table className="min-w-[760px] table-fixed text-[13px]">
          <TableHeader>
            <TableRow>{INPUT_COLUMNS.slice(0, open ? 6 : 5).map((h, i) => <TableHead key={`${h}-${i}`} style={{ width: (open ? INPUT_WIDTHS : INPUT_WIDTHS_CLOSED)[i] }} className={cn(i === 2 && 'text-right')}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} className="[&>td]:align-top">
                <TableCell><Skeleton className="block h-4 w-36 max-w-full" /><Skeleton className="mt-1.5 block h-3 w-20" /></TableCell>
                <TableCell><Skeleton className="block h-4 w-24 max-w-full" /><Skeleton className="mt-1.5 block h-3 w-14" /></TableCell>
                <TableCell><Skeleton className="ml-auto block h-4 w-16" /></TableCell>
                <TableCell><Skeleton className="block h-4 w-44 max-w-full" /></TableCell>
                <TableCell><Skeleton className="block h-3 w-28 max-w-full" /></TableCell>
                {open && <TableCell />}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
