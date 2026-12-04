import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// Match OrgChartView's indented reporting branches and company-labelled cards; change both together.
export function OrgChartSkeleton({ label = 'Loading', className }: { label?: string; className?: string }) {
  return <div role="status" aria-label={label} className={cn('w-max min-w-full', className)}>
    <div className="sm:flex sm:flex-col sm:items-center">
      <Card />
      <div className="mt-1 flex h-20 items-center px-2"><Skeleton className="h-3 w-44" /></div>
      <span aria-hidden className="hidden h-3 w-px bg-border sm:block" />
      <div className="ml-4 space-y-2 border-l border-border pl-5 sm:ml-0 sm:flex sm:space-y-0 sm:border-l-0 sm:pl-0">
        {[0, 1, 2].map((i) => <div key={i} className="relative before:absolute before:top-10 before:-left-5 before:w-5 before:border-t before:border-border sm:px-3 sm:pt-5 sm:before:top-0 sm:before:left-0 sm:before:w-full sm:first:before:left-1/2 sm:first:before:w-1/2 sm:last:before:w-1/2 sm:after:absolute sm:after:top-0 sm:after:left-1/2 sm:after:h-5 sm:after:border-l sm:after:border-border"><Card /></div>)}
      </div>
    </div>
  </div>
}

function Card() {
  return <div className="flex min-h-20 w-72 items-center gap-3 rounded-xl bg-surface-2/65 px-3 py-2.5">
    <Skeleton className="size-9 shrink-0 rounded-full" />
    <div className="min-w-0 flex-1">
      <span className="flex h-5 items-center"><Skeleton className="h-3.5 w-32" /></span>
      <span className="flex h-4 items-center"><Skeleton className="h-3 w-24" /></span>
      <span className="mt-1 flex h-5 items-center gap-2"><Skeleton className="h-4 w-9 rounded-md" /><Skeleton className="h-3 w-20" /></span>
    </div>
  </div>
}
