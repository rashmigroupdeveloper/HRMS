import { useSearchParams } from 'react-router'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCheck, ChevronLeft, ChevronRight, Coffee, History, Search, Settings2, SlidersHorizontal, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { FormError } from '@/components/FormError'
import { ExportButton } from '@/components/ExportButton'
import { Pill } from '@/components/Pill'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { formatDate, formatMoney as formatCurrency, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { CanteenSkeleton } from '@/components/skeletons/canteen/CanteenSkeleton'
import { CanteenImportDrawer } from './components/CanteenImportDrawer'
import { CanteenPolicyDrawer } from './components/CanteenPolicyDrawer'
import { CanteenBookingDrawer, CanteenReleaseDrawer, CanteenHistoryDrawer } from './components/CanteenReviewDrawers'
import { CanteenSummary } from './components/CanteenSummary'
import { COLUMNS, GRID, STATUS, SELECT_READY_LABEL } from './components/canteen-labels'
const formatMoney = (amount: number) => formatCurrency(amount, 'INR')
export type CanteenRow = Awaited<ReturnType<typeof client.canteen.list>>['items'][number]
export type CanteenSetup = Awaited<ReturnType<typeof client.canteen.setup>>
const selectClass = 'h-10 min-w-0 rounded-xl border bg-card px-3 text-sm'
export function CanteenPage() {
  const { can, ready } = useAccess(), qc = useQueryClient()
  const [params] = useSearchParams()
  const [from, setFrom] = useState(() => toDateInput(new Date(Date.UTC(todayDay().getUTCFullYear(), todayDay().getUTCMonth() - 1, 26))))
  const [to, setTo] = useState(() => toDateInput(todayDay()))
  const [company, setCompany] = useState(''), [department, setDepartment] = useState(() => /^[1-9]\d{0,8}$/.test(params.get('department') ?? '') ? params.get('department')! : ''), [search, setSearch] = useState('')
  const [status, setStatus] = useState<keyof typeof STATUS>(() => params.get('status') === 'REVIEW' ? 'REVIEW' : 'ALL'), [page, setPage] = useState(1)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selected, setSelected] = useState<number[]>([]), [drawer, setDrawer] = useState<'import' | 'policy' | 'release' | 'history' | null>(() =>
    params.get('open') === 'history' ? 'history' : params.get('open') === 'import' && can('CANTEEN','WRITE') ? 'import' : null)
  const [booking, setBooking] = useState<CanteenRow | null>(null)
  const valid = !!fromDateInput(from) && !!fromDateInput(to) && from <= to
  const filters = { from: fromDateInput(from) ?? todayDay(), to: fromDateInput(to) ?? todayDay(), companyId: company ? Number(company) : undefined, departmentId: department ? Number(department) : undefined, search: search || undefined, status, page }
  const setup = useQuery({ ...orpc.canteen.setup.queryOptions(), enabled: ready && can('CANTEEN') })
  const rows = useQuery({ ...orpc.canteen.list.queryOptions({ input: filters }), enabled: ready && can('CANTEEN') && valid })
  function refresh() { setSelected([]); void qc.invalidateQueries({ queryKey: orpc.canteen.key(), refetchType: 'none' }); void qc.refetchQueries({ queryKey: orpc.canteen.list.key(), type: 'active' }); void qc.refetchQueries({ queryKey: orpc.canteen.setup.key(), type: 'active' }); void qc.invalidateQueries({ queryKey: orpc.payroll.key() }) }
  function importedPeriod(period?: { from: Date; to: Date }) { if (period) { setFrom(toDateInput(period.from)); setTo(toDateInput(period.to)); setCompany(''); setDepartment(''); setSearch(''); setStatus('ALL'); setPage(1) }; refresh() }
  function changed(fn: () => void) { fn(); setPage(1); setSelected([]) }
  const data = rows.data, summary = data?.summary
  const canConfigure = setup.data?.canConfigureGroup || setup.data?.companies.some(c => c.canConfigure)
  const available = data?.readyIds ?? []
  return <div className="home-dashboard space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="page-title flex items-center gap-2"><Coffee className="size-6" />Canteen</h1><p className="mt-1 text-sm text-muted-foreground">Meals, company support and payroll charges in one place.</p></div><div className="flex w-full flex-wrap gap-2 sm:w-auto"><Button variant="ghost" className="size-10 p-0 sm:h-auto sm:w-auto sm:px-3" aria-label="Import history" onClick={() => setDrawer('history')}><History className="size-4" /><span className="sr-only sm:not-sr-only">Imports</span></Button>{canConfigure && <Button variant="secondary" className="size-10 p-0 sm:h-auto sm:w-auto sm:px-3" aria-label="Canteen policies" onClick={() => setDrawer('policy')}><Settings2 className="size-4" /><span className="sr-only sm:not-sr-only">Policies</span></Button>}<ExportButton className="[&_button]:min-w-0 [&_button]:gap-1.5 [&_button]:px-3" disabled={!valid || !data?.total} load={() => client.canteen.export(filters)} />{can('CANTEEN', 'WRITE') && <Button variant="gold" onClick={() => setDrawer('import')}><Upload className="size-4" />Import usage</Button>}</div></header>
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex min-w-0 flex-1 flex-col text-xs text-muted-foreground sm:flex-none">From<Input type="date" aria-label="From date" className="mt-1 h-10 w-full sm:w-36" value={from} onChange={e => changed(() => setFrom(e.target.value))} /></label>
      <label className="flex min-w-0 flex-1 flex-col text-xs text-muted-foreground sm:flex-none">To<Input type="date" aria-label="To date" className="mt-1 h-10 w-full sm:w-36" value={to} onChange={e => changed(() => setTo(e.target.value))} /></label>
      <Button aria-label="Show company, department, progress and search filters" aria-expanded={filtersOpen} aria-controls="canteen-filters" className="h-10 sm:hidden" variant="secondary" onClick={() => setFiltersOpen(v => !v)}><SlidersHorizontal className="size-4" /><span className="sr-only">Filters</span></Button>
      <div id="canteen-filters" className={`${filtersOpen ? 'contents' : 'hidden'} sm:contents`}>
      <label className="flex min-w-0 w-full flex-col text-xs text-muted-foreground sm:w-auto">Legal company<select aria-label="Legal company" className={`${selectClass} mt-1 w-full sm:max-w-60`} value={company} onChange={e => changed(() => setCompany(e.target.value))}><option value="">All within access</option>{setup.data?.companies.map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label>
      <label className="flex min-w-0 flex-1 flex-col text-xs text-muted-foreground sm:flex-none">Department<select aria-label="Department" className={`${selectClass} mt-1 w-full sm:max-w-48`} value={department} onChange={e => changed(() => setDepartment(e.target.value))}><option value="">All departments</option>{setup.data?.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className="flex min-w-0 flex-1 flex-col text-xs text-muted-foreground sm:flex-none">Progress<select aria-label="Progress" className={`${selectClass} mt-1 w-full`} value={status} onChange={e => changed(() => setStatus(e.target.value as keyof typeof STATUS))}>{Object.entries(STATUS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
      <label className="relative min-w-44 basis-full sm:flex-1 sm:basis-44"><Search aria-hidden className="absolute top-3 left-3 size-4 text-muted-foreground" /><Input aria-label="Search employees" placeholder="Employee name or code" className="h-10 bg-card pl-9" value={search} onChange={e => changed(() => setSearch(e.target.value))} /></label>
      </div>
    </div>
    {!filtersOpen && (company || department || status !== 'ALL' || search) && <p className="text-xs text-muted-foreground sm:hidden">Filtered view · {setup.data?.companies.find(c => c.id === Number(company))?.code ?? 'All covered companies'} · {department ? setup.data?.departments.find(d => d.id === Number(department))?.name : 'All departments'} · {STATUS[status]}{search && ` · ${search}`}</p>}
    <FormError error={rows.error ?? setup.error} />{!valid && <p role="alert" className="text-sm text-negative-ink">Choose a valid start and end date.</p>}
    {rows.isError && <Button variant="secondary" onClick={() => void rows.refetch()}>Try again</Button>}
    {rows.isPending && valid ? <CanteenSkeleton canWrite={can('CANTEEN', 'WRITE')} /> : data && <>
      <CanteenSummary values={[summary!.bookings.toLocaleString('en-IN'), formatMoney(summary!.basis), formatMoney(summary!.discount), formatMoney(summary!.amount)]} note={<>Period totals before progress filter · {summary!.quantity.toLocaleString('en-IN')} portions · estimates until released{summary!.unknownCosts > 0 && ` · ${summary!.unknownCosts} unknown costs excluded`}</>} />
      {data.departments.length > 1 && <details className="home-panel px-4 py-3"><summary className="cursor-pointer text-sm font-medium">Department totals ({data.departments.length})</summary><p className="mt-2 text-xs text-muted-foreground">Period estimates and released charges, before the progress filter. Select a department to review its bookings.</p>{data.departments.map(d => <button key={d.id} type="button" onClick={() => changed(() => setDepartment(String(d.id)))} className="flex min-h-10 w-full items-center justify-between gap-3 border-b py-2 text-left text-sm hover:bg-surface-2"><span>{d.name}</span><span className="text-right tabular-nums">{d.quantity} portions · {formatMoney(d.amount)}</span></button>)}</details>}
      <section className="home-panel overflow-hidden px-4 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">Meal bookings <span className="ml-2 text-xs font-normal text-muted-foreground">{data.total.toLocaleString('en-IN')} matching</span></h2>{available.length > 0 && <div className="flex items-center gap-2"><Button variant="ghost" size="sm" onClick={() => setSelected(selected.length === available.length ? [] : available)}>{selected.length === available.length ? 'Clear selection' : SELECT_READY_LABEL}</Button><Button variant="secondary" size="sm" disabled={!selected.length} onClick={() => setDrawer('release')}><CheckCheck className="size-4" />Review {selected.length || ''} {selected.length === 1 ? 'charge' : 'charges'}</Button></div>}</div>
      {(data.readyCount > 2000 || selected.length > 50) && <p className="mt-2 text-xs text-muted-foreground">{data.readyCount.toLocaleString('en-IN')} ready in this view. Release up to 2,000 at a time; selection covers matching bookings beyond this page.</p>}
      <div className={`mt-3 hidden gap-3 py-2 text-xs text-muted-foreground sm:grid ${GRID}`}>{COLUMNS.map((h, i) => <span className={i > 0 && i < 4 ? 'text-right' : ''} key={h}>{h}</span>)}</div>
      {data.items.map(r => <div key={r.id} className={`grid gap-3 border-t py-3 text-sm sm:items-center ${GRID}`}>
        <div className="flex min-w-0 items-start gap-2">{r.canRelease && <Checkbox aria-label={`Select ${r.employeeCode} ${r.foodType}`} className="mt-1" disabled={!selected.includes(r.id) && selected.length >= 2000} checked={selected.includes(r.id)} onCheckedChange={v => setSelected(ids => v ? [...ids, r.id] : ids.filter(id => id !== r.id))} />}<div className="min-w-0"><p className="truncate font-medium">{r.employee}</p><p className="text-xs text-muted-foreground">{r.employeeCode} · {r.department}</p><p className="mt-1 text-xs">{formatDate(r.date)} · {r.foodType} × {r.quantity}</p></div></div>
        <div className="grid grid-cols-3 gap-3 sm:contents">{[r.basis, r.discount, r.amount].map((v, i) => <div key={i} className="tabular-nums sm:text-right"><span className="mb-1 block text-xs text-muted-foreground sm:hidden">{COLUMNS[i + 1]}</span>{v === null ? <span className="text-muted-foreground">Unknown</span> : formatMoney(v)}</div>)}</div>
        <div className="flex items-start justify-between gap-2 sm:contents"><div><Pill tone={r.status === 'REVIEW' ? 'warning' : r.status === 'FREE' || r.status === 'COLLECTED' ? 'positive' : 'neutral'}>{STATUS[r.status as keyof typeof STATUS]}</Pill>{r.issue && <p className="mt-1 text-xs text-muted-foreground">{r.issue}</p>}</div><Button variant="ghost" size="sm" onClick={() => setBooking(r)}>Details</Button></div>
      </div>)}
      {!data.items.length && <div className="py-10 text-center"><Coffee className="mx-auto mb-3 size-8 text-muted-foreground" /><p className="font-medium">No bookings in this view</p><p className="mt-1 text-sm text-muted-foreground">Import a canteen report or change the period and filters.</p></div>}
      <footer className="mt-2 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground"><span>Page {page} of {Math.max(1, Math.ceil(data.total / 50))}</span><div className="flex gap-1"><Button aria-label="Previous page" variant="ghost" size="icon" disabled={page <= 1} onClick={() => { setPage(p => p - 1); setSelected([]) }}><ChevronLeft /></Button><Button aria-label="Next page" variant="ghost" size="icon" disabled={page * 50 >= data.total} onClick={() => { setPage(p => p + 1); setSelected([]) }}><ChevronRight /></Button></div></footer></section>
    </>}
    {drawer === 'import' && <CanteenImportDrawer onClose={() => setDrawer(null)} onSaved={importedPeriod} />}
    {drawer === 'policy' && setup.data && <CanteenPolicyDrawer companyId={company ? Number(company) : undefined} setup={setup.data} onClose={() => setDrawer(null)} onSaved={refresh} />}
    {drawer === 'release' && <CanteenReleaseDrawer ids={selected} onClose={() => setDrawer(null)} onSaved={refresh} />}
    {drawer === 'history' && <CanteenHistoryDrawer onClose={() => setDrawer(null)} onViewPeriod={(period) => { importedPeriod(period); setDrawer(null) }} />}
    {booking && <CanteenBookingDrawer booking={booking} onClose={() => setBooking(null)} onSaved={refresh} />}
  </div>
}
