import { Banknote, Building2, Layers, Users } from 'lucide-react'
import type { CSSProperties } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { formatMoney } from '@/lib/utils'
import { MONTH_FIGURES, MONTH_STATES, NET_HINT, NET_PAY } from './payroll-labels'
import { compactRupees, count, type PayMonth, peopleOf, plural, rowsOf, type State, stateOf } from './payroll-month'

const STATES: State[] = ['FINAL', 'APPROVAL', 'DRAFT', 'NONE']

// The pay month in one line (2026-12-31): its people as a strip - whose pay is final, waiting for approval, in a draft or
// has no run yet - and its figures. By people, not companies: a company of 2,000 is not one of 5. `totals`: the
// month's runs apart from the regular ones, and what all its runs pay out; `money`: the viewer may see salaries, so the
// net pay is the first figure ("-" while there is none to show). Keep MonthHeadlineSkeleton in step.
export function MonthHeadline({ month, totals, money }: { month: PayMonth; totals: { others: number; open: number; netPay: number | null } | undefined; money: boolean }) {
  const { rows } = rowsOf(month)
  const people = rows.reduce((n, r) => n + peopleOf(r), 0)
  const parts = STATES.map((state) => {
    const of = rows.filter((r) => stateOf(r.run) === state)
    return { state, companies: of.length, people: of.reduce((n, r) => n + peopleOf(r), 0) }
  }).filter((p) => p.companies > 0)
  // nobody to count by (the rolls cannot be read and there is no run): by companies
  const share = (p: (typeof parts)[number]) => (people ? (p.people * 100) / people : (p.companies * 100) / rows.length)
  const percent = (value: number) => (value > 0 && value < 1 ? '<1' : value > 99 && value < 100 ? '>99' : String(Math.round(value)))
  const figures = [
    { icon: Users, value: count(people), of: null },
    { icon: Building2, value: count(parts.find((p) => p.state === 'FINAL')?.companies ?? 0), of: count(rows.length) },
    { icon: Layers, value: totals === undefined ? '—' : count(totals.others), of: null },
  ]
  const net = totals?.netPay ?? null
  const short = net === null ? null : compactRupees(net)
  const final = !totals?.open && rows.every((r) => r.run?.status === 'FINALISED')
  return (
    <div className="grid min-w-0 items-end gap-x-[5vw] gap-y-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      {parts.length ? (
        <ul className="pay-strip min-w-0 lg:max-w-[46rem]" aria-label="Where the month’s pay stands, by people">
          {parts.map((p) => (
            <li key={p.state} style={{ '--share': Math.max(share(p), 1) } as CSSProperties} title={`${MONTH_STATES[p.state]}: ${plural(p.people, 'person', 'people')}, ${plural(p.companies, 'company', 'companies')}`}>
              <span className="block truncate pl-2 text-xs">{MONTH_STATES[p.state]}</span>
              <b className="pay-fill tabular-nums" data-state={p.state}>
                <span>
                  {count(p.people)}
                  <small> {p.people === 1 ? 'person' : 'people'}</small>
                </span>
                {parts.length > 1 && <small>{percent(share(p))}%</small>}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No regular run in this month.</p>
      )}
      <ul className="pay-figures">
        {money && (
          <li data-net style={{ '--i': 0 } as CSSProperties}>
            <Banknote aria-hidden strokeWidth={1.5} />
            <strong title={net === null ? undefined : formatMoney(net, 'INR')}>
              {short ? (
                <>
                  <span className="sr-only">{formatMoney(net!, 'INR')}</span>
                  <span aria-hidden>
                    <small>₹</small>
                    {short.value}
                    {short.unit && <small> {short.unit}</small>}
                  </span>
                </>
              ) : (
                '—'
              )}
            </strong>
            <span className="flex items-center gap-1">
              {net === null || final ? NET_PAY : `${NET_PAY} so far`}
              <InfoTip label="About the net pay" className="-my-1.5">
                {net !== null && <span className="mb-1 block font-medium tabular-nums">{formatMoney(net, 'INR')}</span>}
                {NET_HINT}
              </InfoTip>
            </span>
          </li>
        )}
        {figures.map(({ icon: Icon, value, of }, i) => (
          <li key={MONTH_FIGURES[i]} style={{ '--i': i + 1 } as CSSProperties}>
            <Icon aria-hidden strokeWidth={1.5} />
            <strong>
              {value}
              {of !== null && <small>/{of}</small>}
            </strong>
            <span>{MONTH_FIGURES[i]}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
