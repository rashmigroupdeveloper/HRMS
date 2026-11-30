import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { ProbationState } from './probation-labels'

type Summary = {
  overdue: number
  dueSoon: number
  inProbation: number
  confirmed: number
  unset: number
}

export function ProbationReportSummary({
  summary,
  windowDays,
  activeState,
  onSelect,
}: {
  summary?: Summary
  windowDays: number
  activeState?: ProbationState
  onSelect?: (next: NonNullable<ProbationState>) => void
}) {
  const items: { state: NonNullable<ProbationState>; label: string; value: number | undefined; accent?: 'negative' | 'warning' | 'positive' }[] = [
    { state: 'OVERDUE', label: 'Overdue', value: summary?.overdue, accent: 'negative' },
    { state: 'DUE_SOON', label: `Due in ${windowDays}d`, value: summary?.dueSoon, accent: 'warning' },
    { state: 'IN_PROBATION', label: 'Later', value: summary?.inProbation },
    { state: 'CONFIRMED', label: 'Confirmed', value: summary?.confirmed, accent: 'positive' },
    { state: 'UNSET', label: 'No dates set', value: summary?.unset },
  ]

  return (
    <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-5">
      {items.map((item) => {
        const selected = activeState === item.state
        const tone =
          selected
            ? 'bg-hero text-hero-foreground'
            : 'bg-surface-2/50 hover:bg-surface-2 text-foreground'
        const body = (
          <>
            <dt className={cn('text-xs', selected ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{item.label}</dt>
            <dd
              className={cn(
                'mt-0.5 text-2xl font-light tabular-nums',
                !selected && item.value !== undefined && item.value > 0 && item.accent === 'negative' && 'text-negative-ink',
                !selected && item.value !== undefined && item.value > 0 && item.accent === 'warning' && 'text-warning-ink',
                !selected && item.value !== undefined && item.value > 0 && item.accent === 'positive' && 'text-positive-ink',
              )}
            >
              {item.value !== undefined ? item.value.toLocaleString('en-IN') : <Skeleton className="my-1 h-7 w-10 rounded" />}
            </dd>
          </>
        )
        return onSelect ? (
          <button
            key={item.state}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(selected ? 'ATTENTION' : item.state)}
            className={cn(
              'rounded-2xl px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring last:col-span-2 sm:last:col-span-1',
              tone,
            )}
          >
            {body}
          </button>
        ) : (
          <div key={item.state} className="rounded-2xl bg-surface-2/50 px-3 py-2 last:col-span-2 sm:last:col-span-1">
            {body}
          </div>
        )
      })}
    </dl>
  )
}
