import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

export function DayBoardSkeleton({ rows = 8, label }: { rows?: number; label?: string }) {
  return (
    <div role={label ? 'status' : undefined} aria-label={label} className="space-y-4">
      <div className="daily-summary">
        <Skeleton className="h-32 rounded-3xl max-md:h-20" />
        <Skeleton className="h-32 rounded-3xl max-md:h-40" />
      </div>
      <section className="crextio-glass overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Employees</h2>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">

            Select any person to open their month calendar
          </p>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4 sm:pl-5">Employee</TableHead>
                <TableHead className="hidden min-w-52 md:table-cell">Shift &amp; punch timeline</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Worked</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Late / Early</TableHead>
                <TableHead className="pr-4 text-right sm:pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: rows }, (_, i) => (
                <TableRow key={i}>
                  <TableCell className="py-3 pl-4 sm:pl-5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-9 shrink-0 rounded-full" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-36 rounded-full" />
                        <Skeleton className="h-3 w-44 rounded-full" />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden py-3 md:table-cell">
                    <div className="space-y-1.5">
                      <Skeleton className="h-3 w-28 rounded-full" />
                      <Skeleton className="h-1.5 w-36 rounded-full" />
                    </div>
                  </TableCell>
                  <TableCell className="hidden py-3 sm:table-cell">
                    <Skeleton className="ml-auto h-3.5 w-12 rounded-full" />
                  </TableCell>
                  <TableCell className="hidden py-3 lg:table-cell">
                    <Skeleton className="ml-auto h-3.5 w-10 rounded-full" />
                  </TableCell>
                  <TableCell className="py-3 pr-4 sm:pr-5">
                    <Skeleton className="ml-auto h-6 w-20 rounded-full" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}
