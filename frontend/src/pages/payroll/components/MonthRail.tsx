import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from 'react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { MonthRailSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { cn, formatMoney } from '@/lib/utils'
import { MONTH_STATES, RAIL_HINT, RAIL_TITLE, monthLabel } from './payroll-labels'
import { addMonths, count, type MonthCounts, plural, shortMonth, type State } from './payroll-month'

const KEY: State[] = ['FINAL', 'APPROVAL', 'DRAFT', 'NONE']

// Twelve pay months as capsules (2026-12-31; Crextio's week of hours): the height is the people in the companies' regular
// runs, the parts where those runs stand - final at the foot, then in approval, then drafts; the month to pay now shows
// its people without a run as an outline. A month with only other runs says how many; one with nothing is a dot and cannot
// be chosen. On a phone the months scroll sideways, the chosen one in view. `waiting`: people of the due month with no
// run yet.
export function MonthRail({ from, months, chosen, due, waiting, pending, error, onPick, onPeek, controls, className }: {
  from: Date | undefined; months: MonthCounts[] | undefined; chosen: Date | null; due: Date | undefined; waiting: number; pending: boolean; error: unknown
  onPick: (month: Date) => void; onPeek: (month: Date) => void; controls: ReactNode; className?: string
}) {
  const bars = Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(from ?? new Date(0), i)
    const counts = months?.find((m) => m.payMonth.getTime() === month.getTime())
    const isDue = month.getTime() === due?.getTime()
    const parts = [
      { state: 'FINAL' as const, people: counts?.regular.FINALISED.people ?? 0, runs: counts?.regular.FINALISED.runs ?? 0 },
      { state: 'APPROVAL' as const, people: counts?.regular.IN_APPROVAL.people ?? 0, runs: counts?.regular.IN_APPROVAL.runs ?? 0 },
      { state: 'DRAFT' as const, people: counts?.regular.DRAFT.people ?? 0, runs: counts?.regular.DRAFT.runs ?? 0 },
      { state: 'NONE' as const, people: isDue ? waiting : 0, runs: isDue && waiting ? 1 : 0 },
    ].filter((p) => p.runs > 0)
    return { month, isDue, others: counts?.other.runs ?? 0, netPay: counts?.netPay ?? null, parts, people: parts.reduce((n, p) => n + p.people, 0), ahead: !!due && month > due }
  })
  const most = Math.max(1, ...bars.map((b) => b.people))
  const list = useRef<HTMLUListElement>(null)
  const start = from?.getTime(), picked = chosen?.getTime()
  useLayoutEffect(() => {
    const ul = list.current
    const at = ul?.querySelector('[aria-pressed=true]')?.parentElement ?? ul?.lastElementChild
    if (ul && at instanceof HTMLElement) ul.scrollLeft = at.offsetLeft - (ul.clientWidth - at.offsetWidth) / 2
  }, [start, picked, pending])
  return (
    <section aria-labelledby="rail-title" className={cn('home-panel min-w-0 p-5 pb-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 max-sm:w-full">
          <h2 id="rail-title" className="flex items-center gap-1 text-xl font-medium tracking-tight">
            {RAIL_TITLE}
            <InfoTip label="About the pay months">{RAIL_HINT}</InfoTip>
          </h2>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="What the parts mean">
            {KEY.map((state) => (
              <li key={state} className="flex items-center gap-1.5">
                <i aria-hidden className="pay-fill block h-2.5 w-4 rounded-full" data-state={state} />
                {MONTH_STATES[state]}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">{controls}</div>
      </div>
      <FormError error={error} />
      {pending || !from ? (
        <MonthRailSkeleton from={from} />
      ) : (
        <ul ref={list} className="pay-months mt-3">
          {bars.map((b, i) => {
            const words = b.parts.map((p) => `${MONTH_STATES[p.state].toLowerCase()} ${plural(p.people, 'person', 'people')}`)
            if (b.others) words.push(plural(b.others, 'other run', 'other runs'))
            // (only for someone who may see the salaries)
            if (b.netPay !== null) words.push(`net pay ${formatMoney(b.netPay, 'INR')}`)
            return (
              <li key={b.month.getTime()}>
                <button
                  type="button"
                  disabled={!b.parts.length && !b.others && !b.isDue}
                  aria-pressed={b.month.getTime() === chosen?.getTime()}
                  aria-label={`${monthLabel(b.month)}: ${words.join(', ') || (b.ahead ? 'not over yet' : 'no runs')}`}
                  title={words.length ? `${monthLabel(b.month)}: ${words.join(', ')}` : undefined}
                  onClick={() => onPick(b.month)}
                  onPointerEnter={() => onPeek(b.month)}
                  onFocus={() => onPeek(b.month)}
                  className="outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="self-end leading-none tabular-nums">
                    {b.people > 0 ? count(b.people) : b.others > 0 ? `${count(b.others)} other` : null}
                  </span>
                  <span className="pay-bar" style={{ '--i': i, height: b.parts.length ? `${Math.max((b.people * 100) / most, 14)}%` : undefined } as CSSProperties}>
                    {b.parts.map((p) => (
                      <i key={p.state} className="pay-fill" data-state={p.state} style={{ flexGrow: Math.max(p.people, 1) }} />
                    ))}
                    {!b.parts.length && <i className="pay-dot" />}
                  </span>
                  <span className={cn(b.month.getTime() === chosen?.getTime() && 'font-medium')}>{shortMonth(b.month)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
