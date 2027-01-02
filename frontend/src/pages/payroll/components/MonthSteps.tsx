import type { ReactNode } from 'react'
import { formatDate, formatDateTime } from '@/lib/utils'
import { MONTH_STEPS, STEPS_HINT, STEPS_TITLE, reviewPath } from './payroll-labels'
import { type CompanyMonth, type PayMonth, STEP_ICONS, count, plural, rowsOf, stepsDone } from './payroll-month'
import { StepButton, StepsCard } from './StepsCard'

const when = (date: Date | null | undefined, words: string) => (date ? `${words} ${formatDate(date)}` : null)

// The month's six steps on the page's one charcoal card (2026-12-31; Crextio's "Onboarding Task 2/8"): lock
// the attendance, then - over every company with people - create runs, close inputs, work out pay, approve, release
// payslips. The
// first step someone can do now is lit and carries the page's one gold button, going to the exact place: the month's lock
// review, a new run for a company, the run that waits, Approvals. Counts and dates only, never an amount.
// `lockableFrom`: when the month may be locked, for a viewer of the lock (null = now, undefined = not known; `lockPending`:
// still being read - no lock button until then).
export function MonthSteps({ month, over, lockableFrom, lockPending, seesLock, canLock, seesPayments, onCreate, className }: {
  month: PayMonth; over: boolean; lockableFrom: Date | null | undefined; lockPending: boolean; seesLock: boolean; canLock: boolean; seesPayments: boolean; onCreate?: (companyId: number) => void; className?: string
}) {
  const { rows } = rowsOf(month)
  const all = rows.length
  const one = all === 1 ? rows[0]!.run : undefined
  const done = rows.map((r) => stepsDone(r.run))
  const counts = [rows.filter((r) => r.run).length, ...[0, 1, 2, 3].map((i) => done.filter((d) => d[i]).length)]
  const waiting = rows.filter((r) => r.run?.status === 'IN_APPROVAL').length
  const steps = MONTH_STEPS.map((label, i) => (i === 0 ? { label, done: month.locked, n: null } : { label, done: all > 0 && counts[i - 1] === all, n: counts[i - 1]! }))
  const finished = steps.filter((s) => s.done).length
  // the company that step i is about: the first whose own next step it is - the rows are in the steps' order, so it is the
  // first on the page's list too (for the approval: a run to send before one its approvers have; for a new run: a company
  // the viewer may create one for)
  const at = (i: number) => rows.filter((r, n) => (r.run ? done[n]!.indexOf(false) === i - 2 : i === 1))
  const first = (i: number): CompanyMonth | undefined => at(i).find((r) => r.run || r.canCreate) ?? at(i)[0]
  // what someone can do now: the lock once the month is over and its regularization windows have passed (for those who see
  // it); a company step only where a company has come to it - and pay only from locked attendance
  const ready = (i: number) => (i === 0 ? over && !lockableFrom && seesLock : !!first(i) && (i !== 3 || month.locked))
  const open = steps.findIndex((s, i) => !s.done && ready(i))
  const now = open === -1 ? steps.findIndex((s) => !s.done) : open
  const period = { year: month.month.getUTCFullYear(), month: month.month.getUTCMonth() + 1 }

  // one company says when it was done; several, how many
  const dates = [when(one?.createdAt, 'Created'), when(one?.inputsClosedAt, 'Closed'), when(one?.computedAt, 'Worked out'), when(one?.finalisedAt, 'Final since'), when(one?.payslipsReleasedAt, 'Released')]
  const text = (i: number): string => {
    if (i === 0) return month.locked ? 'One lock for every company' : !over ? 'The month is not over yet' : lockableFrom ? `Can be locked from ${formatDateTime(lockableFrom)}` : 'Open - days can still change'
    if (!all) return 'No company yet'
    const n = counts[i - 1]!
    if (i === 3 && !month.locked && n < all) return 'Waits for the attendance lock'
    if (all === 1) return n ? (dates[i - 1] ?? 'Done') : i === 4 && waiting ? 'Waiting for approval' : 'Not yet'
    if (i === 4 && waiting) return `${count(n)} of ${count(all)} · ${count(waiting)} waiting for approval`
    return n === all ? `All ${plural(all, 'company', 'companies')}` : `${count(n)} of ${plural(all, 'company', 'companies')}`
  }

  const go = (to: string, words: string): ReactNode => <StepButton to={to}>{words}</StepButton>
  const action = (i: number): ReactNode => {
    if (i === 0) return seesLock && !lockPending && !month.locked && over ? go(reviewPath(period), canLock && !lockableFrom ? 'Review and lock' : 'Review the month') : null
    const row = first(i)
    if (i === 1)
      return onCreate && row?.canCreate ? <StepButton onClick={() => onCreate(row.company.id)}>Create {row.company.code} run</StepButton> : null
    if (!row?.run) return null
    if (i === 4 && row.run.status === 'IN_APPROVAL') return go('/manage/approvals', 'Open approvals')
    return go(`/manage/payroll/${row.run.id}${i === 2 ? '?tab=inputs' : ''}`, `Open ${row.company.code} run`)
  }

  return (
    <StepsCard
      title={STEPS_TITLE}
      hint={STEPS_HINT}
      sub={`${formatDate(month.from)} – ${formatDate(month.to)}`}
      steps={steps.map((s, i) => ({ label: s.label, icon: STEP_ICONS[i]!, done: s.done, text: text(i), share: s.n && all ? (s.n * 100) / all : 0, action: i === now && action(i) }))}
      now={now}
      foot={finished === steps.length && seesPayments && go('/manage/salary-payments', 'Open salary payments')}
      className={className}
    />
  )
}
