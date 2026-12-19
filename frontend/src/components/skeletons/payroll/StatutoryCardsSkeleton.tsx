import { Ban } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { NilPanel } from '@/pages/payroll/components/StatutoryCard'
import { ITEM_GRID, LWF_FIGURES, LWF_NIL_TITLE, MONTH_OFF, MONTHS, NIL_ROW, PT_NIL_TITLE, PT_SLAB_HEADS, TAX_GRID, TAX_SLAB_HEADS } from '@/pages/payroll/components/statutory-labels'

// The card grid of professional tax, the labour welfare fund or income tax while it loads (Payroll › Statutory
// settings): the real cards' shape - the State (or regime) and its dates on top, the real headings of the slabs or the
// fund's figures with value bars, the notification at the foot - and room for the change / remove buttons when the
// viewer may change them; under professional tax and the fund, the card of the States without them (NilPanel). The
// card markup follows StatutoryCard's ItemCard - change both together.
export function StatutoryCardsSkeleton({ kind, actions, label }: { kind: 'pt' | 'lwf' | 'tax'; actions: boolean; label: string }) {
  const cards = kind === 'tax' ? 4 : 6
  const slabs = (heads: readonly [string, string], rows: number, bar: boolean) => (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th className="pb-1 text-left font-normal">{heads[0]}</th>
          {bar && <th className="pb-1 font-normal"><span className="sr-only">Rate on a scale</span></th>}
          <th className="pb-1 text-right font-normal">{heads[1]}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/50">
        {Array.from({ length: rows }, (_, i) => (
          <tr key={i}>
            <td className="py-1.5 pr-3"><Skeleton className="my-0.5 h-3.5" style={{ width: `${[55, 70, 62, 48, 66][i % 5]}%` }} /></td>
            {bar && <td className="w-[36%] pr-3"><Skeleton className="h-1.5 rounded-full" /></td>}
            <td className="w-14"><Skeleton className="ml-auto h-3.5 w-8" /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <ul className={kind === 'tax' ? TAX_GRID : ITEM_GRID}>
        {Array.from({ length: cards }, (_, n) => (
          <li key={n} className="surface-card flex min-w-0 flex-col p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {kind === 'tax' ? <Skeleton className="my-0.5 h-5 w-32" /> : <span className="flex items-center gap-2.5"><Skeleton className="h-7 w-9 shrink-0 rounded-lg" /><Skeleton className="h-4 w-28" /></span>}
                <Skeleton className="mt-2.5 h-3 w-28" />
              </div>
              {actions && <span className="h-9 w-[4.625rem] shrink-0" />}
            </div>
            <div className="mt-4">
              {kind === 'pt' && slabs(PT_SLAB_HEADS, 3, false)}
              {kind === 'tax' && slabs(TAX_SLAB_HEADS, 6, true)}
              {kind === 'lwf' && (
                <>
                  <dl className="grid grid-cols-2 gap-2">
                    {LWF_FIGURES.map((figure) => (
                      <div key={figure} className="rounded-xl bg-surface-2/50 px-3 py-2.5">
                        <dt className="text-xs text-muted-foreground">{figure}</dt>
                        <dd className="mt-0.5"><Skeleton className="my-1 h-5 w-14" /></dd>
                      </div>
                    ))}
                  </dl>
                  <Skeleton className="mt-3.5 h-3 w-32" />
                  <div aria-hidden className="mt-1.5 grid grid-cols-12 gap-1">
                    {MONTHS.map((m) => <span key={m} className={cn('grid h-7 place-items-center rounded-md text-xs', MONTH_OFF)}>{m[0]}</span>)}
                  </div>
                </>
              )}
            </div>
            <div className="mt-auto pt-4">
              <div className="border-t border-border/60 pt-3"><Skeleton className="h-3 w-4/5" /></div>
            </div>
          </li>
        ))}
      </ul>
      {kind !== 'tax' && (
        <NilPanel title={kind === 'pt' ? PT_NIL_TITLE : LWF_NIL_TITLE} icon={Ban} count={<Skeleton className="inline-block h-3.5 w-4 align-middle" />}>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className={cn('py-3', NIL_ROW)}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <span className="flex items-center gap-2.5"><Skeleton className="h-7 w-9 shrink-0 rounded-lg" /><Skeleton className="h-4 w-28" /></span>
                  <Skeleton className="mt-1.5 h-3" style={{ width: `${[70, 58, 64][i % 3]}%` }} />
                </div>
                {actions && <span className="size-9 shrink-0" />}
              </div>
            </li>
          ))}
        </NilPanel>
      )}
    </div>
  )
}
