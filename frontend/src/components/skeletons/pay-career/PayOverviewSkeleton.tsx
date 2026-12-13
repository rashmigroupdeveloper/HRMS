import { Skeleton } from '@/components/ui/skeleton'

// Match the private initial state. Do not suggest a number of pay components before disclosure.
export function PayOverviewSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="career-pair">
        <div className="pay-cover">
          <span className="text-sm">Annual compensation</span>
          <span className="pay-total" aria-hidden>••••••</span>
          <Skeleton className="h-4 w-28 rounded-full bg-white/10" />
        </div>
        <div className="career-identity surface-card">
          <Skeleton className="h-4 w-40 rounded-full" />
          <Skeleton className="h-8 w-2/3 rounded-full" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
      </div>
      <div className="career-pair">
        <Skeleton className="h-60 rounded-3xl" />
        <Skeleton className="h-44 rounded-3xl" />
      </div>
    </div>
  )
}
