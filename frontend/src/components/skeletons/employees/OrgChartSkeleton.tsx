import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// Match OrgChartView's top-down tree (the `.org-*` classes in index.css): a line's top, its team in a row, the members
// without a team hanging in two columns; fixed 84px cards with the company badge. Change both together.
export function OrgChartSkeleton({ label = 'Loading', className }: { label?: string; className?: string }) {
  return <div role="status" aria-label={label} className={cn('org-tree w-max min-w-full', className)}>
    <ul className="org-forest">
      <li className="org-root">
        <span className="mb-1.5 rounded-full bg-card/80 px-2.5 py-0.5 text-xs text-muted-foreground">Top of reporting line</span>
        <Card team />
        <Toggle />
        <ul className="org-children">
          {[0, 1].map((i) => <li key={i} className="org-branch"><Card team /><Toggle /></li>)}
          <li className="org-branch org-group">
            <ul className="org-leaves">{[0, 1, 2, 3].map((i) => <li key={i} className="org-leaf"><Card /></li>)}</ul>
          </li>
        </ul>
      </li>
    </ul>
  </div>
}

function Toggle() {
  return <>
    <span aria-hidden className="org-stem" />
    <span className="mt-1 flex h-7 w-28 items-center rounded-full bg-card px-2.5 shadow-card sm:mt-0"><Skeleton className="h-3 w-full" /></span>
  </>
}

function Card({ team = false }: { team?: boolean }) {
  return <div className="crextio-glass-card flex h-[84px] w-64 items-center gap-3 px-3.5">
    <Skeleton className={cn('size-11 shrink-0 rounded-full', team && 'bg-foreground/20')} />
    <div className="min-w-0 flex-1">
      <span className="flex h-5 items-center"><Skeleton className="h-3.5 w-32" /></span>
      <span className="flex h-[18px] items-center"><Skeleton className="h-3 w-24" /></span>
      <span className="mt-1 flex h-4 items-center gap-1.5"><Skeleton className="h-4 w-10 rounded-full" /><Skeleton className="h-3 w-20" /></span>
    </div>
  </div>
}
