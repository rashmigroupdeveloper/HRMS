import { Skeleton } from '@/components/ui/skeleton'
import { MY_LOAN_FACTS } from '@/pages/loans/loan-labels'

// Loading placeholder for one's own loans (self-service), drawn like the real cards: a title bar, the status pill and the
// four real fact labels with value bars
export function MyLoansSkeleton({ cards = 2, label = 'Loading' }: { cards?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-3 lg:grid-cols-2">
      {Array.from({ length: cards }, (_, i) => (
        <section key={i} className="space-y-3 rounded-2xl bg-card p-4 shadow-card">
          <div className="flex items-center justify-between gap-2"><Skeleton className="h-5 w-40" /><Skeleton className="h-6 w-28 rounded-full" /></div>
          <p className="flex h-4 items-center"><Skeleton className="h-3 w-56" /></p>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            {MY_LOAN_FACTS.map((l) => (
              <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></dd></div>
            ))}
          </dl>
          <Skeleton className="h-8 w-28 rounded-full" />
        </section>
      ))}
    </div>
  )
}
