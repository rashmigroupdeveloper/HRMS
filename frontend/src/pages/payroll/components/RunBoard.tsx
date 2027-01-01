import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { RunRowsSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { Button } from '@/components/ui/button'
import type { client } from '@/lib/orpc'
import { cn, formatDate } from '@/lib/utils'
import { BOARD_TITLE, COMPANIES_HINT, RUNS_HINT, RUNS_TITLE, monthLabel } from './payroll-labels'
import { count, type PayMonth, plural, type Run, RUNS_PAGE, rowsOf } from './payroll-month'
import { RunRow, RunRowHead } from './RunRow'

type List = Awaited<ReturnType<typeof client.payroll.list>>

function Board({ title, total, hint, controls, children, className }: { title: string; total?: number; hint: string; controls: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby="board-title" className={cn('home-panel min-w-0 px-3 py-5', className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-2">
        <h2 id="board-title" className="flex items-center gap-1 text-xl font-medium tracking-tight">
          {title}
          {total !== undefined && <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{count(total)}</span>}
          <InfoTip label={`About ${title.toLowerCase()}`}>{hint}</InfoTip>
        </h2>
        {controls}
      </div>
      {children}
    </section>
  )
}

// The pay month's companies (2026-12-31): each one's people, its run's four steps and where it stands - the one furthest
// behind on top, "+" where the month to pay now has no run yet. `companyId`: only that company. `money`: with the net pay,
// for someone who may see salaries.
export function CompanyBoard({ month, companyId, pending, controls, money, onCreate, className }: { month: PayMonth | undefined; companyId?: number; pending: boolean; controls: ReactNode; money: boolean; onCreate?: (companyId: number) => void; className?: string }) {
  const [everyone, setEveryone] = useState(false)
  const all = month && rowsOf(month)
  const only = (list: NonNullable<typeof all>['rows']) => (companyId ? list.filter((r) => r.company.id === companyId) : list)
  const rows = all ? only(all.rows) : [], empty = all ? only(all.empty) : []
  // a company chosen that has nobody and no run is shown all the same
  const shown = everyone || (companyId && !rows.length) ? [...rows, ...empty] : rows
  return (
    <Board title={BOARD_TITLE} total={month && shown.length} hint={COMPANIES_HINT} controls={controls} className={className}>
      {(pending || shown.length > 0) && <RunRowHead money={money} />}
      {pending && <RunRowsSkeleton money={money} />}
      {month && !shown.length && <p className="px-2 py-4 text-sm text-muted-foreground">{month.due && !companyId ? 'Nobody is on the rolls of these companies.' : `No regular run for ${monthLabel(month.month)}.`}</p>}
      {month && shown.length > 0 && (
        <ul className="divide-y divide-border/50">
          {shown.map((r) => (
            <li key={r.company.id}>
              <RunRow company={r.company} run={r.run} rolls={r.people} month={month.month} period={month} money={money} onCreate={r.canCreate && onCreate ? () => onCreate(r.company.id) : undefined} />
            </li>
          ))}
        </ul>
      )}
      {!companyId && empty.length > 0 && (
        <button type="button" aria-expanded={everyone} onClick={() => setEveryone((v) => !v)} className="mt-1 ml-2 flex min-h-9 items-center rounded-full text-xs text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {everyone ? 'Fold the companies with nobody on the rolls' : `${plural(empty.length, 'more company', 'more companies')} with nobody on the rolls`}
        </button>
      )}
    </Board>
  )
}

// Every run of the months on show, of all companies or one - regular runs and all the others alike - under
// a line per pay month, newest first, 25 a page (the whole-year list the page always had). `byMonth`: one company's
// history - a row a run, named by its pay month, with no lines between.
export function AllRunsBoard({ data, byMonth, pending, error, page, onPage, empty, controls, money, className }: { data: List | undefined; byMonth: boolean; pending: boolean; error: unknown; page: number; onPage: (page: number) => void; empty: ReactNode; controls: ReactNode; money: boolean; className?: string }) {
  const groups: { month: Date; runs: Run[] }[] = []
  for (const r of data?.items ?? []) {
    const last = groups.at(-1)
    if (last && last.month.getTime() === r.payMonth.getTime()) last.runs.push(r)
    else groups.push({ month: r.payMonth, runs: [r] })
  }
  return (
    <Board title={RUNS_TITLE} total={data?.total} hint={RUNS_HINT} controls={controls} className={className}>
      <FormError error={error} />
      {(pending || !!data?.total) && <RunRowHead byMonth={byMonth} money={money} />}
      {pending && <RunRowsSkeleton months={!byMonth} byMonth={byMonth} money={money} />}
      {data?.total === 0 && <div className="px-2 py-4 text-sm text-muted-foreground">{empty}</div>}
      {byMonth && !!data?.items.length && (
        <ul className="divide-y divide-border/50">
          {data.items.map((r) => (
            <li key={r.id}>
              <RunRow company={r.company} run={r} month={r.payMonth} byMonth money={money} />
            </li>
          ))}
        </ul>
      )}
      {!byMonth && groups.map(({ month, runs }) => {
        const first = runs.find((r) => r.kind === 'REGULAR') ?? runs[0]!
        const counts = data!.months.find((m) => m.payMonth.getTime() === month.getTime())
        const total = counts ? counts.other.runs + Object.values(counts.regular).reduce((n, s) => n + s.runs, 0) : runs.length
        const final = counts ? counts.regular.FINALISED.runs + counts.other.runs - counts.other.open : 0
        return (
          <Fragment key={month.getTime()}>
            <h3 className="flex flex-wrap items-baseline gap-x-2 px-2 pt-4 pb-1 text-xs font-normal text-muted-foreground">
              <span className="text-sm font-medium text-foreground">{monthLabel(month)}</span>
              <span className="tabular-nums">
                {formatDate(first.attendanceFrom)} – {formatDate(first.attendanceTo)} · {final} of {total} final
              </span>
            </h3>
            <ul className="divide-y divide-border/50">
              {runs.map((r) => (
                <li key={r.id}>
                  <RunRow company={r.company} run={r} month={month} period={{ from: first.attendanceFrom, to: first.attendanceTo }} money={money} />
                </li>
              ))}
            </ul>
          </Fragment>
        )
      })}
      {data && data.total > 0 && !data.items.length && <Button variant="secondary" className="mx-2 rounded-full" onClick={() => onPage(1)}>First page</Button>}
      {data && data.total > RUNS_PAGE && data.items.length > 0 && (
        <nav aria-label="Payroll run pages" className="mt-3 flex items-center justify-between gap-2 px-2 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {(page - 1) * RUNS_PAGE + 1}–{(page - 1) * RUNS_PAGE + data.items.length} of {count(data.total)}
          </span>
          <PageButtons page={page} last={Math.ceil(data.total / RUNS_PAGE)} onPage={onPage} />
        </nav>
      )}
    </Board>
  )
}

// the first page, those around this one and the last; 0 is a gap between them
const pagesAround = (page: number, last: number) => [...new Set([1, page - 1, page, page + 1, last])].filter((p) => p >= 1 && p <= last).flatMap((p, i, all) => (i && p - all[i - 1]! > 1 ? [0, p] : [p]))

// Back and on; on more than a phone also the pages themselves, once there are more than two
export function PageButtons({ page, last, onPage }: { page: number; last: number; onPage: (page: number) => void }) {
  const button = 'grid size-9 place-items-center rounded-full bg-surface-2 text-foreground outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40'
  return (
    <span className="flex gap-1">
      <button type="button" aria-label="Previous page" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      {last > 2 &&
        pagesAround(page, last).map((p, i) =>
          p ? (
            <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} className="hidden h-9 min-w-9 place-items-center rounded-full px-2 text-xs tabular-nums outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-hero aria-[current]:text-hero-foreground sm:grid" onClick={() => onPage(p)}>
              {p}
            </button>
          ) : (
            <span key={`gap-${i}`} aria-hidden className="hidden w-5 place-items-center text-xs text-muted-foreground sm:grid">…</span>
          ),
        )}
      <button type="button" aria-label="Next page" className={button} disabled={page >= last} onClick={() => onPage(page + 1)}>
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </span>
  )
}
