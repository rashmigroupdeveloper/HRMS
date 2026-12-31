import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Plus, ChevronDown, ClipboardCheck, Factory, Landmark, FileText, Lock, ReceiptText, TrendingUp, UserMinus, Wallet, WalletMinimal } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { PayrollCompaniesSkeleton, PayrollHeroSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { Button } from '@/components/ui/button'
import { Tabs } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { todayDay, toDateInput } from '@/lib/utils'
import { MonthLockSection } from './components/MonthLockSection'
import { NewPayrollRun } from './components/NewPayrollRun'
import { NewSettlement } from './components/NewSettlement'
import { type PayMonth, PayrollCompanies, PayrollHero } from './components/PayrollDesk'
import { PayrollRunList } from './components/PayrollRunList'
import { NEW_SETTLEMENT_LABEL, PAYROLL_NOTE } from './components/payroll-labels'

// The Payroll page (redesigned 2026-12-18 - the user: it did not match the rest of the site; it follows the Workforce
// page's language now). The pay month in focus is the attendance month that ended last, as on the role home's payroll
// card. Two tabs (the user, 2026-12-18): "Payroll runs" - the pay month's dark card (companies final - it names the month
// and its period) beside each company's month, then every run of a year - and "Attendance lock" (`?tab=lock`, moved here
// from Attendance setup, 2026-12-17; its count: months over and not locked). Payroll shows the runs, Payroll month lock
// the lock; with only one of them there is no tab bar. The queries each wait for their own access, so no skeleton waits
// forever.
export function PayrollPage() {
  const { ready, can, coversGroup } = useAccess()
  const payroll = ready && can('PAYROLL')
  const runsShown = !ready || can('PAYROLL')
  const lockShown = ready && can('PAYROLL_MONTH_LOCK')
  const [params, setParams] = useSearchParams()
  // the open tab: the lock when asked for (or when it is all this person has), else the runs
  const both = ready && can('PAYROLL') && can('PAYROLL_MONTH_LOCK')
  const tab: 'runs' | 'lock' = lockShown && (!runsShown || params.get('tab') === 'lock') ? 'lock' : 'runs'
  const setTab = (value: string) => setParams((old) => { const next = new URLSearchParams(old); if (value === 'lock') next.set('tab', 'lock'); else next.delete('tab'); return next }, { replace: true })
  const now = todayDay()
  const rawYear = params.get('year') ?? String(now.getUTCFullYear())
  const rawCompany = params.get('company') ?? ''
  const rawPage = params.get('page') ?? '1'
  const positive = (text: string) => /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text) > 0
  const valid = /^\d{4}$/.test(rawYear) && Number(rawYear) >= 2000 && Number(rawYear) <= 2100 && (!rawCompany || positive(rawCompany)) && positive(rawPage) && Number(rawPage) <= 100000
  const year = valid ? Number(rawYear) : now.getUTCFullYear(), page = valid ? Number(rawPage) : 1
  const [creating, setCreating] = useState<number | true | null>(null)
  const [settling, setSettling] = useState(false)
  const navigate = useNavigate()

  // the pay month: the attendance month before the one running now (26 Dec: December; 5 Jan: still December)
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  const current = overview.data?.currentMonth
  const due = current ? new Date(Date.UTC(current.month === 1 ? current.year - 1 : current.year, (current.month === 1 ? 12 : current.month - 1) - 1, 1)) : undefined
  const dueYear = due?.getUTCFullYear() ?? now.getUTCFullYear()
  const setup = useQuery({ ...orpc.payroll.setup.queryOptions({ input: { payMonth: due ?? new Date(Date.UTC(dueYear, 0, 1)) } }), enabled: payroll && !!due })
  const monthRuns = useQuery({ ...orpc.payroll.list.queryOptions({ input: { year: dueYear, pageSize: 100 } }), enabled: payroll && !!due })
  // people on each company's rolls (legal company) - Payroll View over a whole company gives its overview
  const board = useQuery({ ...orpc.employees.organisationBoard.queryOptions({ input: { basis: 'LEGAL' } }), enabled: payroll })
  // the lock tab's count - the same reading as the lock section's (one request)
  const lockMonths = useQuery({ ...orpc.attendance.locks.months.queryOptions({ input: { year: dueYear } }), enabled: both && !!due && coversGroup('PAYROLL_MONTH_LOCK', 'READ') })
  const toLock = lockMonths.data?.months.filter((m) => m.ended && !m.locked).length ?? 0
  const history = useQuery({ ...orpc.payroll.list.queryOptions({ input: { year, companyId: rawCompany && positive(rawCompany) ? Number(rawCompany) : undefined, page, pageSize: 25 } }), enabled: valid && payroll })

  const onRolls = board.data?.level === 'COMPANY'
    ? board.data.slices.reduce((map, s) => map.set(s.companyId, (map.get(s.companyId) ?? 0) + s.headcount), new Map<number, number>())
    : board.isError || board.data ? null : undefined
  const month: PayMonth | undefined = due && setup.data && monthRuns.data && onRolls !== undefined
    ? { month: due, from: setup.data.attendanceFrom, to: setup.data.attendanceTo, companies: setup.data.companies, runs: monthRuns.data.items.filter((r) => r.kind === 'REGULAR' && r.payMonth.getTime() === due.getTime()), onRolls }
    : undefined
  const deskError = setup.error ?? monthRuns.error
  const deskPending = runsShown && !month && !deskError
  const change = (key: string, value: string) => setParams((old) => { const next = new URLSearchParams(old); if (value) next.set(key, value); else next.delete(key); if (key !== 'page' && key !== 'run') next.delete('page'); return next }, { replace: true })
  const canCreate = !!setup.data?.companies.some((c) => c.canCreate)

  return (
    <div className="home-dashboard space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title flex items-center gap-2">
            Payroll
            <InfoTip label="About payroll">{PAYROLL_NOTE}</InfoTip>
          </h1>
        </div>
        {payroll && (
          <div className="flex flex-wrap items-center gap-2">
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
              <Button variant="gold" className="h-10 rounded-full px-4" disabled={!canCreate} title="Requires Payroll Edit covering a whole active India payroll company" onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                New payroll run
              </Button>
            )}
          </div>
        )}
      </header>
      {both && (
        <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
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
      {tab === 'lock' && <MonthLockSection key={dueYear} initialYear={dueYear} />}
      {tab === 'runs' && (
        <>
          <FormError error={deskError} />
          <div className="grid gap-4 lg:grid-cols-12">
            {month ? <PayrollHero {...month} className="lg:col-span-5" /> : deskPending && <PayrollHeroSkeleton className="lg:col-span-5" />}
            {month ? <PayrollCompanies {...month} canCreate={can('PAYROLL', 'WRITE')} onCreate={(id) => setCreating(id)} className="lg:col-span-7" /> : deskPending && <PayrollCompaniesSkeleton className="lg:col-span-7" />}
          </div>
          <PayrollRunList year={year} companyId={rawCompany} page={page} valid={valid} companies={setup.data?.companies} data={history.data} pending={!ready || history.isPending} error={history.error} change={change} />
        </>
      )}
      {creating !== null && (
        <NewPayrollRun
          initialMonth={toDateInput(due ?? now).slice(0, 7)}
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
