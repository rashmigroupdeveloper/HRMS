import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PAYROLL_COLUMNS, SALARY_COLUMNS, type IncentiveSource } from '@/pages/payroll/components/incentives-labels'

export function IncentivesReportSkeleton({
  source = 'SALARY',
  label = 'Loading incentives and performance pay',
}: {
  source?: IncentiveSource
  label?: string
}) {
  const isSalary = source === 'SALARY'
  const columns = isSalary ? SALARY_COLUMNS : PAYROLL_COLUMNS

  return (
    <div role="status" aria-label={label} className="space-y-4">
      {isSalary ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
          <div className="col-span-2 rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5 lg:col-span-1">
            <Skeleton className="h-3.5 w-36 max-w-full bg-hero-foreground/15" />
            <Skeleton className="mt-3 h-10 w-20 max-w-full bg-hero-foreground/15" />
            <Skeleton className="mt-2.5 h-1.5 w-full rounded-full bg-hero-foreground/10" />
            <Skeleton className="mt-2.5 h-3 w-32 max-w-full bg-hero-foreground/10" />
          </div>
          {['Ever recipients', 'Active fixed bonus', 'Matching filter'].map((title) => (
            <div key={title} className="surface-card p-4 shadow-card sm:p-5">
              <p className="text-xs font-medium text-muted-foreground">{title}</p>
              <Skeleton className="mt-3 h-8 w-20 max-w-full" />
              <Skeleton className="mt-2.5 h-3 w-28 max-w-full" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5">
            <Skeleton className="h-3.5 w-32 bg-hero-foreground/15" />
            <Skeleton className="mt-3 h-9 w-20 bg-hero-foreground/15" />
            <Skeleton className="mt-2.5 h-3 w-28 bg-hero-foreground/10" />
          </div>
          {['Total entered amount', 'Pay runs on page'].map((title) => (
            <div key={title} className="surface-card p-4 shadow-card sm:p-5">
              <p className="text-xs font-medium text-muted-foreground">{title}</p>
              <Skeleton className="mt-3 h-8 w-28 max-w-full" />
              <Skeleton className="mt-2.5 h-3 w-24 max-w-full" />
            </div>
          ))}
        </div>
      )}

      <section className="surface-card space-y-3 p-4 shadow-card sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-medium">
            {isSalary ? 'Salary structure — variable components' : 'Monthly variable pay inputs'}
          </h2>
          <Skeleton className="h-3.5 w-28 max-w-full" />
        </div>

        <ul className="space-y-2.5 md:hidden">
          {[0, 1, 2, 3].map((row) => (
            <li key={row} className="space-y-2 rounded-2xl bg-surface-2/60 p-3.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-28" />
              <Skeleton className="mt-2 h-4 w-24" />
            </li>
          ))}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((column) => (
                  <TableHead key={column.label} className={column.numeric ? 'text-right' : undefined}>
                    {column.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[0, 1, 2, 3, 4, 5].map((row) => (
                <TableRow key={row}>
                  {columns.map((column) => (
                    <TableCell key={column.label}>
                      <Skeleton className={column.numeric ? 'ml-auto h-4 w-20' : 'h-4 w-28'} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}
