import { Skeleton } from '@/components/ui/skeleton'
import { LATEST_LABEL } from '@/pages/announcements/announcement-labels'

// Loading placeholder for one's own announcements (self-service), drawn like the real page: the latest as the dark
// notice block (its gold mark and "Latest" real, the bars light on dark), then two cards with their day block
export function AnnouncementsSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-5">
      <section className="notice-hero relative overflow-hidden rounded-[28px] p-6 shadow-card sm:p-8">
        <div className="flex items-center gap-2.5 text-sm font-medium text-gold">
          <span aria-hidden className="size-9 rounded-full bg-gold" />
          {LATEST_LABEL}
          <Skeleton className="ml-1 h-3 w-40 bg-hero-foreground/10" />
        </div>
        <Skeleton className="mt-5 h-7 w-96 max-w-full bg-hero-foreground/10" />
        <div className="mt-4 max-w-3xl space-y-2.5">
          <Skeleton className="h-3.5 w-full bg-hero-foreground/10" />
          <Skeleton className="h-3.5 w-5/6 bg-hero-foreground/10" />
        </div>
        <Skeleton className="mt-5 h-12 w-56 rounded-2xl bg-hero-foreground/10" />
        <p className="mt-5 flex h-4 items-center"><Skeleton className="h-3 w-40 bg-hero-foreground/10" /></p>
      </section>
      <div className="grid gap-3 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <section key={i} className="flex gap-4 surface-card p-5 shadow-card">
            <Skeleton className="h-14 w-12 shrink-0 self-start rounded-2xl" />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="flex h-7 items-center"><Skeleton className="h-4 w-48" /></p>
                <p className="mt-1 flex h-6 items-center"><Skeleton className="h-3 w-40" /></p>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-2/3" />
              </div>
              <p className="flex h-4 items-center"><Skeleton className="h-3 w-36" /></p>
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
