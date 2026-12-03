import { ReportSummary } from '@/pages/attendance/components/ReportSummary'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { REPORT_COLUMNS } from '@/pages/attendance/components/report-labels'

export function AttendanceReportsSkeleton({ label = 'Loading attendance report' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <ReportSummary loading />
      <section className="crextio-glass overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Attendance register</h2>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <p className="text-xs text-muted-foreground">Inspect stored raw punches or jump to an employee’s full month calendar</p>
        </div>
        <div className="overflow-x-auto">
          <Table className="max-md:table-fixed">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {REPORT_COLUMNS.map((c) => (
                  <TableHead key={c.label} className={c.className}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 8 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell className="py-3 pl-4 sm:pl-5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="hidden size-8 shrink-0 rounded-full sm:block" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-36 rounded-full" />
                        <Skeleton className="h-3 w-44 rounded-full" />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-3">
                    <Skeleton className="h-6 w-20 rounded-full" />
                  </TableCell>
                  <TableCell className="hidden py-3 md:table-cell">
                    <div className="space-y-1.5">
                      <Skeleton className="h-3 w-28 rounded-full" />
                      <Skeleton className="h-1.5 w-36 rounded-full" />
                    </div>
                  </TableCell>
                  <TableCell className="hidden py-3 sm:table-cell">
                    <Skeleton className="ml-auto h-3.5 w-12 rounded-full" />
                    <Skeleton className="mt-1 ml-auto h-3 w-16 rounded-full" />
                  </TableCell>
                  <TableCell className="hidden py-3 lg:table-cell">
                    <Skeleton className="ml-auto h-3.5 w-12 rounded-full" />
                    <Skeleton className="mt-1 ml-auto h-3 w-20 rounded-full" />
                  </TableCell>
                  <TableCell className="py-3 pr-4 sm:pr-5">
                    <Skeleton className="ml-auto h-8 w-16 rounded-full" />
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

export function RawPunchesSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading raw punches" className="space-y-3">
      <div className="text-xs text-muted-foreground">
        <Skeleton className="inline-block h-3 w-4 rounded" /> stored punches · displayed in the employee’s work-location time zone
      </div>
      <ol className="space-y-2.5">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="space-y-2 rounded-2xl border border-border/70 bg-surface-2/45 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-4 w-40 rounded-full" />
              </div>
              <Skeleton className="h-5 w-14 rounded-full" />
            </div>
            <Skeleton className="h-3 w-52 max-w-full rounded-full" />
            <Skeleton className="h-3 w-64 max-w-full rounded-full" />
          </li>
        ))}
      </ol>
    </div>
  )
}
