import { useQuery } from '@tanstack/react-query'
import { Gift, Layers, PauseCircle, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { OtherRunsSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { orpc } from '@/lib/orpc'
import { cn, formatMoney, initialsOf } from '@/lib/utils'
import { OTHERS_HINT, OTHERS_TITLE, RUN_KIND, monthLabel, runNeed } from './payroll-labels'
import { count } from './payroll-month'
import { PageButtons } from './RunBoard'

const SIZE = 6
// the leaving day without its year: the card is the month's
const dayMonth = (date: Date) => date.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' })

// The month's runs apart from the companies' regular ones (2026-12-31): final settlements by the leaver's name, bonus and
// supplementary runs, held salaries paid on their own - six a page, those not final yet first (the server's order; final
// wages have the tightest deadline). `onSettle`: "New settlement", for someone who may create runs; `money`: the viewer may
// see salaries - with what each pays out.
export function OtherRuns({ month, companyId, enabled, money, onSettle, className }: { month: Date; companyId?: number; enabled: boolean; money: boolean; onSettle?: () => void; className?: string }) {
  const [page, setPage] = useState(1)
  const runs = useQuery({ ...orpc.payroll.list.queryOptions({ input: { from: month, to: month, kinds: ['SETTLEMENT', 'BONUS', 'SUPPLEMENTARY', 'HELD'], companyId, withNet: money, page, pageSize: SIZE } }), enabled })
  const total = runs.data?.total ?? 0
  const open = runs.data?.months[0]?.other.open ?? 0
  return (
    <section aria-labelledby="others-title" className={cn('home-panel min-w-0 px-3 py-4', className)}>
      <div className="flex items-center justify-between gap-2 px-2">
        <h2 id="others-title" className="flex items-center gap-1 text-lg font-medium tracking-tight whitespace-nowrap">
          {OTHERS_TITLE}
          {total > 0 && <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{open > 0 ? `${count(open)} open` : count(total)}</span>}
          <InfoTip label="About the other runs">{OTHERS_HINT}</InfoTip>
        </h2>
        {onSettle && (
          <button type="button" onClick={onSettle} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-xs font-medium outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="size-3.5" aria-hidden />
            Settlement
          </button>
        )}
      </div>
      <FormError error={runs.error} />
      {runs.isPending && <OtherRunsSkeleton />}
      {runs.data && total === 0 && <p className="px-2 pt-1 pb-1 text-sm text-muted-foreground">None for {monthLabel(month)}.</p>}
      {runs.data && total > 0 && (
        <ul className="mt-2">
          {runs.data.items.map((r) => (
            <li key={r.id}>
              <Link to={`/manage/payroll/${r.id}${r.settlement ? '?tab=settlement' : ''}`} className="flex min-h-12 items-center gap-3 rounded-2xl px-2 py-1.5 outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-medium">
                  {r.settlement ? initialsOf(r.settlement.employee?.name ?? '—') : r.kind === 'BONUS' ? <Gift className="size-4" strokeWidth={1.75} /> : r.kind === 'HELD' ? <PauseCircle className="size-4" strokeWidth={1.75} /> : <Layers className="size-4" strokeWidth={1.75} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm leading-5 font-medium">{r.settlement ? (r.settlement.employee?.name ?? '—') : RUN_KIND[r.kind]}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {r.company.code} · {r.settlement ? `left ${dayMonth(r.settlement.leavingDate)}` : `${count(r.people)} ${r.people === 1 ? 'person' : 'people'}`}
                  </span>
                </span>
                <span className="grid shrink-0 justify-items-end gap-0.5">
                  <Pill tone={runNeed(r).tone}>{runNeed(r).label}</Pill>
                  {money && r.netPay !== null && <span className="text-xs tabular-nums">{formatMoney(r.netPay, 'INR')}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {total > SIZE && (
        <nav aria-label="Other run pages" className="mt-1 flex items-center justify-between gap-2 px-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {(page - 1) * SIZE + 1}–{Math.min(page * SIZE, total)} of {count(total)}
          </span>
          <PageButtons page={page} last={Math.ceil(total / SIZE)} onPage={setPage} />
        </nav>
      )}
    </section>
  )
}
