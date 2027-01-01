import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Plus, ChevronDown, ClipboardCheck, Factory, Landmark, FileText, Lock, ReceiptText, RotateCcw, TrendingUp, UserMinus, Wallet, WalletMinimal } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InfoTip } from '@/components/InfoTip'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { SegmentedControl } from '@/components/SegmentedControl'
import { MonthHeadlineSkeleton, MonthStepsSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, errorMessage, todayDay } from '@/lib/utils'
import { HeldSalaries } from './components/HeldSalaries'
import { MonthHeadline } from './components/MonthHeadline'
import { MonthLockSection } from './components/MonthLockSection'
import { MonthRail } from './components/MonthRail'
import { MonthSteps } from './components/MonthSteps'
import { NewPayrollRun } from './components/NewPayrollRun'
import { NewSettlement } from './components/NewSettlement'
import { OtherRuns } from './components/OtherRuns'
import { NEW_SETTLEMENT_LABEL, PAYROLL_NOTE, monthLabel } from './components/payroll-labels'
import { RUNS_PAGE, addMonths, monthParam, parseMonth, peopleOf, rowsOf, shortMonth } from './components/payroll-month'
import { AllRunsBoard, CompanyBoard } from './components/RunBoard'
import { usePayMonth } from './components/usePayMonth'
import { PeriodStepper } from './components/YearStepper'
import './components/payroll-desk.css'

const positive = (text: string) => /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text) > 0
const january = (year: number) => new Date(Date.UTC(year, 0, 1))

// The Payroll page (redesigned 2026-12-31 - the user: "the ui should not be boring", Crextio as the reference). One pay
// month on the whole page: its people as a strip with three figures, its six steps on the one charcoal card (the next one
// lit, with the page's one gold button), the last twelve pay months as capsules to choose from, the companies' runs step
// by step, the salaries held back and still to pay (while there are any), and the month's other runs. It opens on the attendance month that ended last, as the role home's payroll card.
// The board also lists every run of the months on show (`?month=all`), and does so by itself for a year (`?year=2026`) or
// one company (`?company=3`) - a company's whole history on one list; the rest of the page is then that company's alone. Two tabs (the user, 2026-12-18): the runs, and
// "Attendance lock" (`?tab=lock`; its count: months over and not locked); with access to only one there is no tab bar.
// The queries each wait for their own access, so no skeleton waits forever. Of the amounts it shows only
// the net pay, to someone who may see salaries (the user, 2026-12-31); the rest stays on the run's page.
export function PayrollPage() {
  const { ready, can, coversGroup } = useAccess()
  const payroll = ready && can('PAYROLL')
  const runsShown = !ready || can('PAYROLL')
  // net pay is a salary figure (the user, 2026-12-31)
  const money = ready && can('SALARY')
  const lockShown = ready && can('PAYROLL_MONTH_LOCK')
  const [params, setParams] = useSearchParams()
  // the open tab: the lock when asked for (or when it is all this person has), else the runs
  const both = ready && can('PAYROLL') && can('PAYROLL_MONTH_LOCK')
  const tab: 'runs' | 'lock' = lockShown && (!runsShown || params.get('tab') === 'lock') ? 'lock' : 'runs'
  const [creating, setCreating] = useState<number | true | null>(null)
  const [settling, setSettling] = useState(false)
  const navigate = useNavigate()
  const change = (values: Record<string, string | null>) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      for (const [key, value] of Object.entries(values)) if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })

  // what the address asks for
  const rawYear = params.get('year'), rawCompany = params.get('company') ?? '', rawPage = params.get('page') ?? '1', rawMonth = params.get('month')
  const chosen = parseMonth(rawMonth)
  const valid = (!rawYear || (/^\d{4}$/.test(rawYear) && Number(rawYear) >= 2000 && Number(rawYear) <= 2100)) && (!rawCompany || positive(rawCompany)) && positive(rawPage) && Number(rawPage) <= 100000 && (!rawMonth || rawMonth === 'all' || !!chosen)
  const company = valid && rawCompany ? Number(rawCompany) : undefined
  const page = valid ? Number(rawPage) : 1

  // the pay month to pay now: the attendance month before the one running (26 Dec: December; 5 Jan: still December)
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  const current = overview.data?.currentMonth
  const running = current && new Date(Date.UTC(current.year, current.month - 1, 1))
  const due = running && addMonths(running, -1)
  // every run of the months on show, rather than one month's companies
  const everyRun = valid && (rawMonth === 'all' || (!rawMonth && !!(rawYear || company)))
  const focus = everyRun ? due : ((valid && chosen) || due)

  // the twelve months on show: up to the month running now, or a calendar year (asked for, or the chosen month's own)
  const latest = running && { from: addMonths(running, -11), to: running }
  const year = valid && rawYear ? Number(rawYear) : latest && chosen && valid && (chosen < latest.from || chosen > latest.to) ? chosen.getUTCFullYear() : undefined
  const shown = year ? { from: january(year), to: addMonths(january(year), 11) } : latest
  const runningYear = running?.getUTCFullYear() ?? todayDay().getUTCFullYear()
  // the latest twelve months sit between last year and this one; in December they are this year
  const isYear = running?.getUTCMonth() === 11
  const step = (by: -1 | 1) => {
    const to = year ? year + by : by < 0 ? runningYear - 1 : isYear ? runningYear + 1 : runningYear
    const back = year !== undefined && (isYear ? to === runningYear : (by > 0 && year === runningYear - 1) || (by < 0 && year === runningYear))
    change({ year: back ? null : String(to), month: back ? 'all' : null, page: null })
  }

  const { month, companies, totals, error, retry, peek } = usePayMonth(focus, due, company, payroll)
  // the month to pay now stays on the rail whichever month is chosen (the same month = the same requests)
  const { month: dueMonth } = usePayMonth(due, due, company, payroll)
  const range = shown ?? { from: january(runningYear), to: addMonths(january(runningYear), 11) }
  const rail = useQuery({ ...orpc.payroll.list.queryOptions({ input: { ...range, companyId: company, pageSize: 1 } }), enabled: payroll && !!shown && valid })
  const every = useQuery({ ...orpc.payroll.list.queryOptions({ input: { ...range, companyId: company, withNet: true, page, pageSize: RUNS_PAGE } }), enabled: payroll && !!shown && everyRun })
  // the lock tab's count and when the month may be locked - the same reading as the lock section's (one request)
  const lockYear = due?.getUTCFullYear() ?? runningYear
  const seesLock = lockShown && coversGroup('PAYROLL_MONTH_LOCK', 'READ')
  const lockMonths = useQuery({ ...orpc.attendance.locks.months.queryOptions({ input: { year: lockYear } }), enabled: seesLock && !!due })
  const toLock = lockMonths.data?.months.filter((m) => m.ended && !m.locked).length ?? 0
  const lockOf = focus && focus.getUTCFullYear() === lockYear ? lockMonths.data?.months.find((m) => m.month === focus.getUTCMonth() + 1) : undefined

  const pending = runsShown && !month && !error && !overview.error
  const canCreate = can('PAYROLL', 'WRITE') && !!companies?.some((c) => c.canCreate)
  const create = canCreate ? (id: number) => setCreating(id) : undefined
  // the due month's people whose company has no run yet
  const waiting = dueMonth ? rowsOf(dueMonth).rows.filter((r) => !r.run).reduce((n, r) => n + peopleOf(r), 0) : 0
  const failed = runsShown ? (error ?? overview.error) : null
  // no company to run and no run to read: one sentence says so, not six steps of nothing
  const noCompany = !company && companies?.length === 0 && !month?.runs.length && rail.data?.months.length === 0
  const name = focus ? monthLabel(focus) : ''
  const view = (
    <SegmentedControl
      label="Runs shown"
      value={everyRun ? 'all' : 'month'}
      options={[{ value: 'month', label: focus ? name : 'This month' }, { value: 'all', label: year ? `All of ${year}` : 'All months' }]}
      onChange={(value) => change(value === 'all' ? { month: 'all', page: null } : { month: due ? monthParam(due) : null, year: null, page: null })}
    />
  )

  return (
    <div className="home-dashboard payroll-desk space-y-4">
      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h1 className="payroll-title flex min-w-0 flex-wrap items-center gap-x-3">
            Payroll
            {tab === 'runs' && runsShown && (focus ? <span className="text-muted-foreground">{name}</span> : <Skeleton className="h-9 w-52" />)}
            <InfoTip label="About payroll">{PAYROLL_NOTE}</InfoTip>
          </h1>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {both && (
              <Tabs value={tab} onValueChange={(value) => change({ tab: value === 'lock' ? 'lock' : null })} className="max-w-full">
                <PillTabsList aria-label="Parts of payroll">
                  <PillTabsTrigger value="runs" className="gap-1.5">
                    <Wallet aria-hidden className="size-4" />
                    Payroll runs
                  </PillTabsTrigger>
                  <PillTabsTrigger value="lock" className="gap-1.5">
                    <Lock aria-hidden className="size-4" />
                    Attendance lock
                    {toLock > 0 && (
                      <span aria-label={`${toLock} ${toLock === 1 ? 'month' : 'months'} to lock`} className="grid min-w-5 place-items-center rounded-full bg-current/15 px-1.5 text-xs leading-5 font-medium tabular-nums">
                        {toLock}
                      </span>
                    )}
                  </PillTabsTrigger>
                </PillTabsList>
              </Tabs>
            )}
            {payroll && (
              <>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="secondary" className="h-10 rounded-full bg-card px-4 shadow-card hover:bg-surface-2" />}>
                Payroll tools
                <ChevronDown aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2">
                {can('SALARY') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/plant-report" />}><Factory aria-hidden />Plant headcount &amp; salary</DropdownMenuItem>}
                {can('SALARY') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/ctc-statements" />}><FileText aria-hidden />CTC statements</DropdownMenuItem>}
                {can('SALARY') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/incentives" />}><TrendingUp aria-hidden />Incentives &amp; performance pay</DropdownMenuItem>}
                <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/readiness" />}><ClipboardCheck aria-hidden />Readiness &amp; missing data</DropdownMenuItem>
                <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/statutory" />}><Landmark aria-hidden />Statutory settings</DropdownMenuItem>
                <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/income-tax" />}><ReceiptText aria-hidden />Income tax</DropdownMenuItem>
                {can('PAYROLL_OUTSIDE') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/outside" />}><WalletMinimal aria-hidden />Paid outside HRMS</DropdownMenuItem>}
                {can('PAYROLL', 'WRITE') && <DropdownMenuItem className="min-h-9" disabled={!canCreate} onClick={() => setSettling(true)}><UserMinus aria-hidden />{NEW_SETTLEMENT_LABEL}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
            {can('PAYROLL', 'WRITE') && (
              <Button variant="secondary" className="h-10 rounded-full bg-card px-4 shadow-card hover:bg-surface-2" disabled={!canCreate} title="Requires Payroll Edit covering a whole active India payroll company" onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                New payroll run
              </Button>
            )}
              </>
            )}
          </div>
        </div>
        {tab === 'runs' && !noCompany && (month ? <MonthHeadline key={month.month.getTime()} month={month} totals={totals} money={money} /> : pending && <MonthHeadlineSkeleton money={money} />)}
      </header>
      {tab === 'lock' && <MonthLockSection key={lockYear} initialYear={lockYear} />}
      {tab === 'runs' && noCompany && (
        <section className="home-panel max-w-2xl p-6">
          <h2 className="text-xl font-medium tracking-tight">No company to run payroll for</h2>
          <p className="mt-1 text-sm text-muted-foreground">A payroll run covers a whole India-payroll company, and your role covers none in full. Whoever manages Roles & access can give it Payroll for every plant and department of a company.</p>
        </section>
      )}
      {tab === 'runs' && !noCompany && (
        <>
          {!!failed && (
            <section role="alert" className="home-panel flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <h2 className="text-xl font-medium tracking-tight">Could not load {name || 'the pay month'}</h2>
                <p className="mt-1 text-sm text-negative-ink">{errorMessage(failed)}</p>
              </div>
              <Button variant="secondary" className="h-10 rounded-full px-4" onClick={() => (overview.error ? void overview.refetch() : retry())}>
                <RotateCcw aria-hidden />
                Try again
              </Button>
            </section>
          )}
          {!valid && <p role="alert" className="text-sm text-negative-ink">Choose a year from 2000 to 2100, a pay month, and valid company and page filters.</p>}
          {/* two columns that grow on their own on a laptop; one column on a phone, the month first and the other runs last */}
          <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[21rem_minmax(0,1fr)] xl:items-start">
            <div className={cn('contents xl:flex xl:flex-col xl:gap-4', everyRun && 'xl:sticky xl:top-24')}>
              {month ? (
                <MonthSteps
                  key={month.month.getTime()}
                  month={month}
                  over={!!due && month.month <= due}
                  lockableFrom={lockOf?.lockableFrom}
                  lockPending={lockMonths.isLoading}
                  seesLock={seesLock}
                  canLock={coversGroup('PAYROLL_MONTH_LOCK')}
                  seesPayments={can('PAYROLL_PAYMENTS')}
                  onCreate={create}
                />
              ) : (
                pending && <MonthStepsSkeleton />
              )}
              {runsShown && <HeldSalaries companyId={company} enabled={payroll} />}
              {focus && !everyRun && runsShown && <OtherRuns key={`${focus.getTime()}-${company}`} month={focus} companyId={company} enabled={payroll} money={money} onSettle={canCreate ? () => setSettling(true) : undefined} className="order-last xl:order-none" />}
            </div>
            <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
              {runsShown && (
                <MonthRail
                  from={shown?.from}
                  months={rail.data?.months}
                  chosen={focus ?? null}
                  due={due}
                  waiting={waiting}
                  pending={valid && !rail.error && !error && (!rail.data || !dueMonth)}
                  error={rail.error}
                  onPick={(next) => change({ month: monthParam(next), page: null })}
                  onPeek={peek}
                  controls={
                    <>
                      <PeriodStepper name="Pay months shown" label={year ? String(year) : shown ? `${shortMonth(shown.from)} ${shown.from.getUTCFullYear()} – ${shortMonth(shown.to)} ${shown.to.getUTCFullYear()}` : <Skeleton className="h-4 w-36" />} previous="Earlier months" next="Later months" onPrevious={(year ?? runningYear) > 2000 ? () => step(-1) : undefined} onNext={(year ?? runningYear) < 2100 ? () => step(1) : undefined} />
                      <NativeSelect aria-label="Company" className="w-full min-w-0 sm:w-44 [&_select]:h-9 [&_select]:truncate [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-surface-2" value={rawCompany} onChange={(e) => change({ company: e.target.value || null, month: e.target.value ? 'all' : null, page: null })}>
                        <NativeSelectOption value="">All companies</NativeSelectOption>
                        {rawCompany && !companies?.some((c) => String(c.id) === rawCompany) && <NativeSelectOption value={rawCompany}>Selected company</NativeSelectOption>}
                        {companies?.map((c) => (
                          <NativeSelectOption key={c.id} value={String(c.id)}>
                            {c.code} · {c.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </>
                  }
                />
              )}
              {everyRun ? (
                <AllRunsBoard
                  data={every.data}
                  byMonth={!!company}
                  pending={!every.data && !every.error}
                  error={every.error}
                  page={page}
                  onPage={(next) => change({ page: next > 1 ? String(next) : null })}
                  controls={view}
                  money={money}
                  empty={
                    <>
                      No runs{company ? ` for ${companies?.find((c) => c.id === company)?.code ?? 'this company'}` : ''} in these months.
                      {company && (
                        <button type="button" className="ml-2 min-h-9 underline underline-offset-4" onClick={() => change({ company: null })}>
                          Show all companies
                        </button>
                      )}
                    </>
                  }
                />
              ) : (
                (month || pending) && <CompanyBoard month={month} companyId={company} pending={pending} controls={view} money={money} onCreate={create} />
              )}
            </div>
          </div>
        </>
      )}
      {creating !== null && (
        <NewPayrollRun
          initialMonth={monthParam(focus ?? todayDay())}
          initialCompanyId={typeof creating === 'number' ? creating : undefined}
          close={() => setCreating(null)}
          created={(id) => { setCreating(null); navigate(`/manage/payroll/${id}`) }}
        />
      )}
      {settling && <NewSettlement close={() => setSettling(false)} created={(id) => { setSettling(false); navigate(`/manage/payroll/${id}?tab=settlement`) }} />}
      {params.get('run') && positive(params.get('run')!) && <Navigate replace to={`/manage/payroll/${params.get('run')}`} />}
    </div>
  )
}
