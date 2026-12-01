import { Skeleton } from '@/components/ui/skeleton'

export function ProfileChangeRequestsSkeleton() {
  return (
    <section role="status" aria-label="Loading change requests" className="home-panel space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-medium tracking-tight">My change requests</h2>
          <p className="text-xs text-muted-foreground">Submitted updates to your family details and nominees await HR review before replacing saved records.</p>
        </div>
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="space-y-3 rounded-2xl border border-border/70 bg-surface-2/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-32 rounded-full" />
              <Skeleton className="h-5 w-28 rounded-full" />
            </div>
            <Skeleton className="h-4 w-24" />
          </div>
          <Skeleton className="h-4 w-3/4" />
          <div className="grid gap-2 sm:grid-cols-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </section>
  )
}

export function ProfileChangeDiffSkeleton() {
  return (
    <div role="status" aria-label="Loading proposed changes" className="space-y-4">
      <div className="space-y-2 rounded-2xl border border-border/70 bg-surface-2/50 p-3.5">
        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Reason</p>
        <Skeleton className="h-5 w-5/6" />
      </div>
      <div className="space-y-2.5">
        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Proposed changes</p>
        {[0, 1].map((i) => (
          <div key={i} className="space-y-2 rounded-2xl border border-border/70 bg-surface-2/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  )
}
