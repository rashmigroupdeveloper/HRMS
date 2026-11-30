import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PROBATION_COLUMNS } from '@/pages/employees/components/probation-labels'
import { ProbationReportSummary } from '@/pages/employees/components/ProbationReportSummary'

// Loading placeholder matching ProbationReportView's summary strip and table columns (change both together).
export function ProbationReportSkeleton({ windowDays = 30 }: { windowDays?: number }) {
  return (
    <div role="status" aria-label="Loading probation report" className="space-y-3">
      <ProbationReportSummary windowDays={windowDays} />
      <p className="text-xs text-muted-foreground">Counts cover all working employees matching your placement and classification filters.</p>
      <div className="overflow-x-auto">
        <Table className="max-md:[&_th]:px-1.5 max-md:[&_td]:px-1.5">
          <TableHeader>
            <TableRow>
              {PROBATION_COLUMNS.map((c) => (
                <TableHead key={c.label} className={c.className}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} className="h-20">
                {PROBATION_COLUMNS.map((c, colIdx) => (
                  <TableCell key={c.label} className={c.className}>
                    <Skeleton className={colIdx === PROBATION_COLUMNS.length - 1 ? 'ml-auto h-5 w-16 rounded-full md:w-20' : 'h-4 w-20 max-w-full rounded md:w-28'} />
                    {colIdx < PROBATION_COLUMNS.length - 1 && <Skeleton className="mt-2 h-3 w-14 max-w-full rounded md:w-20" />}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
