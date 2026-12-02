import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

export function PlantReportSkeleton({ label = 'Loading plant headcount and salary report' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5">
          <Skeleton className="h-3.5 w-24 bg-hero-foreground/15" />
          <Skeleton className="mt-3 h-8 w-36 bg-hero-foreground/15" />
          <Skeleton className="mt-2.5 h-3 w-32 bg-hero-foreground/10" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-3xl bg-card p-4 shadow-card sm:p-5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-3 h-8 w-28" />
            <Skeleton className="mt-2.5 h-3 w-32" />
          </div>
        ))}
      </div>

      <section className="space-y-3 rounded-3xl bg-card p-4 shadow-card sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {['Plant', 'Billing mix', 'Headcount', 'Gross', 'Net / CTC'].map((h, i) => (
                  <TableHead key={h} className={i >= 2 ? 'text-right' : undefined}>
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[0, 1, 2, 3, 4].map((r) => (
                <TableRow key={r}>
                  <TableCell>
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="mt-1.5 h-3 w-20" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-24 rounded-full" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto h-4 w-10" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto h-4 w-24" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto h-4 w-24" />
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
