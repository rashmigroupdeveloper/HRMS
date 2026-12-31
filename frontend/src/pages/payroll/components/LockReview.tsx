import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { client } from '@/lib/orpc'
import { cn, formatDate, formatDateTime, initialsOf, todayDay } from '@/lib/utils'
import { STATUS, statusOfCode } from '@/pages/attendance/components/labels'
import { isWeekend, MONTH_MARK, type MonthMark, LOCK_CHECKS, lockCounts, REVIEW_PAGE_SIZES, REVIEW_PEOPLE, REVIEW_STILL_OPEN, DAY_EDGE, REVIEW_TABLE_BOX, REVIEW_TOTALS, SESSION_HEADS, SESSION_STATUSES, SESSIONS_HINT, SESSIONS_TITLE, SESSION_UNITS, type SessionUnit, reviewState, WEEKDAY } from './payroll-labels'

// The parts of the month's review page before locking (the user, 2026-12-18): the readiness card, the sessions card and
// everyone's month, each day's two sessions side by side. LockReviewSkeleton draws the same - change both together.

export type Checklist = Awaited<ReturnType<typeof client.attendance.locks.checklist>>
export type Review = Awaited<ReturnType<typeof client.attendance.locks.review>>
type Summary = NonNullable<Checklist['summary']>
type Sessions = Review['sessions']

const count = (n: number) => n.toLocaleString('en-IN')
// The summary (redesigned compact, the user 2026-12-18): a dark card - where the month stands, its people and what is still
// open, as a list beside the figure (one column - every check named in full, 2026-12-18) - and a light card of the month's sessions: the bar, each status on one line,
// and the "people with" chips that filter the table. LockReviewSkeleton draws the same - change both together.
export function LockReadiness({ checklist: c, summary, className }: { checklist: Checklist; summary: Summary; className?: string }) {
  const state = reviewState(c)
  const open = lockCounts(c)
  return (
    <section aria-labelledby="lock-ready-title" className={cn('crextio-dark-surface flex min-w-0 flex-col gap-3 p-4 text-hero-foreground', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <h2 id="lock-ready-title" className="flex items-center gap-2 text-sm font-medium">
          <span aria-hidden className={cn('size-2 rounded-full', state.dot)} />
          {state.label}
        </h2>
        <p className="text-xs text-hero-muted tabular-nums">
          {formatDate(c.from)} – {formatDate(c.to)} · every company
        </p>
      </div>
      <div className="flex items-stretch gap-4">
        <div className="shrink-0">
          <p className="text-xs text-hero-muted">{REVIEW_PEOPLE}</p>
          <p className="mt-1 text-4xl leading-none font-light tabular-nums">{count(summary.people)}</p>
        </div>
        <div className="min-w-0 flex-1 border-l border-hero-foreground/10 pl-4">
          <p className="text-xs text-hero-muted">{REVIEW_STILL_OPEN}</p>
          <dl className="mt-1 grid max-w-72 grid-cols-1 gap-y-0.5">
            {LOCK_CHECKS.map(([label, hint], i) => (
              <div key={label} className="flex min-w-0 items-center justify-between gap-2 text-xs" title={hint}>
                <dt className="flex min-w-0 items-center gap-1.5 text-hero-foreground/80">
                  <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', open[i] ? 'bg-warning' : 'bg-hero-foreground/20')} />
                  <span>{label}</span>
                </dt>
                <dd className={cn('text-sm tabular-nums', open[i] ? 'font-semibold text-warning' : 'text-hero-muted')}>{count(open[i]!)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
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
    </section>
  )
}

// in days: half the sessions (a day split between two statuses counts half to each) - 12.5
const inUnit = (halves: number, unit: SessionUnit) => (unit === 'DAYS' ? (halves / 2).toLocaleString('en-IN', { maximumFractionDigits: 1 }) : count(halves))

export function MonthSessions({ sessions, unit, onUnit, onlyWith, onOnlyWith, fetching, className }: { sessions: Sessions; unit: SessionUnit; onUnit: (unit: SessionUnit) => void; onlyWith: MonthMark | undefined; onOnlyWith: (mark: MonthMark | undefined) => void; fetching?: boolean; className?: string }) {
  const total = SESSION_STATUSES.reduce((n, s) => n + sessions.halves[s], 0)
  const word = unit === 'DAYS' ? 'days' : 'sessions'
  return (
    <section aria-labelledby="sessions-title" className={cn('home-panel flex min-w-0 flex-col gap-3 p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 id="sessions-title" className="flex items-center gap-1 text-sm font-medium">
          {SESSIONS_TITLE}
          <InfoTip label="About the month by status">{SESSIONS_HINT}</InfoTip>
        </h2>
        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground tabular-nums">
            <span className="text-sm font-medium text-foreground">{inUnit(total, unit)}</span> {word} worked out
          </p>
          <SegmentedControl label="Count in" value={unit} onChange={onUnit} options={SESSION_UNITS} />
        </div>
      </div>
      <div className={cn('flex flex-col gap-3', fetching && 'opacity-60 transition-opacity')}>
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={SESSION_STATUSES.map((s) => `${inUnit(sessions.halves[s], unit)} ${word} ${STATUS[s].label}`).join(', ')}>
          {SESSION_STATUSES.map((s) => sessions.halves[s] > 0 && <span key={s} className="home-grow min-w-1 rounded-full" style={{ flex: sessions.halves[s], background: `var(--day-ink-${s})` }} />)}
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {SESSION_STATUSES.map((s) => (
            <div key={s} className="flex items-center gap-1.5">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--day-ink-${s})` }} />
              <dt className="text-muted-foreground">{STATUS[s].label}</dt>
              <dd className="font-medium tabular-nums">{inUnit(sessions.halves[s], unit)}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
          <span className="mr-1 text-xs text-muted-foreground">People with</span>
          {(Object.keys(MONTH_MARK) as MonthMark[]).map((mark) => (
            <button
              key={mark}
              type="button"
              aria-pressed={onlyWith === mark}
              onClick={() => onOnlyWith(onlyWith === mark ? undefined : mark)}
              className={cn(
                'inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring lg:min-h-7',
                onlyWith === mark ? 'bg-foreground text-background' : 'bg-surface-2/80 text-foreground hover:bg-surface-2',
              )}
            >
              {MONTH_MARK[mark]}
              <span className={cn('tabular-nums', onlyWith === mark ? 'text-background/70' : 'text-muted-foreground')}>{count(sessions.peopleWith[mark])}</span>
            </button>
          ))}
        </div>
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
export function ReviewTable({ review, fetching, page }: { review: Review; fetching: boolean; page: number }) {
  const now = todayDay()
  const box = usePageFirst(page)
  return (
    <div ref={box} className={cn('overflow-auto border-y border-border/60', REVIEW_TABLE_BOX, fetching && 'opacity-60 transition-opacity')}>
      <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20 bg-surface-2 text-muted-foreground">
          <tr>
            <th rowSpan={2} scope="col" className="sticky left-0 z-30 min-w-40 border-b border-border/60 bg-surface-2 px-3 py-1 text-left font-semibold text-foreground sm:min-w-56">
              Employee
            </th>
            {REVIEW_TOTALS.map((h) => (
              <th key={h} rowSpan={2} scope="col" className="hidden border-b border-border/60 px-2 py-1 text-center font-semibold text-foreground sm:table-cell">
                {h}
              </th>
            ))}
            {review.days.map((d) => (
              <th key={d.toISOString()} colSpan={2} scope="colgroup" className={cn(DAY_EDGE, 'px-1 pt-1 text-center leading-4 font-medium whitespace-nowrap tabular-nums', isWeekend(d) && 'bg-surface-2/60', d.getTime() === now.getTime() && 'text-foreground')}>
                {d.getUTCDate()} <span className="font-normal">{WEEKDAY[d.getUTCDay()]}</span>
              </th>
            ))}
          </tr>
          <tr>
            {review.days.map((d) =>
              SESSION_HEADS.map((h, j) => (
                <th key={`${d.toISOString()}${h}`} scope="col" className={cn('w-7 border-b border-border/60 px-0 pb-1 text-center leading-4 font-normal', j === 0 && DAY_EDGE, isWeekend(d) && 'bg-surface-2/60')}>
                  {h}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {review.rows.map((r) => (
            <tr key={r.employeeCode} className="group">
              <th scope="row" className="sticky left-0 z-10 border-b border-border/50 bg-card px-3 py-0.5 text-left leading-4 font-normal group-hover:bg-surface-2">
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
                <span className="mt-0.5 block max-w-40 whitespace-normal tabular-nums sm:hidden">
                  P {r.totals.present} · A {r.totals.absent} · MP {r.totals.missedPunch} · L {r.totals.leave} · OD {r.totals.onDuty} · WO {r.totals.weeklyOff} · H {r.totals.holiday} · Late {r.totals.late}
                </span>
              </th>
              {[r.totals.present, r.totals.absent, r.totals.missedPunch, r.totals.leave, r.totals.onDuty, r.totals.weeklyOff, r.totals.holiday, r.totals.late].map((n, i) => (
                <td key={REVIEW_TOTALS[i]} className={cn('hidden border-b border-border/50 px-2 text-center tabular-nums sm:table-cell', n > 0 && REVIEW_TOTALS[i] === 'A' && 'font-semibold text-negative-ink', n > 0 && (REVIEW_TOTALS[i] === 'MP' || REVIEW_TOTALS[i] === 'Late') && 'font-semibold text-warning-ink')}>
                  {n}
                </td>
              ))}
              {r.cells.map((c, i) =>
                [true, false].map((first) => (
                  <td key={`${i}${first}`} className={cn('border-b border-border/50 p-0.5 text-center', first && DAY_EDGE)}>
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

// The page scrolls first (the user, 2026-12-18: a wheel over the table scrolled only the table while its heading was still
// low on the screen; then the page ran on past it): rolling down over the table moves the page until the block's top
// reaches the sticky top bar, then the table; rolling up, the table goes back to its first row, then the page. Both are
// moved here, not left to the browser - it keeps one wheel movement on whatever it started scrolling, so a wheel begun
// over the cards above would carry the page on. Only up-down: sideways and pinch-zoom stay the browser's; a table with
// nothing to scroll is left alone.
function usePageFirst(page: number) {
  const box = useRef<HTMLDivElement>(null)
  // another page starts at its first row
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0
  }, [page])
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || el.scrollHeight <= el.clientHeight) return
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY
      if (px > 0) {
        const block = el.closest('[data-review-block]') ?? el
        const room = block.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).getPropertyValue('--review-top')) || 0)
        const pageLeft = document.documentElement.scrollHeight - window.innerHeight - window.scrollY
        if (room > 1 && pageLeft > 1) {
          e.preventDefault()
          window.scrollBy({ top: Math.min(px, room, pageLeft) })
        } else if (el.scrollTop + el.clientHeight < el.scrollHeight - 1) {
          e.preventDefault()
          el.scrollTop += px
        }
      } else if (px < 0 && el.scrollTop > 0) {
        e.preventDefault()
        el.scrollTop += px
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  return box
}

// Under the table, always in sight (the user, 2026-12-18): which people are shown, how many a page (3,600 people - 50,
// 100 or 200 a page) and the page, chosen directly or one at a time
export function ReviewPager({ total, page, pageSize, onPage, onPageSize }: { total: number; page: number; pageSize: number; onPage: (page: number) => void; onPageSize: (size: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const first = total ? (page - 1) * pageSize + 1 : 0
  const last = Math.min(total, page * pageSize)
  const pill = '[&_select]:h-9 lg:[&_select]:h-8 [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-surface-2 [&_select]:text-xs'
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground tabular-nums">
        {count(first)}–{count(last)} of {count(total)}
      </span>
      <NativeSelect className={pill} aria-label="People a page" value={String(pageSize)} onChange={(e) => onPageSize(Number(e.target.value))}>
        {REVIEW_PAGE_SIZES.map((n) => (
          <NativeSelectOption key={n} value={String(n)}>
            {n} a page
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Button variant="secondary" size="icon" className="size-9 rounded-full lg:size-8" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft />
      </Button>
      <NativeSelect className={pill} aria-label="Page" value={String(page)} onChange={(e) => onPage(Number(e.target.value))}>
        {Array.from({ length: pages }, (_, i) => (
          <NativeSelectOption key={i} value={String(i + 1)}>
            Page {i + 1} of {pages}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Button variant="secondary" size="icon" className="size-9 rounded-full lg:size-8" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        <ChevronRight />
      </Button>
    </nav>
  )
}

// The key under the table: each status's code and colour, NS, late and HR's correction
export function ReviewKey() {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-foreground/75">
      <li className="col-span-2 font-medium">I first half · II second half</li>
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
