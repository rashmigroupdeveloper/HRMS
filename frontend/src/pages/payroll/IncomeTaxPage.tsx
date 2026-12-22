import { useDeferredValue, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, Download, ListChecks, Pencil, Search, UsersRound } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { TaxPeopleSkeleton } from '@/components/skeletons/payroll/TaxPeopleSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { downloadFile, formatDate, formatDateTime, formatMoney, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { ClaimHeadsSection } from './components/ClaimHeadsSection'
import { TaxPersonDrawer } from './components/TaxPersonDrawer'
import { PROOF_NONE, PROOF_TITLE, PERIOD_NONE, PERIOD_TITLE, REGIME_NAME, TAX_PAGE_NOTE, TAX_PAGE_TITLE, TAX_PEOPLE_COLUMNS, TAX_PEOPLE_WIDTHS, YEAR_SHEET_BUTTON, YEAR_SHEET_HINT, YEAR_SHEET_NEEDS, nextTaxYear, taxYearLabel, taxYearOf, type Regime } from './components/tax-labels'

const PAGE_SIZE = 50
const inr = (amount: number) => formatMoney(amount, 'INR')
type Setting = NonNullable<Awaited<ReturnType<typeof client.payroll.taxDeclarations.list>>['setting']>

// Payroll › Income tax (payroll stage 7, the tax year): the people of one company in a tax year with their regime and what
// they declared (Payroll View over the whole company), and the period in which employees choose their regime - one for
// every company, set with Payroll Edit for all of them. A row opens the person: the declaration, the tax sheet (Salary
// View), and - with Payroll Edit over the whole company - the regime and a paper declaration entered for them. "Yearly
// sheet" (part 4): the tax year of the company's approved runs as Excel - with Salary View over the whole company.
// Two tabs (the user, 2026-12-22): Declarations (the above) and Claim heads (?tab=heads - what may be claimed, with the
// details each line asks for and the proof checklist; moved here from Statutory settings, beside the review).
export function IncomeTaxPage() {
  const { ready, can, coversWhole } = useAccess()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'heads' ? 'heads' : 'people'
  // the claim heads: one list for the group (Payroll View; a change needs Payroll Edit for every company)
  const settings = useQuery({ ...orpc.payroll.statutory.list.queryOptions(), enabled: tab === 'heads' })
  const canChangeHeads = settings.data ? settings.data.canChange : ready && can('PAYROLL', 'WRITE')
  const today = todayDay()
  const current = taxYearOf(today)
  const years = [new Date(Date.UTC(current.getUTCFullYear() - 1, 3, 1)), current, nextTaxYear(current)]
  const [year, setYear] = useState(String(current.getUTCFullYear()))
  const [company, setCompany] = useState('')
  const [regime, setRegime] = useState<Regime | ''>('')
  const [declared, setDeclared] = useState<'yes' | 'no' | 'review' | ''>('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string | null>(null)
  const [period, setPeriod] = useState(false)
  const [sheet, setSheet] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const deferred = useDeferredValue(search.trim())
  const taxYearFrom = new Date(Date.UTC(Number(year), 3, 1))
  // the companies the role covers in full with Payroll (as the payroll runs list them)
  const setup = useQuery({ ...orpc.payroll.setup.queryOptions({ input: { payMonth: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) } }), enabled: ready && can('PAYROLL') })
  const companies = setup.data?.companies ?? []
  const companyId = company ? Number(company) : companies[0]?.id
  const list = useQuery({
    ...orpc.payroll.taxDeclarations.list.queryOptions({ input: { companyId: companyId ?? 0, taxYearFrom, page, pageSize: PAGE_SIZE, ...(regime && { regime }), ...(declared === 'review' ? { toReview: true } : declared ? { declared: declared === 'yes' } : {}), ...(deferred && { search: deferred }) } }),
    enabled: companyId !== undefined,
    placeholderData: keepPreviousData,
  })
  const data = list.data
  const change = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(1); setSheet((s) => ({ ...s, error: null })) }
  // the yearly sheet shows everyone's pay: Salary View over the whole company as well (the server checks it too)
  const seesPay = companyId !== undefined && coversWhole('SALARY', 'READ', { companyId })
  const downloadSheet = async () => {
    if (companyId === undefined) return
    setSheet({ busy: true, error: null })
    let failed: string | null = null
    await downloadFile(() => client.payroll.taxDeclarations.yearSheet({ companyId, taxYearFrom }), (message) => { failed = message })
    setSheet({ busy: false, error: failed })
  }
  return (
    <div className="space-y-4">
      <Link to="/manage/payroll" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />Payroll runs
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <header className="min-w-0 space-y-1">
          <h1 className="page-title">{TAX_PAGE_TITLE}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{TAX_PAGE_NOTE}</p>
        </header>
        {/* always in its place (the page does not jump when the companies arrive): usable once the company is known and
            the role has Salary View over all of it */}
        <div className="space-y-1 sm:text-right">
          <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" title={companyId === undefined ? undefined : seesPay ? YEAR_SHEET_HINT : YEAR_SHEET_NEEDS} disabled={!seesPay || sheet.busy} onClick={() => void downloadSheet()}>
            <Download className="size-4" aria-hidden />{sheet.busy ? 'Preparing…' : `${YEAR_SHEET_BUTTON} · ${taxYearLabel(taxYearFrom)}`}
          </Button>
          {sheet.error && <p role="alert" className="max-w-xs text-xs text-negative-ink">{sheet.error}</p>}
        </div>
      </div>
      <Tabs value={tab} onValueChange={(value) => setParams((old) => { const next = new URLSearchParams(old); if (value === 'heads') next.set('tab', 'heads'); else next.delete('tab'); return next }, { replace: true })}>
        <PillTabsList aria-label="Income tax sections">
          <PillTabsTrigger value="people" className="gap-1.5"><UsersRound aria-hidden className="size-4" />Declarations</PillTabsTrigger>
          <PillTabsTrigger value="heads" className="gap-1.5"><ListChecks aria-hidden className="size-4" />Claim heads</PillTabsTrigger>
        </PillTabsList>
        <TabsContent value="heads" className="mt-3">
          <FormError error={settings.error} />
          <ClaimHeadsSection data={settings.data} pending={settings.isPending} canChange={canChangeHeads} />
        </TabsContent>
        <TabsContent value="people" className="mt-3">
          <section className="min-w-0 space-y-3 surface-card p-3 shadow-card sm:p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,14rem)_8rem_10rem_11rem_minmax(0,1fr)]">
              <div className="space-y-1">
                <Label htmlFor="tax-company">Company</Label>
                <NativeSelect id="tax-company" className="w-full [&_select]:h-9 [&_select]:truncate" value={company || (companyId ? String(companyId) : '')} onChange={(e) => change(setCompany)(e.target.value)}>
                  {setup.isPending && <NativeSelectOption value="">Loading…</NativeSelectOption>}
                  {companies.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} - {c.name}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tax-year">Tax year</Label>
                <NativeSelect id="tax-year" className="w-full [&_select]:h-9" value={year} onChange={(e) => change(setYear)(e.target.value)}>
                  {years.map((y) => <NativeSelectOption key={y.getTime()} value={String(y.getUTCFullYear())}>{taxYearLabel(y)}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tax-regime-filter">Regime</Label>
                <NativeSelect id="tax-regime-filter" className="w-full [&_select]:h-9" value={regime} onChange={(e) => change(setRegime)(e.target.value as Regime | '')}>
                  <NativeSelectOption value="">Any</NativeSelectOption>
                  {(Object.keys(REGIME_NAME) as Regime[]).map((r) => <NativeSelectOption key={r} value={r}>{REGIME_NAME[r]}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tax-declared">Declaration</Label>
                <NativeSelect id="tax-declared" className="w-full [&_select]:h-9" value={declared} onChange={(e) => change(setDeclared)(e.target.value as 'yes' | 'no' | 'review' | '')}>
                  <NativeSelectOption value="">Everyone</NativeSelectOption>
                  <NativeSelectOption value="yes">Declared something</NativeSelectOption>
                  <NativeSelectOption value="no">Declared nothing</NativeSelectOption>
                  <NativeSelectOption value="review">Lines to review</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="tax-search">Employee</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input id="tax-search" className="h-9 pl-8" placeholder="Code or name" value={search} onChange={(e) => change(setSearch)(e.target.value)} />
                </div>
              </div>
            </div>

            {/* the period in which employees choose their regime - one for every company */}
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl bg-surface-2/50 px-3 py-2 text-sm">
              <p className="min-w-0">
                <span className="font-medium">{PERIOD_TITLE}, {taxYearLabel(taxYearFrom)}:</span>{' '}
                {list.isPending ? (
                  <Skeleton className="inline-block h-3.5 w-56 max-w-full align-middle" />
                ) : data?.setting ? (
                  <span>{formatDate(data.setting.regimeChoiceFrom)} to {formatDate(data.setting.regimeChoiceTo)}{data.setting.joinerChoiceDays > 0 && ` · joiners for ${data.setting.joinerChoiceDays} days from joining`}</span>
                ) : (
                  <span className="text-muted-foreground">{PERIOD_NONE}</span>
                )}
                {/* the proof period (part 2): the declaration locks at its start; after it only accepted amounts count */}
                {data && (
                  <span className="block">
                    <span className="font-medium">{PROOF_TITLE}:</span>{' '}
                    {data.proof.from ? <span>{formatDate(data.proof.from)} to {formatDate(data.proof.to)}{data.proof.due ? ' - over: only accepted amounts count' : data.proof.open ? ' - running' : ''}</span> : <span className="text-muted-foreground">{PROOF_NONE}</span>}
                  </span>
                )}
              </p>
              {data?.canChangeSetting && <Button variant="secondary" size="sm" className="gap-1.5 rounded-full" onClick={() => setPeriod(true)}><Pencil className="size-3.5" aria-hidden />{data.setting ? 'Change' : 'Open the period'}</Button>}
            </div>

            <FormError error={setup.error ?? list.error} />
            {list.isPending && (setup.isPending || companyId !== undefined) ? (
              <TaxPeopleSkeleton label="Loading the declarations" />
            ) : !companies.length && !setup.isPending ? (
              !setup.error && <EmptyState className="py-6" title="No company to show" hint="Income-tax declarations follow Payroll access covering a whole company." />
            ) : data && data.total === 0 ? (
              <EmptyState className="py-6" title="Nobody for these filters" hint="Everyone on the company’s rolls in the tax year is listed - try other filters." />
            ) : data ? (
              <>
                <div className="overflow-x-auto">
                  <Table aria-label="Income-tax declarations" className="min-w-[720px] table-fixed text-[13px]">
                    <TableHeader>
                      <TableRow>{TAX_PEOPLE_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: TAX_PEOPLE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.items.map((p) => (
                        <TableRow key={p.employeeCode} className="cursor-pointer" tabIndex={0} onClick={() => setOpen(p.employeeCode)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(p.employeeCode) } }}>
                          <TableCell className="px-2 py-1.5"><p className="truncate leading-5 font-medium">{p.name}{p.own && <span className="ml-1.5 text-xs font-normal text-muted-foreground">you</span>}</p><p className="text-xs leading-4 text-muted-foreground tabular-nums">{p.employeeCode}</p></TableCell>
                          <TableCell className="px-2 py-1.5"><Pill tone={p.regime === 'OLD' ? 'gold' : 'neutral'} className="py-0.5">{REGIME_NAME[p.regime]}{!p.regimeChosen && ' (no choice)'}</Pill></TableCell>
                          <TableCell className="px-2 py-1.5 tabular-nums">{p.claimLines ? `${inr(p.claimed)} · ${p.claimLines} ${p.claimLines === 1 ? 'line' : 'lines'}` : <span className="text-muted-foreground">—</span>}{p.toReview > 0 && <span className="block text-xs text-warning-ink">{p.toReview} to review</span>}</TableCell>
                          <TableCell className="px-2 py-1.5 tabular-nums">{p.rent ? inr(p.rent) : <span className="text-muted-foreground">—</span>}</TableCell>
                          <TableCell className="px-2 py-1.5 text-xs text-muted-foreground">{p.changedAt ? formatDateTime(p.changedAt) : '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>{data.total} {data.total === 1 ? 'person' : 'people'}</span>
                  <Pager page={page} pages={Math.max(1, Math.ceil(data.total / PAGE_SIZE))} onPage={setPage} />
                </div>
              </>
            ) : null}
          </section>
        </TabsContent>
      </Tabs>
      {open && <TaxPersonDrawer key={`${open}-${year}`} employeeCode={open} taxYearFrom={taxYearFrom} close={() => setOpen(null)} />}
      {period && data && <PeriodDialog taxYearFrom={taxYearFrom} current={data.setting} close={() => setPeriod(false)} />}
    </div>
  )
}

// The period in which employees choose their regime for a tax year, and the days a joiner gets
function PeriodDialog({ taxYearFrom, current, close }: { taxYearFrom: Date; current: Setting | null; close: () => void }) {
  const [from, setFrom] = useState(toDateInput(current?.regimeChoiceFrom ?? taxYearFrom))
  const [to, setTo] = useState(toDateInput(current?.regimeChoiceTo))
  const [days, setDays] = useState(String(current?.joinerChoiceDays ?? ''))
  const [proofFrom, setProofFrom] = useState(toDateInput(current?.proofFrom))
  const [proofTo, setProofTo] = useState(toDateInput(current?.proofTo))
  const [initial] = useState(() => JSON.stringify({ from, to, days, proofFrom, proofTo }))
  const queryClient = useQueryClient()
  const save = useMutation({
    ...orpc.payroll.taxDeclarations.saveYearSetting.mutationOptions(),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: orpc.payroll.taxDeclarations.key() }); close() },
  })
  const [first, last] = [fromDateInput(from), fromDateInput(to)]
  const [proofFirst, proofLast] = [fromDateInput(proofFrom), fromDateInput(proofTo)]
  // the proof period: both days or neither
  const proofValid = (!proofFrom && !proofTo) || (!!proofFirst && !!proofLast && proofLast >= proofFirst)
  const valid = !!first && !!last && last >= first && /^\d{1,2}$/.test(days.trim()) && Number(days) <= 90 && proofValid
  const dirty = JSON.stringify({ from, to, days, proofFrom, proofTo }) !== initial
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={dirty && !save.isSuccess} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Periods of the tax year</DialogTitle>
        <DialogDescription>Tax year {taxYearLabel(taxYearFrom)}, for every company. Inside it employees choose and change their regime in self-service; after it only HR changes it, with a reason.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate({ taxYearFrom, regimeChoiceFrom: first!, regimeChoiceTo: last!, joinerChoiceDays: Number(days), proofFrom: proofFirst ?? null, proofTo: proofLast ?? null }) }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="period-from">First day</Label><Input id="period-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="period-to">Last day</Label><Input id="period-to" type="date" className="h-9" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="period-days">Days for someone who joins in the tax year</Label>
            <Input id="period-days" className="h-9 w-28 tabular-nums" inputMode="numeric" maxLength={2} value={days} onChange={(e) => setDays(e.target.value)} />
            <p className="text-xs text-muted-foreground">From their joining day, even after the period is over. 0 = joiners follow the period only.</p>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">{PROOF_TITLE}</legend>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="proof-from">First day</Label><Input id="proof-from" type="date" className="h-9" value={proofFrom} onChange={(e) => setProofFrom(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="proof-to">Last day</Label><Input id="proof-to" type="date" className="h-9" value={proofTo} onChange={(e) => setProofTo(e.target.value)} /></div>
            </div>
            <p className="text-xs text-muted-foreground">Inside the tax year, e.g. January and February. From the first day employees can no longer change their declaration and attach proofs instead; after the last day only what HR accepted counts in the monthly tax. Leave both empty for no proof period yet.</p>
          </fieldset>
        </fieldset>
        <FormError error={save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!valid || !dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
