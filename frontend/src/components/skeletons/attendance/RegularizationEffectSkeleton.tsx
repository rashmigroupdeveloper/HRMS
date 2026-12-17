import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { EFFECT_LABELS } from '@/pages/attendance/components/labels'
import { EFFECT_GRID, EffectFacts, EffectHead, EffectRowBars } from '@/pages/attendance/components/RegularizationEffect'

// RegularizationEffect while the day's facts load: its real labels and table, the values as bars (change both together)
export function RegularizationEffectSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-hidden rounded-2xl border border-border/70 text-sm">
      <EffectFacts shift={<Skeleton className="inline-block h-3 w-20 rounded-full align-middle" />} punched={<Skeleton className="inline-block h-3 w-20 rounded-full align-middle" />} />
      <EffectHead />
      {[EFFECT_LABELS.now, EFFECT_LABELS.result].map((name, i) => (
        <div key={name} className={cn(EFFECT_GRID, 'py-1.5', i === 1 && 'border-t border-border/70 bg-surface-2/40')}>
          <span className={cn('text-xs', i === 1 ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground')}>{name}</span>
          <EffectRowBars />
        </div>
      ))}
    </div>
  )
}

// The approver's chip while the day's facts load - the row's "Approver" label stays real (RegularizationDialog)
export function ApproverSkeleton({ label }: { label: string }) {
  return (
    <span role="status" aria-label={label} className="inline-flex h-8 items-center gap-2 rounded-full bg-surface-2 py-1 pr-3 pl-1">
      <Skeleton className="size-6 rounded-full" />
      <Skeleton className="h-3 w-32 rounded-full" />
    </span>
  )
}
