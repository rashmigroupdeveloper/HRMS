import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

export function PlantReportSkeleton({ isPayroll, label = 'Loading plant headcount and salary report' }: { isPayroll: boolean; label?: string }) {
  const columns = ['Plant', 'Billing company mix', 'Headcount', ...(isPayroll
    ? ['Paid days', 'Earned gross', 'Deductions', 'Net pay', 'Total cost']
    : ['With salary', 'Monthly gross', 'Annual CTC'])]
  return (
    <div role="status" aria-label={label} className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5">
          <Skeleton className="h-3.5 w-24 bg-hero-foreground/15" />
          <Skeleton className="mt-3 h-8 w-36 max-w-full bg-hero-foreground/15" />
          <Skeleton className="mt-2.5 h-3 w-32 max-w-full bg-hero-foreground/10" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="surface-card p-4 shadow-card sm:p-5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-3 h-8 w-28" />
            <Skeleton className="mt-2.5 h-3 w-32 max-w-full" />
          </div>
        ))}
      </div>

      <section className="space-y-3 surface-card p-4 shadow-card sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="space-y-2.5 md:hidden">
          {[0, 1].map(i => (
            <div key={i} className="space-y-3 rounded-2xl bg-surface-2/60 p-3.5">
              <div className="flex justify-between"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-5 w-10" /></div>
              <Skeleton className="h-5 w-24 rounded-full" />
              <div className="grid grid-cols-2 gap-3"><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
            </div>
          ))}
        </div>
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((h, i) => <TableHead key={h} className={i >= 2 ? 'text-right' : undefined}>{h}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[0, 1, 2, 3, 4].map(r => (
                <TableRow key={r}>
                  {columns.map((h, i) => (
                    <TableCell key={h}>
                      <Skeleton className={i < 2 ? 'h-5 w-24' : 'ml-auto h-4 w-14'} />
                      {i === 0 && <Skeleton className="mt-1.5 h-3 w-20" />}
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
