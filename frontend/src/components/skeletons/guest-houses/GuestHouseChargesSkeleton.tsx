import { Skeleton } from '@/components/ui/skeleton'

export function GuestHouseChargesSkeleton() {
  return (
    <div role="status" aria-label="Loading guest-house charges" className="home-panel divide-y">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="grid gap-3 px-4 py-3 sm:grid-cols-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-5 w-24" />
        </div>
      ))}
    </div>
  )
}
