import { Skeleton } from '@/components/ui/skeleton'

export function ApprovedPositionsSkeleton() {
  return <div role="status" aria-label="Loading approved vacancies" className="divide-y divide-border/60">{[0,1,2].map(i => <div key={i} className="grid gap-4 py-4 lg:grid-cols-[minmax(0,1fr)_15rem_13rem]"><div className="space-y-2"><Skeleton className="h-5 w-48 max-w-full" /><Skeleton className="h-3 w-64 max-w-full" /><Skeleton className="h-3 w-40" /><Skeleton className="h-3 w-52" /></div><div className="space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-28" /></div><Skeleton className="h-9 w-32 rounded-full" /></div>)}</div>
}
