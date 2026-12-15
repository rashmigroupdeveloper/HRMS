import { Skeleton } from '@/components/ui/skeleton'

// Loading placeholder for the role portal's announcements, drawn like the real rows: the day block, the title with its
// status pill, the days line, the audience labels, two lines of the message and the "posted by" line with its "Show all"
export function ManageAnnouncementsSkeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <ul role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 surface-card p-4 shadow-card sm:p-5">
          <Skeleton className="h-14 w-12 self-start rounded-2xl" />
          <div className="min-w-0 space-y-3">
            <div>
              <div className="flex h-7 items-center gap-2.5"><Skeleton className="h-4 w-56 max-w-full" /><Skeleton className="h-6 w-20 rounded-full" /></div>
              <p className="mt-0.5 flex h-4 items-center"><Skeleton className="h-3 w-48" /></p>
            </div>
            <div className="flex gap-1.5"><Skeleton className="h-7 w-36 rounded-full" /><Skeleton className="h-7 w-28 rounded-full" /></div>
            <div className="space-y-2 py-0.5">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
              <p className="flex h-6 items-center gap-1.5"><Skeleton className="size-6 rounded-full" /><Skeleton className="h-3 w-52" /></p>
              <span className="flex h-9 items-center px-3 text-xs">Show all</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
