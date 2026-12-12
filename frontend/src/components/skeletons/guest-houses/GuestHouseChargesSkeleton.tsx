import { Skeleton } from '@/components/ui/skeleton'

export function GuestHouseChargesSkeleton() {
  return (
    <div role="status" aria-label="Loading guest-house charges" className="home-panel divide-y">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="grid gap-2 px-4 py-3 sm:grid-cols-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_15rem] md:items-center">
          <div className="space-y-1"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-44 max-w-full" /></div>
          <div className="space-y-1"><Skeleton className="h-4 w-24" /><Skeleton className="h-3 w-40 max-w-full" /></div>
          <div className="flex items-center gap-2 sm:block sm:space-y-1"><Skeleton className="h-4 w-16" /><Skeleton className="h-5 w-20 rounded-full" /></div>
          <div className="flex flex-wrap items-center gap-1 md:justify-end"><Skeleton className="h-8 w-14 rounded-full" /><Skeleton className="h-8 w-14 rounded-full" /><Skeleton className="h-8 w-28 rounded-full" /></div>
        </div>
      ))}
    </div>
  )
}
