import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// Match OrgChartView's opening team layout and shared card sizing from index.css.
export function OrgChartSkeleton({ label = 'Loading', className }: { label?: string; className?: string }) {
  return <div role="status" aria-label={label} className={cn('org-tree w-max min-w-full', className)}>
    <ul className="org-forest">
      <li className="org-root">
        <span className="org-root-label">Top of reporting line</span>
        <Card team />
        <Toggle />
        <ul className="org-children">
          {[0, 1].map((i) => <li key={i} className="org-branch"><Card team /><Toggle /></li>)}
          <li className="org-branch org-group">
            <ul className="org-leaves">{[0, 1, 2].map((i) => <li key={i} className="org-leaf"><Card /></li>)}</ul>
          </li>
        </ul>
      </li>
    </ul>
  </div>
}

function Toggle() {
  return <>
    <span aria-hidden className="org-stem" />
    <span className="org-toggle mt-1 flex h-7 w-28 items-center rounded-full bg-card px-2.5 shadow-card sm:mt-0"><Skeleton className="h-3 w-full" /></span>
  </>
}

function Card({ team = false }: { team?: boolean }) {
  return <div className="org-card crextio-glass-card flex items-center gap-2.5 px-3">
    <Skeleton className={cn('size-11 shrink-0 rounded-full', team && 'bg-foreground/20')} />
    <div className="min-w-0 flex-1">
      <span className="flex h-5 items-center"><Skeleton className="h-3.5 w-32" /></span>
      <span className="flex h-[18px] items-center"><Skeleton className="h-3 w-24" /></span>
      <span className="mt-1 flex h-4 items-center gap-1.5"><Skeleton className="h-4 w-10 rounded-full" /><Skeleton className="h-3 w-20" /></span>
    </div>
  </div>
}
