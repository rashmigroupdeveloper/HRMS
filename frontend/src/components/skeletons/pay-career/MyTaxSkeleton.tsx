import { TaxSheetSkeleton } from '@/components/skeletons/common/TaxSheetSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { DECLARATION_CARD, DECLARATION_NOTE, REGIME_CARD, SHEET_CARD } from '@/pages/payroll/components/tax-labels'

// Loading placeholder for one's own income tax (Pay & career › Income tax), laid out like the real section: the regime
// block, the declaration block and the tax sheet with their real titles - only the values are bars. The section's heading,
// note and the tax-year switch stay real above it.
export function MyTaxSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="tax-top">
        <div className="tax-total"><Skeleton className="h-8 w-32 rounded-full bg-white/10" /><Skeleton className="h-16 rounded-2xl bg-white/10" /></div>
        <Skeleton className="min-h-56 rounded-3xl" />
      </div>
      <div className="tax-content">
      <div className="min-w-0 space-y-3">
        <div className="space-y-1.5 rounded-xl bg-surface-2/50 p-3">
          <h3 className="text-xs font-medium text-muted-foreground">{REGIME_CARD}</h3>
          <p className="flex h-6 items-center"><Skeleton className="h-5 w-28" /></p>
          <p className="flex h-4 items-center"><Skeleton className="h-3 w-56 max-w-full" /></p>
          {/* (the switch button and the day the choice closes) */}
          <div className="flex h-9 items-center gap-3 pt-1"><Skeleton className="h-8 w-44 rounded-full" /><Skeleton className="h-3 w-40" /></div>
        </div>
        <div className="space-y-2 rounded-xl bg-surface-2/50 p-3">
          <div className="flex h-8 items-center justify-between gap-3">
            <h3 className="text-xs font-medium text-muted-foreground">{DECLARATION_CARD}</h3>
          </div>
          <div className="space-y-3">
            {['w-40', 'w-32', 'w-24'].map((width) => (
              <div key={width} className="flex h-5 items-center justify-between gap-3">
                <Skeleton className={`h-4 ${width}`} />
                <Skeleton className="h-3 w-28" />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{DECLARATION_NOTE}</p>
        </div>
      </div>
      <div className="min-w-0 space-y-2 rounded-xl bg-surface-2/50 p-3">
        <h3 className="text-xs font-medium text-muted-foreground">{SHEET_CARD}</h3>
        <TaxSheetSkeleton />
      </div>
      </div>
    </div>
  )
}
