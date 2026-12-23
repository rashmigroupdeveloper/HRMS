import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { client } from '@/lib/orpc'
import { downloadFile, formatMoney } from '@/lib/utils'
import type { BudgetRow } from '../travel-budget-labels'

const entries = [
  ['fare', 'Travel fare'], ['transport', 'Local transport'], ['hotel', 'Hotel'],
  ['own', 'Own accommodation'], ['meals', 'Food and meals'], ['visa', 'Visa'], ['other', 'Other expenses'],
] as const

export function BudgetFacts({ row }: { row: BudgetRow }) {
  const [error, setError] = useState<string | null>(null)
  const { budget, totals, snapshot } = row
  const c = budget.costs
  return (
    <section className="space-y-3" aria-label="Travel budget details">
      <div className="rounded-2xl bg-hero px-4 py-3 text-hero-foreground">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs">{row.reference} · {budget.travelType}</p>
          <p className="text-xl tabular-nums">{formatMoney(totals.total, budget.currency)}</p>
        </div>
        <p className="mt-1 text-base font-medium">{budget.fromLocation || 'Origin'} <span aria-label="to">→</span> {budget.toLocation || 'Destination'}</p>
        <p className="mt-1 text-xs">{budget.travelStart || budget.travelMonth}{budget.travelEnd && budget.travelStart !== budget.travelEnd ? ` to ${budget.travelEnd}` : ''}{budget.region && ` · ${budget.regionOther || budget.region}`}</p>
      </div>
      {budget.purposeOfTravel && <p className="text-sm whitespace-pre-wrap">{budget.purposeOfTravel}</p>}
      <dl className="divide-y rounded-2xl border bg-card px-4 text-sm">
        {entries.filter(([key]) => totals[key] > 0).map(([key, label]) => (
          <div className="flex justify-between gap-3 py-2" key={key}><dt>{label}</dt><dd className="text-right tabular-nums">{formatMoney(totals[key], budget.currency)}</dd></div>
        ))}
        <div className="flex justify-between gap-3 py-2"><dt>Advance requested</dt><dd className="text-right tabular-nums">{formatMoney(c.advanceRequired, budget.currency)}</dd></div>
        {snapshot && <div className="flex justify-between gap-3 py-2"><dt>Policy level</dt><dd>{snapshot.level}{snapshot.rateDate && ` · INR equivalent ${formatMoney(totals.total * snapshot.toInr, 'INR')}`}</dd></div>}
      </dl>
      {c.travelModes.length > 0 && <dl className="space-y-2 rounded-2xl border p-3 text-sm">
        {c.travelModes.map((leg, index) => <div key={index} className="flex flex-wrap justify-between gap-x-3"><dt>{leg.mode}{leg.travelClass && ` · ${leg.travelClass}`}{leg.deskBooked && ' · Travel Desk'}{leg.flyingHour > 0 && ` · ${leg.flyingHour} h`}</dt><dd className="tabular-nums">{formatMoney(leg.amount, budget.currency)}</dd></div>)}
      </dl>}
      {c.localConveyanceDetails.length > 0 && <dl className="space-y-2 rounded-2xl border p-3 text-sm">
        {c.localConveyanceDetails.map((leg, index) => <div key={index} className="flex flex-wrap justify-between gap-x-3"><dt>{{ auto: 'Auto', cab: 'Cab', self_vehicle: 'Self vehicle' }[leg.mode]}{leg.distanceKm > 0 && ` · ${leg.distanceKm} km`}</dt><dd className="tabular-nums">{formatMoney(leg.amount, budget.currency)}</dd></div>)}
      </dl>}
      {(c.limitExceedReason || c.miscellaneousReason || c.remarks) && <dl className="space-y-2 rounded-2xl border p-3 text-sm">
        {c.limitExceedReason && <div><dt className="font-medium">Policy exception</dt><dd className="whitespace-pre-wrap">{c.limitExceedReason}</dd></div>}
        {c.miscellaneousReason && <div><dt className="font-medium">Miscellaneous expense</dt><dd className="whitespace-pre-wrap">{c.miscellaneousReason}</dd></div>}
        {c.remarks && <div><dt className="font-medium">Remarks</dt><dd className="whitespace-pre-wrap">{c.remarks}</dd></div>}
      </dl>}
      {row.attachment && <Button variant="secondary" className="max-w-full" onClick={() => { setError(null); void downloadFile(() => client.travelBudgets.download({ id: row.id }), setError) }}><Download /><span className="truncate">{row.attachment.name}</span></Button>}
      {error && <p role="alert" className="text-sm text-negative-ink">{error}</p>}
    </section>
  )
}
