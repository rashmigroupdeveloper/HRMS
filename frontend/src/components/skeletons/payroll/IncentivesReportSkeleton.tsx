import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const columns = ['Employee', 'Designation', 'Company', 'Status', 'Perf. pay / yr', 'Bonus / mo', 'Allowances / mo']

export function IncentivesReportSkeleton() {
  return (
    <div role="status" aria-label="Loading incentives and performance pay" className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((tile) => (
          <div key={tile} className={tile === 0 ? 'rounded-3xl bg-hero p-4 shadow-card' : 'surface-card p-4'}>
            <Skeleton className="h-3.5 w-20 max-w-full" />
            <Skeleton className="mt-3 h-8 w-16 max-w-full" />
            <Skeleton className="mt-2 h-3 w-24 max-w-full" />
          </div>
        ))}
      </div>
      <section className="surface-card space-y-3 p-4 sm:p-5">
        <Skeleton className="h-5 w-52 max-w-full" />
        <ul className="space-y-2.5 md:hidden">
          {[0, 1, 2, 3].map((row) => (
            <li key={row} className="space-y-2 rounded-2xl bg-surface-2/60 p-3.5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-3 h-4 w-20" />
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((column, i) => <TableHead key={column} className={i >= 4 ? 'text-right' : undefined}>{column}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[0, 1, 2, 3, 4, 5].map((row) => (
                <TableRow key={row}>
                  {columns.map((column, i) => (
                    <TableCell key={column}>
                      <Skeleton className={i >= 4 ? 'ml-auto h-4 w-20' : 'h-4 w-24'} />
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
