import { ShareRing } from '@/components/ShareRing'
import { ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Balance } from './labels'

// One tile per leave type: what can still be asked for (the balance less what waits for approval), with the balance, what
// waits and what was taken in the year beneath; leave without pay has no balance - its tile shows the days taken. A click
// picks the type (e.g. to apply for it).
export const TILES_GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]'

export function BalanceTiles({ balances, year, onPick }: { balances: Balance[]; year: number; onPick?: (typeId: number) => void }) {
  return (
    <div className={TILES_GRID}>
      {balances.map((b) => {
        const paid = b.available !== null
        const low = paid && b.available! <= 0
        return (
          <button
            key={b.leaveType.id}
            type="button"
            disabled={!onPick}
            onClick={() => onPick?.(b.leaveType.id)}
            className="ess-balance flex min-w-0 flex-col rounded-3xl bg-surface-2/60 p-3 sm:p-4 text-left transition-shadow enabled:hover:shadow-card disabled:cursor-default"
          >
            <p className="flex w-full flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-full bg-card px-2 py-1 font-semibold text-foreground">{b.leaveType.code}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{b.leaveType.name}</span>
              {onPick && <ArrowUpRight aria-hidden className="ml-auto size-4" />}
            </p>
            <div className="my-3 flex w-full flex-1 flex-wrap items-center justify-between gap-1">
              <p className={cn('text-4xl leading-10 font-light tabular-nums', low && 'text-muted-foreground')}>
                {paid ? b.available : b.taken}
                <span className="block text-xs text-muted-foreground">{paid ? 'available' : `taken in ${year}`}</span>
              </p>
              {paid && <ShareRing value={b.available!} rest={b.pending + b.taken} size={52} />}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {paid ? [`${b.balance} balance`, b.pending ? `${b.pending} waiting` : null, b.taken ? `${b.taken} taken` : null].filter(Boolean).join(' · ') : 'No balance - unpaid'}
            </p>
          </button>
        )
      })}
    </div>
  )
}
