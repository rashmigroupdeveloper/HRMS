import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { Fragment } from 'react'
import { Link } from 'react-router'
import { CompanyLogo } from '@/components/CompanyLogo'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { PayrollRunsSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { type client } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { RUN_COLUMNS, RUN_KIND, RUN_ROW, RUNS_HINT, RUNS_TITLE, SETTLEMENT_TITLE, monthLabel, runState } from './payroll-labels'
import { YearStepper } from './YearStepper'

type List = Awaited<ReturnType<typeof client.payroll.list>>
type Run = List['items'][number]
type Company = Awaited<ReturnType<typeof client.payroll.setup>>['companies'][number]

// Every run of a year, newest month first, filtered by company - regular, settlement and off-cycle runs alike - under a
// slim heading per pay month (its pay period written once; a run's own period only where it differs, as a settlement's).
// Each row opens its run (a settlement on its Settlement tab). Keep PayrollRunsSkeleton in step.
export function PayrollRunList({ year, companyId, page, valid, companies, data, pending, error, change }: {
  year: number; companyId: string; page: number; valid: boolean; companies: Company[] | undefined
  data: List | undefined; pending: boolean; error: unknown; change: (key: string, value: string) => void
}) {
  // the runs of the page by pay month, in their order
  const groups: { month: Date; runs: Run[] }[] = []
  for (const r of data?.items ?? []) {
    const last = groups.at(-1)
    if (last && last.month.getTime() === r.payMonth.getTime()) last.runs.push(r)
    else groups.push({ month: r.payMonth, runs: [r] })
  }
  return (
    <section aria-labelledby="runs-title" className="home-panel min-w-0 space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="runs-title" className="flex items-center gap-2 text-xl font-medium tracking-tight">
          {RUNS_TITLE}
          {data && <span className="text-sm font-normal text-muted-foreground tabular-nums">{data.total}</span>}
          <InfoTip label="About the runs">{RUNS_HINT}</InfoTip>
        </h2>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <YearStepper year={year} onChange={(y) => change('year', String(y))} />
          <NativeSelect aria-label="Company" className="min-w-0 flex-1 sm:w-52 sm:flex-none [&_select]:h-9 [&_select]:truncate [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-surface-2" value={companyId} onChange={(e) => change('company', e.target.value)}>
            <NativeSelectOption value="">All companies</NativeSelectOption>
            {companyId && !companies?.some((c) => String(c.id) === companyId) && <NativeSelectOption value={companyId}>Selected company</NativeSelectOption>}
            {companies?.map((c) => (
              <NativeSelectOption key={c.id} value={String(c.id)}>
                {c.code} · {c.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      {!valid && <p role="alert" className="text-sm text-negative-ink">Choose a year from 2000 to 2100 and valid company/page filters.</p>}
      <FormError error={error} />
      <div className={`${RUN_ROW} hidden border-b border-border/60 px-2 pb-2 text-xs text-muted-foreground ${data?.total === 0 ? '' : 'sm:grid'}`}>
        <span>{RUN_COLUMNS[0]}</span>
        <span className="text-right">{RUN_COLUMNS[1]}</span>
        <span className="text-right">{RUN_COLUMNS[2]}</span>
        <span />
      </div>
      {valid && pending && <PayrollRunsSkeleton />}
      {valid && data && data.total === 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-4 text-sm">
          <p>
            No runs{companyId ? ` for ${companies?.find((c) => String(c.id) === companyId)?.code ?? 'this company'}` : ''} in {year}
          </p>
          {companyId && (
            <button type="button" className="min-h-9 underline underline-offset-4" onClick={() => change('company', '')}>
              Show all companies
            </button>
          )}
        </div>
      )}
      {valid && data && data.total > 0 && (
        <>
          <ul>
            {groups.map(({ month, runs }) => {
              const first = runs.find((r) => r.kind === 'REGULAR') ?? runs[0]!
              return (
                <Fragment key={month.getTime()}>
                  <li className="flex flex-wrap items-baseline gap-x-2 px-2 pt-3 pb-1 text-xs text-muted-foreground first:pt-0">
                    <span className="text-sm font-medium text-foreground">{monthLabel(month)}</span>
                    <span className="tabular-nums">
                      {formatDate(first.attendanceFrom)} – {formatDate(first.attendanceTo)}
                    </span>
                    <span>· {runs.filter((r) => r.status === 'FINALISED').length} of {runs.length} final</span>
                  </li>
                  {runs.map((r) => {
                    const ownPeriod = r.attendanceFrom.getTime() !== first.attendanceFrom.getTime() || r.attendanceTo.getTime() !== first.attendanceTo.getTime()
                    return (
                      <li key={r.id} className="border-t border-border/50 first:border-t-0">
                        <Link
                          to={r.settlement ? `/manage/payroll/${r.id}?tab=settlement` : `/manage/payroll/${r.id}`}
                          className={`${RUN_ROW} group min-h-13 rounded-xl px-2 py-1.5 outline-none transition-colors hover:bg-surface-2/70 focus-visible:ring-2 focus-visible:ring-ring`}
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <CompanyLogo companyId={r.company.id} code={r.company.code} className="brand-mark hidden h-8 w-14 rounded-lg sm:grid" />
                            <span className="min-w-0">
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="truncate text-sm font-medium">{r.settlement ? `${SETTLEMENT_TITLE} · ${r.settlement.employee?.name ?? '—'}` : r.company.name}</span>
                                {r.kind !== 'REGULAR' && !r.settlement && <Pill tone="neutral">{RUN_KIND[r.kind]}</Pill>}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground tabular-nums">
                                {r.company.code}
                                <span className="sm:hidden"> · {r.people.toLocaleString('en-IN')} {r.people === 1 ? 'person' : 'people'}</span>
                                {r.settlement && ` · left ${formatDate(r.settlement.leavingDate)}`}
                                {ownPeriod && ` · ${formatDate(r.attendanceFrom)} – ${formatDate(r.attendanceTo)}`}
                              </span>
                            </span>
                          </span>
                          <span className="hidden text-sm tabular-nums sm:block sm:text-right">{r.people.toLocaleString('en-IN')}</span>
                          <span className="text-right">
                            <Pill tone={runState(r).tone}>{runState(r).label}</Pill>
                          </span>
                          <ArrowUpRight className="hidden size-4 justify-self-end text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground sm:block motion-reduce:transform-none" aria-hidden />
                        </Link>
                      </li>
                    )
                  })}
                </Fragment>
              )
            })}
          </ul>
          {data.total > 25 && <nav aria-label="Payroll run pages" className="flex flex-wrap items-center justify-between gap-2 px-2 text-sm text-muted-foreground">
            <span>
              {data.total} {data.total === 1 ? 'run' : 'runs'} · page {page}
            </span>
            <div className="flex gap-1">
              <Button size="sm" variant="secondary" className="min-h-9 rounded-full" disabled={page <= 1} onClick={() => change('page', String(page - 1))}>
                <ChevronLeft aria-hidden />
                Previous
              </Button>
              <Button size="sm" variant="secondary" className="min-h-9 rounded-full" disabled={page * 25 >= data.total} onClick={() => change('page', String(page + 1))}>
                Next
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </nav>}
          {!data.items.length && <Button variant="secondary" onClick={() => change('page', '1')}>First page</Button>}
        </>
      )}
    </section>
  )
}
