import { Skeleton } from '@/components/ui/skeleton'
export function AssetsSkeleton() { return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({length:6},(_,i)=><div key={i} className="rounded-2xl bg-card p-4 shadow-card"><Skeleton className="mb-4 h-24 w-full sm:h-28 rounded-xl"/><Skeleton className="h-5 w-3/4"/><Skeleton className="mt-2 h-4 w-1/2"/><Skeleton className="mt-5 h-9 w-full"/></div>)}</div> }
export function AssetDetailSkeleton() { return <div className="space-y-5"><Skeleton className="h-44 w-full sm:h-52 rounded-2xl"/><Skeleton className="h-6 w-2/3"/><Skeleton className="h-4 w-1/2"/>{[0,1,2].map(i=><Skeleton key={i} className="h-16 w-full rounded-xl"/>)}</div> }

export function AssetPhotoSkeleton() { return <Skeleton className="size-full rounded-xl" /> }
