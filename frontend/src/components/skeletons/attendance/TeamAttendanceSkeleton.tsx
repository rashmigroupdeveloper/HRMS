import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { REACH, segment, SEGMENTS } from '@/pages/attendance/components/labels'
import { DayBoardSkeleton } from './DayBoardSkeleton'

// Loading placeholder for the Team attendance page below its title: mirrors the glass toolbar (`Day board / Month muster`,
// optional `Direct reports / Everyone under me`, date picker, search bar) + DayBoardSkeleton.
export function TeamAttendanceSkeleton({ label = 'Loading', team = false }: { label?: string; team?: boolean }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <section className="crextio-glass p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className={SEGMENTS}>
              <span className={segment(true)}>Day board</span>
              <span className={segment(false)}>Month muster</span>
            </div>
            {team && (
              <div className={SEGMENTS}>
                {REACH.map(([value, title], i) => (
                  <span key={value} className={segment(i === 0)}>
                    {title}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-44 rounded-full" />
            <Skeleton className="h-9 w-28 rounded-full" />
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2.5">
          <div className="relative min-w-48 flex-1 sm:max-w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input className="h-9 rounded-full border-transparent bg-card/85 pl-8 text-xs shadow-xs" placeholder="Search name or code…" disabled />
          </div>
          <Skeleton className="h-9 w-36 rounded-full" />
          <Skeleton className="h-9 w-32 rounded-full" />
        </div>
      </section>
      <DayBoardSkeleton />
    </div>
  )
}
