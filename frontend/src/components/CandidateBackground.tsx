import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn, formatMoney } from '@/lib/utils'

// What a candidate earns now against what is agreed, and where they come from (the user, 2026-12-29) - on the hiring
// review and the candidate page. The agreed pay is the one the offer finally reaches, fixed + performance: the same
// two figures as the "LOI pending" sheet's % Hike. A fact nobody recorded says so.
export function CandidateBackground({ existing, agreed, currency, facts }: { existing: number | null; agreed: number; currency: string; facts: (readonly [label: string, value: string | null])[] }) {
  const change = existing ? (agreed - existing) / existing : null
  const top = Math.max(existing ?? 0, agreed)
  const percent = change === null ? '' : `${(Math.abs(change) * 100).toLocaleString('en-IN', { maximumFractionDigits: Math.abs(change) < 0.1 ? 1 : 0 })}%`
  const bars = [['Existing CTC', existing, 'bg-muted-foreground/45'], ['Agreed CTC', agreed, 'bg-foreground/85']] as const
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-surface-2 p-4">
        <dl className="space-y-3">
          {bars.map(([label, value, tone]) => (
            <div key={label}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className={cn('tabular-nums', value ? 'text-base font-medium' : 'text-sm text-muted-foreground')}>
                  {value ? <>{formatMoney(value, currency)}<span className="ml-1 text-xs font-normal text-muted-foreground">a year</span></> : 'Not recorded'}
                </dd>
              </div>
              <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-border/60">
                {!!value && <div className={cn('h-full rounded-full', tone)} style={{ width: `${(value / top) * 100}%` }} />}
              </div>
            </div>
          ))}
        </dl>
        {change !== null && (
          <p className={cn('mt-3 inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-xs font-medium tabular-nums', change < 0 && 'text-warning-ink')}>
            {change > 0 && <ArrowUp className="size-3.5" aria-hidden />}
            {change < 0 && <ArrowDown className="size-3.5" aria-hidden />}
            {change === 0 ? 'Same as now' : `${percent} ${change > 0 ? 'more' : 'less'} than now`}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={cn('mt-0.5 text-sm break-words', value === null && 'text-muted-foreground')}>{value ?? 'Not recorded'}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
