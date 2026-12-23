import { InfoTip } from '@/components/InfoTip'
import { Skeleton } from '@/components/ui/skeleton'
import { toInr, useInrRate } from '@/hooks/useInrRate'
import { cn, formatMoney } from '@/lib/utils'

const TIP =
  'INR equivalent uses a live market rate for display only. The salary stays in its contract currency. Amounts of different currencies are never added, and payroll still pays INR only.'

// The INR equivalent of a contract amount (the user, 2026-12-22). Hidden for INR. `tip` puts the (i) on this line -
// once per card, not on every figure.
export function InrEquivalent({
  amount,
  currency,
  tip = false,
  dark = false,
  className,
}: {
  amount: number
  currency: string
  tip?: boolean
  dark?: boolean
  className?: string
}) {
  const rate = useInrRate(currency)
  if ((currency || 'INR').toUpperCase() === 'INR') return null
  if (rate.isPending) return <Skeleton className={cn('mt-0.5 h-3 w-16 rounded-full', dark && 'bg-hero-foreground/10', className)} />
  if (!rate.data) return null
  return (
    <span className={cn('mt-0.5 flex items-center gap-1 text-xs tabular-nums', dark ? 'text-hero-muted' : 'text-muted-foreground', className)}>
      ≈ {formatMoney(toInr(amount, rate.data.rate), 'INR')}
      {tip && (
        <InfoTip label="How the INR equivalent is worked out" dark={dark}>
          {TIP}
          {rate.data.source === 'LAST_LIVE' ? ' The live feed did not answer, so this uses the last live rate.' : ''}
        </InfoTip>
      )}
    </span>
  )
}
