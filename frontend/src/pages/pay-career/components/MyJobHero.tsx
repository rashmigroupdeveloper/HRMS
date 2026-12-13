import { ArrowUpRight, Eye, EyeOff, Network } from 'lucide-react'
import { Link } from 'react-router'
import { EmploymentTimeline, NoticePeriod } from '@/components/JobOverview'
import { formatDate, formatMoney } from '@/lib/utils'
import { type EmployeeProfile, fullName } from '../../employees/components/labels'

// Decorative engraving, independent of compensation even when figures are visible.
function Seal() {
  return (
    <svg aria-hidden className="pay-seal" viewBox="-128 -128 256 256" fill="none" stroke="currentColor">
      {Array.from({ length: 64 }, (_, i) => (
        <ellipse key={i} cx="27" rx="92" ry="47" transform={`rotate(${i * 360 / 64})`} strokeWidth=".65" />
      ))}
      <circle r="123" strokeDasharray="1 3" strokeWidth="4" />
    </svg>
  )
}

export function MyJobHero({ e, visible, toggle }: { e: EmployeeProfile; visible: boolean; toggle: () => void }) {
  const s = e.salary
  const money = (amount: number) => formatMoney(amount, s?.currency ?? 'INR')
  return (
    <div className="career-pair">
      <section className="pay-cover" aria-label="Compensation">
        <Seal />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Annual compensation</h2>
          <button type="button" onClick={toggle} aria-controls="pay-figures" className="pay-privacy">
            {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            {visible ? 'Hide pay' : 'Show pay'}
          </button>
        </div>
        <div id="pay-figures" aria-live="polite">
          {!visible ? (
            <>
              <p className="pay-total" aria-hidden>••••••</p>
              <p className="text-sm">Pay figures are hidden on this overview.</p>
            </>
          ) : s ? (
            <>
              <p className="pay-total ess-reveal">{money(s.annualCtc + (s.performancePayAnnual ?? 0))}</p>
              <p className="text-sm">Total CTC · Effective {formatDate(s.effectiveFrom)}</p>
              <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 border-t border-white/20 pt-3 tabular-nums">
                <div><dt>Fixed</dt><dd>{money(s.annualCtc)}</dd></div>
                <div><dt>Performance pay</dt><dd>{s.performancePayAnnual ? money(s.performancePayAnnual) : '—'}</dd></div>
              </dl>
            </>
          ) : <p>No current salary on record.</p>}
        </div>
        <Link to="/ess/pay-career?view=payslips" className="inline-flex w-fit items-center gap-2 text-sm hover:underline">
          View payslips <ArrowUpRight aria-hidden className="size-4" />
        </Link>
      </section>
      <section className="career-identity surface-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{e.employeeCode} · {e.company.name}</p>
          <Link className="career-link" to={'/ess/employees?' + new URLSearchParams({ view: 'chart', code: e.employeeCode })}>
            <Network aria-hidden className="size-4" /> My reporting line
          </Link>
        </div>
        <div>
          <h2>{fullName(e)}</h2>
          <p className="text-sm">{[e.designation?.name, e.grade?.name, e.department?.name].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-4 border-t pt-4">
          <div className="min-w-0 flex-[1_1_14rem]"><EmploymentTimeline employee={e} /></div>
          <p className="text-xs text-muted-foreground">Notice period
            <span className="block text-sm text-foreground"><NoticePeriod probation={e.noticeMonthsProbation} confirmed={e.noticeMonthsConfirmed} /></span>
          </p>
        </div>
      </section>
    </div>
  )
}
