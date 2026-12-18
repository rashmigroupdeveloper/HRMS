import { InfoTip } from '@/components/InfoTip'
import type { client } from '@/lib/orpc'
import { cn, formatDate, formatDateTime, initialsOf, todayDay } from '@/lib/utils'
import { STATUS, statusOfCode } from '@/pages/attendance/components/labels'
import { isWeekend, MONTH_MARK, type MonthMark, LOCK_CHECKS, REVIEW_PEOPLE, REVIEW_STILL_OPEN, REVIEW_TOTALS, SESSION_HEADS, SESSION_STATUSES, SESSIONS_HINT, SESSIONS_TITLE, reviewState, WEEKDAY } from './payroll-labels'

// The parts of the month's review page before locking (the user, 2026-12-18): the readiness card, the sessions card and
// everyone's month, each day's two sessions side by side. LockReviewSkeleton draws the same - change both together.

export type Checklist = Awaited<ReturnType<typeof client.attendance.locks.checklist>>
export type Review = Awaited<ReturnType<typeof client.attendance.locks.review>>
type Summary = NonNullable<Checklist['summary']>

const count = (n: number) => n.toLocaleString('en-IN')
// The dark card: where the month stands, its people, and what is still open in it
export function LockReadiness({ checklist: c, summary, className }: { checklist: Checklist; summary: Summary; className?: string }) {
  const state = reviewState(c)
  const open = [c.missedPunches, c.regularizationsWaiting, c.pendingShiftChanges, c.unmatchedPunches]
  return (
    <section aria-labelledby="lock-ready-title" className={cn('crextio-dark-surface flex min-w-0 flex-col justify-between gap-4 p-5 text-hero-foreground', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h2 id="lock-ready-title" className="flex items-center gap-2 text-sm font-medium">
          <span aria-hidden className={cn('size-2 rounded-full', state.dot)} />
          {state.label}
        </h2>
        <p className="text-xs text-hero-muted tabular-nums">
          {formatDate(c.from)} – {formatDate(c.to)} · every company
        </p>
      </div>
      <div>
        <p className="text-xs font-medium text-hero-muted">{REVIEW_PEOPLE}</p>
        <p className="crextio-display mt-1 tabular-nums">{count(summary.people)}</p>
      </div>
      <div className="space-y-3">
        <p className="text-xs font-medium text-hero-muted">{REVIEW_STILL_OPEN}</p>
        <dl className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-4">
          {LOCK_CHECKS.map(([label, hint], i) => (
            <div key={label} className="flex min-w-0 flex-col" title={hint}>
              <dt className="order-2 mt-1 flex items-center gap-1.5 text-xs text-hero-muted">
                <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', open[i] ? 'bg-warning' : 'bg-hero-foreground/20')} />
                {label}
              </dt>
              <dd className="order-1 text-2xl leading-none font-light tabular-nums">{count(open[i]!)}</dd>
            </div>
          ))}
        </dl>
        {/* why it cannot be locked yet - the reason the Lock button is off */}
        {(c.lockableFrom || c.recalculations > 0 || c.locked) && (
          <p role={c.locked ? undefined : 'status'} className="text-xs text-hero-muted">
            {c.locked
              ? 'Locked - nothing in it changes until it is opened again.'
              : c.lockableFrom
                ? `Its last days can still be regularized - it can be locked from ${formatDateTime(c.lockableFrom)}.`
                : 'Its attendance is still being recalculated, or that failed (see the top of Attendance setup) - it can be locked once that is done.'}
          </p>
        )}
      </div>
    </section>
  )
}

// The light card: the month's sessions by status, and how many people have each mark - choosing one lists only them
export function MonthSessions({ summary, onlyWith, onOnlyWith, className }: { summary: Summary; onlyWith: MonthMark | undefined; onOnlyWith: (mark: MonthMark | undefined) => void; className?: string }) {
  const total = SESSION_STATUSES.reduce((n, s) => n + summary.halves[s], 0)
  return (
    <section aria-labelledby="sessions-title" className={cn('home-panel flex min-w-0 flex-col gap-4 p-5', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="sessions-title" className="flex items-center gap-2 text-xl font-medium tracking-tight">
          {SESSIONS_TITLE}
          <InfoTip label="About the sessions">{SESSIONS_HINT}</InfoTip>
        </h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          <span className="text-2xl font-light text-foreground">{count(total)}</span> worked out
        </p>
      </div>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={SESSION_STATUSES.map((s) => `${summary.halves[s]} ${STATUS[s].label}`).join(', ')}>
        {SESSION_STATUSES.map((s) => summary.halves[s] > 0 && <span key={s} className="home-grow min-w-1 rounded-full" style={{ flex: summary.halves[s], background: `var(--day-ink-${s})` }} />)}
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-4 xl:grid-cols-7">
        {SESSION_STATUSES.map((s) => (
          <div key={s} className="flex min-w-0 flex-col">
            <dt className="order-2 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--day-ink-${s})` }} />
              {STATUS[s].label}
            </dt>
            <dd className="order-1 text-lg leading-tight tabular-nums">{count(summary.halves[s])}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
        <span className="mr-1 text-xs font-medium text-muted-foreground">People with</span>
        {(Object.keys(MONTH_MARK) as MonthMark[]).map((mark) => (
          <button
            key={mark}
            type="button"
            aria-pressed={onlyWith === mark}
            onClick={() => onOnlyWith(onlyWith === mark ? undefined : mark)}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              onlyWith === mark ? 'bg-foreground text-background' : 'bg-surface-2/80 text-foreground hover:bg-surface-2',
            )}
          >
            {MONTH_MARK[mark]}
            <span className={cn('tabular-nums', onlyWith === mark ? 'text-background/70' : 'text-muted-foreground')}>{count(summary.peopleWith[mark])}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

// A session's box: its code in its status's colour on a soft tint (the attendance day colours); late on the first session
// rings it, HR's correction underlines it; NS a past working day not settled yet
function Session({ cell, first, day }: { cell: Review['rows'][number]['cells'][number]; first: boolean; day: Date }) {
  const code = first ? cell.first : cell.second
  const which = first ? 'first session' : 'second session'
  if (!code && !cell.unsettled) return null
  if (!code) {
    return (
      <span title={`${formatDate(day)}, ${which}: not settled yet`} className="u-hatch grid h-6 min-w-6 place-items-center rounded-md bg-surface-2/80 px-0.5 font-semibold text-muted-foreground ring-1 ring-border/80 ring-inset">
        NS
      </span>
    )
  }
  const status = STATUS[statusOfCode(code)]
  return (
    <span
      title={[`${formatDate(day)}, ${which}: ${statusOfCode(code) === 'LEAVE' ? `${status.label} (${code})` : status.label}`, first && cell.late && 'late', cell.corrected && 'corrected by HR'].filter(Boolean).join(' · ')}
      className={cn('grid h-6 min-w-6 place-items-center rounded-md px-0.5 font-semibold whitespace-nowrap', status.cell, first && cell.late && 'ring-1 ring-negative-ink/60 ring-inset', cell.corrected && 'underline')}
    >
      {code}
    </span>
  )
}

// Everyone's month: one row a person, each day's two sessions side by side (the user's choice), the month's totals first
export function ReviewTable({ review, fetching }: { review: Review; fetching: boolean }) {
  const now = todayDay()
  return (
    <div className={cn('max-h-[70vh] overflow-auto border-y border-border/60', fetching && 'opacity-60 transition-opacity')}>
      <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20 bg-surface-2 text-muted-foreground">
          <tr>
            <th rowSpan={2} scope="col" className="sticky left-0 z-30 min-w-40 border-b border-border/60 bg-surface-2 px-3 py-2 text-left font-semibold text-foreground sm:min-w-56">
              Employee
            </th>
            {REVIEW_TOTALS.map((h) => (
              <th key={h} rowSpan={2} scope="col" className="hidden border-b border-border/60 px-2 py-2 text-center font-semibold text-foreground sm:table-cell">
                {h}
              </th>
            ))}
            {review.days.map((d) => (
              <th key={d.toISOString()} colSpan={2} scope="colgroup" className={cn('border-b border-l border-border/60 px-1 pt-1.5 pb-0.5 text-center font-medium tabular-nums', isWeekend(d) && 'bg-surface-2/60', d.getTime() === now.getTime() && 'text-foreground')}>
                {d.getUTCDate()}
                <span className="block font-normal">{WEEKDAY[d.getUTCDay()]}</span>
              </th>
            ))}
          </tr>
          <tr>
            {review.days.map((d) =>
              SESSION_HEADS.map((h, j) => (
                <th key={`${d.toISOString()}${h}`} scope="col" className={cn('w-7 border-b border-border/60 px-0 pb-1 text-center font-normal', j === 0 && 'border-l', isWeekend(d) && 'bg-surface-2/60')}>
                  {h}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {review.rows.map((r) => (
            <tr key={r.employeeCode} className="group">
              <th scope="row" className="sticky left-0 z-10 border-b border-border/50 bg-card px-3 py-1.5 text-left font-normal group-hover:bg-surface-2">
                <span className="flex items-center gap-2">
                  <span aria-hidden className="hidden size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold sm:grid">{initialsOf(r.name)}</span>
                  <span className="min-w-0">
                    <span className="block max-w-44 truncate font-medium text-foreground">{r.name}</span>
                    <span className="block max-w-44 truncate text-muted-foreground">
                      {r.employeeCode} · {r.company}
                      {r.department ? ` · ${r.department}` : ''}
                    </span>
                  </span>
                </span>
                <span className="mt-1 block max-w-40 whitespace-normal tabular-nums sm:hidden">
                  P {r.totals.present} · A {r.totals.absent} · MP {r.totals.missedPunch} · L {r.totals.leave} · OD {r.totals.onDuty} · Late {r.totals.late}
                </span>
              </th>
              {[r.totals.present, r.totals.absent, r.totals.missedPunch, r.totals.leave, r.totals.onDuty, r.totals.late].map((n, i) => (
                <td key={REVIEW_TOTALS[i]} className={cn('hidden border-b border-border/50 px-2 text-center tabular-nums sm:table-cell', n > 0 && i === 1 && 'font-semibold text-negative-ink', n > 0 && (i === 2 || i === 5) && 'font-semibold text-warning-ink')}>
                  {n}
                </td>
              ))}
              {r.cells.map((c, i) =>
                [true, false].map((first) => (
                  <td key={`${i}${first}`} className={cn('border-b border-border/50 p-0.5 text-center', first && 'border-l border-l-border/60')}>
                    <Session cell={c} first={first} day={review.days[i]!} />
                  </td>
                )),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// The key under the table: each status's code and colour, NS, late and HR's correction
export function ReviewKey() {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-foreground/75">
      <li className="flex items-center gap-1.5 font-medium">I first half · II second half</li>
      {SESSION_STATUSES.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span className={cn('min-w-6 rounded-md px-1 py-0.5 text-center font-semibold', STATUS[s].cell)}>{s === 'LEAVE' ? 'CL' : STATUS[s].short}</span>
          {s === 'LEAVE' ? 'Leave (its type)' : STATUS[s].label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="u-hatch min-w-6 rounded-md bg-surface-2/80 px-1 py-0.5 text-center font-semibold text-muted-foreground ring-1 ring-border/80 ring-inset">NS</span>
        Not settled yet
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-4 rounded-md ring-1 ring-negative-ink/60 ring-inset" />
        Late
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="font-semibold underline">P</span>
        Corrected by HR
      </li>
    </ul>
  )
}
