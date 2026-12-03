import { Skeleton } from '@/components/ui/skeleton'
export function ReleaseSkeleton() {
  return <div role="status" aria-label="Loading charge review"><div className="rounded-xl bg-hero p-4 text-hero-foreground"><p className="text-sm">Bookings · actual known cost</p><Skeleton className="mt-2 h-7 w-40 bg-hero-foreground/10" /></div>{Array.from({ length: 4 }, (_, i) => <div key={i} className="flex justify-between border-b py-3"><Skeleton className="h-8 w-40" /><Skeleton className="h-5 w-16" /></div>)}</div>
}

export function HistorySkeleton() { return <div role="status" aria-label="Loading retained imports">{Array.from({ length: 4 }, (_, i) => <div key={i} className="border-b py-3"><Skeleton className="h-4 w-56" /><Skeleton className="mt-2 h-3 w-64" /></div>)}</div> }
