import { Skeleton } from '@/components/ui/skeleton'

// A candidate's salary revision while it loads - the layout of CandidateSalaryRevision (change both together)
export function SalaryRevisionSkeleton({ label = 'Loading the salary revision' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3 text-sm">
      <div className="flex h-4 items-center"><Skeleton className="h-3 w-48 rounded-full" /></div>
      <div className="border-l-2 border-gold pl-3">
        <p className="text-xs text-muted-foreground">Reason</p>
        <div className="flex h-5 items-center"><Skeleton className="h-3.5 w-3/4 rounded-full" /></div>
      </div>
      {[0, 1].map((stage) => (
        <section key={stage} className="space-y-2 rounded-2xl border p-3">
          <div className="flex h-4 items-center"><Skeleton className="h-3 w-32 rounded-full" /></div>
          <div className="flex h-6 items-center gap-3">
            <span className="text-xs text-muted-foreground">Fixed CTC / year</span>
            <Skeleton className="h-4 w-40 rounded-full" />
          </div>
          {[0, 1, 2, 3].map((line) => (
            <div key={line} className="flex h-6 items-center justify-between border-t border-dashed">
              <Skeleton className="h-3 w-24 rounded-full" />
              <Skeleton className="h-3 w-32 rounded-full" />
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
