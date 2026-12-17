import { Skeleton } from '@/components/ui/skeleton'
import { CYCLE_LABEL } from '@/pages/attendance/components/labels'

// Attendance setup's "Attendance month" card while its start day loads (change both together with CycleStartSetup): the
// row "Each attendance month starts on day" with the day as a bar and the Save button as it looks
export function CycleStartSkeleton({ label }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-sm font-medium">{CYCLE_LABEL}</span>
      <Skeleton className="h-9 w-20 rounded-xl" />
      <span className="inline-flex h-8 items-center rounded-full bg-secondary px-3.5 text-xs font-medium text-muted-foreground">Save</span>
    </div>
  )
}
