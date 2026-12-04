import { Skeleton } from '@/components/ui/skeleton'

export function RequestContextSkeleton() {
  return <div role="status" aria-label="Loading employee’s reason"><Skeleton className="h-8 w-full rounded" /></div>
}
