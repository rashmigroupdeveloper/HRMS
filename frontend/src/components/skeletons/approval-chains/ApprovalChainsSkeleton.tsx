import { Skeleton } from '@/components/ui/skeleton'

// The kinds' cards of Approval rules while they load - the same card, row and step-pill markup as
// pages/approval-chains/components/ApprovalChains.tsx (change both together). The kinds' names come with the data.
export function ApprovalChainsSkeleton({ label = 'Loading approval rules' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      {Array.from({ length: 6 }, (_, card) => (
        <div key={card} className="surface-card px-4 pt-3 pb-1 shadow-card sm:px-5">
          <div className="flex items-center gap-x-3 pb-2">
            <Skeleton className="size-8 shrink-0 rounded-xl" />
            <Skeleton className="h-5 w-40" />
          </div>
          <div className="border-t border-dashed">
            <div className="grid items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[9.5rem_1fr_auto]">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-20" />
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-start">
                {Array.from({ length: 3 }, (_, step) => (
                  <Skeleton key={step} className="h-10 w-40 rounded-full" />
                ))}
              </div>
              <div className="flex items-center gap-2 sm:justify-end">
                <Skeleton className="h-8 w-28" />
                <Skeleton className="ml-auto h-8 w-24 rounded-full sm:ml-0" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
