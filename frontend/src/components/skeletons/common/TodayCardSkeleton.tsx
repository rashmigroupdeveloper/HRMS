import { CalendarClock } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// Loading placeholder for the "Today" card (the attendance page and the home page): the real card, icon and "Today"
// label, a bar for the day's line and its usual result/review status.
export function TodayCardSkeleton({ label = 'Loading', className }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cn('flex items-center gap-3 rounded-3xl bg-card px-4 py-3 shadow-card', className)}>
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-2">
        <CalendarClock className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">Today</p>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-44 max-w-full rounded-full" />
        </div>
        <div className="flex h-4 items-center"><Skeleton className="h-2.5 w-36 max-w-full rounded-full" /></div>
      </div>
    </div>
  )
}
