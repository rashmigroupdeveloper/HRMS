import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Plus, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Factory, Landmark, ArrowUpRight, FileText, ReceiptText, TrendingUp, UserMinus } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { PayrollDeskSkeleton, PayrollRunsSkeleton } from '@/components/skeletons/payroll/PayrollRunsSkeleton'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { formatDate, todayDay, toDateInput } from '@/lib/utils'
import { MonthLockSection } from './components/MonthLockSection'
import { NewPayrollRun } from './components/NewPayrollRun'
import { NewSettlement } from './components/NewSettlement'
import { PayrollDesk } from './components/PayrollDesk'
import { NEW_SETTLEMENT_LABEL, PAYROLL_NOTE, RUN_KIND, SETTLEMENT_TITLE, monthLabel, runState } from './components/payroll-labels'

// The Payroll page: the runs (Payroll) and the attendance month lock (Payroll month lock - moved here from Attendance
// setup, the user 2026-12-17). Someone with only the lock sees only the lock; the runs, their tools and their loading
// shapes need Payroll.
export function PayrollPage() {
  const { ready, can } = useAccess()
  const runs = !ready || can('PAYROLL')
  const [params, setParams] = useSearchParams()
  const now = todayDay(), initialMonth = toDateInput(now).slice(0, 7)
  const rawYear = params.get('year') ?? String(now.getUTCFullYear())
  const rawCompany = params.get('company') ?? ''
  const rawPage = params.get('page') ?? '1'
  const positive = (text: string) => /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text) > 0
  const valid = /^\d{4}$/.test(rawYear) && Number(rawYear) >= 2000 && Number(rawYear) <= 2100 && (!rawCompany || positive(rawCompany)) && positive(rawPage) && Number(rawPage) <= 100000
  const year = valid ? Number(rawYear) : now.getUTCFullYear(), page = valid ? Number(rawPage) : 1
  const [creating, setCreating] = useState(false)
  const [settling, setSettling] = useState(false)
  const navigate = useNavigate()
  const setup = useQuery({ ...orpc.payroll.setup.queryOptions({ input: { payMonth: new Date(`${initialMonth}-01T00:00:00Z`) } }), enabled: ready && can('PAYROLL') })
  const query = useQuery({ ...orpc.payroll.list.queryOptions({ input: { year, companyId: rawCompany && positive(rawCompany) ? Number(rawCompany) : undefined, page, pageSize: 25 } }), enabled: valid && ready && can('PAYROLL') })
  const data = query.data
  const change = (key: string, value: string) => setParams(old => { const next = new URLSearchParams(old); if (value) next.set(key, value); else next.delete(key); if (key !== 'page' && key !== 'run') next.delete('page'); return next }, { replace: true })
  return <div className="home-dashboard space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h1 className="page-title">Payroll</h1><p className="mt-1 max-w-xl text-sm text-muted-foreground">{PAYROLL_NOTE}</p></div>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        {ready && can('PAYROLL') && <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="secondary" />}>Payroll tools<ChevronDown aria-hidden /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2">
            {ready && can('SALARY') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/plant-report" />}><Factory aria-hidden />Plant headcount &amp; salary</DropdownMenuItem>}
            {ready && can('SALARY') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/ctc-statements" />}><FileText aria-hidden />CTC statements</DropdownMenuItem>}
            {ready && can('SALARY') && <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/incentives" />}><TrendingUp aria-hidden />Incentives &amp; performance pay</DropdownMenuItem>}
            <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/readiness" />}><ClipboardCheck aria-hidden />Readiness &amp; missing data</DropdownMenuItem>
            <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/statutory" />}><Landmark aria-hidden />Statutory settings</DropdownMenuItem>
            <DropdownMenuItem className="min-h-9" render={<Link to="/manage/payroll/income-tax" />}><ReceiptText aria-hidden />Income tax</DropdownMenuItem>
            {ready && can('PAYROLL', 'WRITE') && <DropdownMenuItem className="min-h-9" disabled={!setup.data?.companies.some(c => c.canCreate)} onClick={() => setSettling(true)}><UserMinus aria-hidden />{NEW_SETTLEMENT_LABEL}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
        {ready && can('PAYROLL', 'WRITE') && <Button variant="gold" disabled={!setup.data?.companies.some(c => c.canCreate)} title="Requires Payroll Edit covering a whole active India payroll company" onClick={() => setCreating(true)}><Plus aria-hidden />New payroll run</Button>}
      </div>
    </header>
    {runs && valid && query.isPending && <PayrollDeskSkeleton />}
    {valid && data && data.items.some(r => r.kind === 'REGULAR') && <PayrollDesk items={data.items.filter(r => r.kind === 'REGULAR')} />}
    {ready && can('PAYROLL_MONTH_LOCK') && <MonthLockSection />}
    {runs && <section className="home-panel min-w-0 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><h2 className="text-lg font-medium">Payroll runs</h2><div className="grid w-full min-w-0 grid-cols-[5rem_minmax(0,1fr)] gap-3 sm:w-auto sm:grid-cols-[6rem_minmax(0,16rem)]"><div className="space-y-1"><Label htmlFor="payroll-year">Year</Label><Input className="h-9 w-full" id="payroll-year" type="number" min={2000} max={2100} value={rawYear} onChange={e => change('year', e.target.value)} /></div><div className="min-w-0 space-y-1"><Label htmlFor="payroll-company-filter">Company</Label><NativeSelect id="payroll-company-filter" className="w-full [&_select]:h-9 [&_select]:truncate" value={rawCompany} onChange={e => change('company', e.target.value)}><NativeSelectOption value="">All within full-company access</NativeSelectOption>{rawCompany && !setup.data?.companies.some(c => String(c.id) === rawCompany) && <NativeSelectOption value={rawCompany}>Selected company</NativeSelectOption>}{setup.data?.companies.map(c => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} · {c.name}</NativeSelectOption>)}</NativeSelect></div></div></div>
      {!valid && <p role="alert" className="text-sm text-negative-ink">Choose a year from 2000 to 2100 and valid company/page filters.</p>}
      <FormError error={setup.error ?? query.error} />
      {valid && query.isPending && <PayrollRunsSkeleton />}
      {valid && data && (data.total === 0 ? <div className="py-6"><p className="font-medium">No payroll runs for these filters</p><p className="mt-1 text-sm text-muted-foreground">Try another year or company. Runs require Payroll access covering the whole company.</p></div> : <><div className="divide-y">{data.items.map(r => <Link key={r.id} className="group grid min-h-20 items-center gap-3 rounded-2xl px-2 py-3 outline-none transition-[background-color,scale] duration-100 hover:bg-gold-soft/70 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.985] motion-reduce:active:scale-100 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_4.5rem_11rem]" to={r.settlement ? `/manage/payroll/${r.id}?tab=settlement` : `/manage/payroll/${r.id}`}><div className="flex min-w-0 items-center gap-3"><span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gold-soft text-sm font-medium">{r.company.code.slice(0, 2)}</span><div className="min-w-0">{r.settlement ? <><p className="text-lg font-normal">{SETTLEMENT_TITLE} · {r.settlement.employee?.name ?? '—'}</p><p className="break-words text-sm text-muted-foreground">{monthLabel(r.payMonth)} · {r.company.code} · left {formatDate(r.settlement.leavingDate)}</p></> : <><div className="flex flex-wrap items-center gap-2"><p className="text-lg font-normal">{monthLabel(r.payMonth)}</p>{(r.kind === 'BONUS' || r.kind === 'SUPPLEMENTARY') && <Pill tone="gold">{RUN_KIND[r.kind]}</Pill>}</div><p className="break-words text-sm text-muted-foreground">{r.company.code} · {r.company.name}</p></>}</div></div><div className="min-w-0"><p className="text-xs text-muted-foreground">Pay period</p><p className="text-sm tabular-nums">{formatDate(r.attendanceFrom)} – {formatDate(r.attendanceTo)}</p></div><div><p className="text-2xl font-light tabular-nums leading-none">{r.people}</p><p className="mt-1 text-xs text-muted-foreground">{r.people === 1 ? 'person' : 'people'}</p></div><div className="flex items-center justify-between gap-3 sm:justify-end"><Pill tone={runState(r).tone}>{runState(r).label}</Pill><span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-background/80 transition-transform group-hover:translate-x-0.5 motion-reduce:group-hover:translate-x-0"><ArrowUpRight className="size-4" aria-hidden /></span></div></Link>)}</div>
      <nav aria-label="Payroll run pages" className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"><span>{data.total} {data.total === 1 ? 'run' : 'runs'} · page {page}</span><div className="flex gap-1"><Button size="sm" variant="secondary" className="min-h-9 rounded-full" disabled={page <= 1 || query.isFetching} onClick={() => change('page', String(page - 1))}><ChevronLeft aria-hidden />Previous</Button><Button size="sm" variant="secondary" className="min-h-9 rounded-full" disabled={page * 25 >= data.total || query.isFetching} onClick={() => change('page', String(page + 1))}>Next<ChevronRight aria-hidden /></Button></div></nav>{!data.items.length && <Button variant="secondary" onClick={() => change('page', '1')}>First page</Button>}</>)}
    </section>}
    {creating && <NewPayrollRun initialMonth={initialMonth} close={() => setCreating(false)} created={id => { setCreating(false); navigate(`/manage/payroll/${id}`) }} />}
    {settling && <NewSettlement close={() => setSettling(false)} created={id => { setSettling(false); navigate(`/manage/payroll/${id}?tab=settlement`) }} />}
    {params.get('run') && positive(params.get('run')!) && <Navigate replace to={`/manage/payroll/${params.get('run')}`} />}
  </div>
}
