import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import { RUN_FIGURES } from './payroll-labels'
import { count, plural } from './payroll-month'
import { RUN_FIGURE_ICONS, type RunView } from './run-steps'

// The run in one line (2027-01-02): its people as a strip - whose pay is worked out (filled as the run's own state is on the
// Payroll page: hatched a draft, gold in approval, charcoal final), whose payment or whole salary HR holds, whose pay cannot
// be worked out - and its figures, each opening the tab or the people it counts. A settlement is one person: neither (its
// tabs and steps carry the counts).
// Keep RunHeadlineSkeleton in step.
export function RunHeadline({ run, onReveal }: { run: RunView; onReveal: () => void }) {
  if (run.kind === 'SETTLEMENT') return null
  const draft = run.status === 'DRAFT'
  const left = run.peopleLeftOut ?? run.heldPeople.filter((p) => p.what === 'SALARY').length
  const waiting = run.heldPeople.filter((p) => p.what === 'PAYMENT').length
  const stuck = run.peopleHeld ?? 0
  const again = run.peopleToWorkOutAgain ?? 0
  const rest = run.people - left - stuck - again
  // (the list of those without pay has both: with some of each, one part that counts them all - the step says which)
  const both = stuck > 0 && again > 0
  // (a held payment is worked out with everyone; it is counted once, as held)
  const paid = run.computedAt ? Math.max(0, rest - waiting) : 0
  const parts = [
    { key: 'PAID', label: run.status === 'FINALISED' ? 'Approved' : run.status === 'IN_APPROVAL' ? 'In approval' : 'Worked out', n: paid, state: run.status === 'FINALISED' ? 'FINAL' : run.status === 'IN_APPROVAL' ? 'APPROVAL' : 'DRAFT', show: null },
    { key: 'TODO', label: 'To work out', n: !run.computedAt ? run.people - left - waiting : both ? 0 : again, state: 'NONE', show: again ? 'PAY_NOT_WORKED_OUT' : null },
    { key: 'STUCK', label: both ? 'Not worked out' : 'Needs a fix', n: both ? stuck + again : stuck, state: 'STUCK', show: 'PAY_NOT_WORKED_OUT' },
    { key: 'WAIT', label: 'Payment held', n: waiting, state: 'WAIT', show: `MANUAL_HOLD${left ? '&held=PAYMENT' : ''}` },
    { key: 'OUT', label: 'Salary held', n: left, state: 'OUT', show: `MANUAL_HOLD${waiting ? '&held=SALARY' : ''}` },
  ].filter((p) => p.n > 0)
  const figures = [
    { value: count(run.people), of: null, to: '?tab=people', shown: true },
    { value: run.peopleWithUnpaidDays === null ? '—' : count(run.peopleWithUnpaidDays), of: null, to: '?tab=people&show=UNPAID_DAYS', shown: run.kind === 'REGULAR' || run.kind === 'HELD' },
    { value: count(run.inputs), of: null, to: '?tab=inputs', shown: true },
    // (worked out with the pay, while the run is a draft)
    { value: run.computedAt ? count(run.openWarnings) : '—', of: null, to: '?tab=checks', shown: draft },
    { value: count(run.payments?.paid ?? 0), of: count(run.payments?.total ?? 0), to: `/manage/salary-payments?company=${run.company.id}&run=${run.id}`, shown: !!run.payments },
  ]
  // figures of a big run take the strip's room: they are drawn smaller (payroll-desk.css) - by its people, so they keep
  // their size as the run goes from a draft to paid
  const wide = run.people > 499
  return (
    <div className="grid min-w-0 items-end gap-x-[3vw] gap-y-4 xl:grid-cols-[minmax(min-content,1fr)_auto]">
      {parts.length > 0 ? (
        <ul className="pay-strip run-strip min-w-0 xl:max-w-[46rem]" aria-label="The run’s people by where their pay stands">
          {parts.map((p) => {
            const inside = (
              <>
                <span className="block truncate pl-2 text-xs">{p.label}</span>
                <b className="pay-fill tabular-nums" data-state={p.state}>
                  <span>
                    {count(p.n)}
                    <small> {p.n === 1 ? 'person' : 'people'}</small>
                  </span>
                </b>
              </>
            )
            return (
              <li key={p.key} style={{ '--share': Math.max((p.n * 100) / run.people, 1), '--word': `${p.label.length * 0.39 + 0.7}rem` } as CSSProperties} title={`${p.label}: ${plural(p.n, 'person', 'people')}`}>
                {p.show ? (
                  <Link to={`?tab=people&show=${p.show}`} onClick={onReveal} className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {inside}
                  </Link>
                ) : (
                  inside
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <span />
      )}
      <ul className="pay-figures run-figures" data-long={wide || undefined}>
        {figures.map(({ value, of, to, shown }, i) => {
          const Icon = RUN_FIGURE_ICONS[i]!
          return (
            shown && (
              <li key={RUN_FIGURES[i]} style={{ '--i': i } as CSSProperties}>
                <Icon aria-hidden strokeWidth={1.5} />
                <strong>
                  {value}
                  {of !== null && <small>/{of}</small>}
                </strong>
                <span>
                  <Link to={to} onClick={to.startsWith('?') ? onReveal : undefined} className="underline-offset-4 outline-none after:absolute after:-inset-1 after:rounded-2xl hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring">
                    {RUN_FIGURES[i]}
                  </Link>
                </span>
              </li>
            )
          )
        })}
      </ul>
    </div>
  )
}
