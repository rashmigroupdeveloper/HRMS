import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { FileSpreadsheet, Plus, Search } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { LoanListSkeleton } from '@/components/skeletons/loans/LoanListSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { orpc } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'
import { LoanApplyDialog } from './components/LoanApplyDialog'
import { LoanDrawer } from './components/LoanDrawer'
import { LoanSheetDrawer } from './components/LoanSheetDrawer'
import { LoanTypes } from './components/LoanTypes'
import { LOAN_COLUMNS, LOAN_TABS, LOAN_WIDTHS, LOANS_NOTE, LOANS_TITLE, METHOD, STATUS, type StatusKey } from './loan-labels'

const PAGE_SIZE = 50
const inr = (amount: number) => formatMoney(amount, 'INR')

// Loans and advances in the role portal (payroll stage 7): the loans of the companies the role covers in full with Payroll -
// asked for, to pay out, running, closed - and HR's loan types. Managing needs Payroll Edit over the employee's whole company.
export function LoansPage() {
  const [params, setParams] = useSearchParams()
  const tab = LOAN_TABS.some((t) => t.value === params.get('tab')) ? params.get('tab')! : 'loans'
  const [status, setStatus] = useState<StatusKey | ''>('')
  const [company, setCompany] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [asking, setAsking] = useState(false)
  const [bringing, setBringing] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const list = useQuery({
    ...orpc.loans.list.queryOptions({ input: { page, pageSize: PAGE_SIZE, ...(status && { status }), ...(company && { companyId: Number(company) }), ...(search.trim() && { search: search.trim() }) } }),
    enabled: tab === 'loans',
    placeholderData: (previous) => previous,
  })
  const data = list.data
  const canEdit = !!data?.companies.some((c) => c.canEdit)
  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <div className="flex min-h-12 flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <h1 className="page-title">{LOANS_TITLE}</h1>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="min-h-10 rounded-full" onClick={() => setBringing(true)}><FileSpreadsheet aria-hidden />Bring over from a sheet</Button>
            <Button variant="gold" className="min-h-10 rounded-full" onClick={() => setAsking(true)}><Plus aria-hidden />Loan for an employee</Button>
          </div>
        )}
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">{LOANS_NOTE}</p>
      </header>
      <Tabs value={tab} onValueChange={(value) => setParams((old) => { const next = new URLSearchParams(old); next.set('tab', String(value)); return next }, { replace: true })}>
        <PillTabsList aria-label="Loans sections">{LOAN_TABS.map((t) => <PillTabsTrigger key={t.value} value={t.value}>{t.label}</PillTabsTrigger>)}</PillTabsList>
        <TabsContent value="loans" className="mt-3">
          <section className="min-w-0 space-y-3 surface-card p-3 shadow-card sm:p-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_14rem_minmax(0,14rem)]">
              <div className="space-y-1">
                <Label htmlFor="loans-search">Employee</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input id="loans-search" className="h-9 pl-8" placeholder="Code or name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="loans-status">Show</Label>
                <NativeSelect id="loans-status" className="w-full [&_select]:h-9" value={status} onChange={(e) => { setStatus(e.target.value as StatusKey | ''); setPage(1) }}>
                  <NativeSelectOption value="">Every loan</NativeSelectOption>
                  {(Object.keys(STATUS) as StatusKey[]).map((s) => <NativeSelectOption key={s} value={s}>{STATUS[s][0]}{data?.counts[s] ? ` (${data.counts[s]})` : ''}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="loans-company">Company</Label>
                <NativeSelect id="loans-company" className="w-full [&_select]:h-9 [&_select]:truncate" value={company} onChange={(e) => { setCompany(e.target.value); setPage(1) }}>
                  <NativeSelectOption value="">{list.isPending ? 'Loading…' : 'All within full-company access'}</NativeSelectOption>
                  {data?.companies.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} · {c.name}</NativeSelectOption>)}
                </NativeSelect>
              </div>
            </div>
            <FormError error={list.error} />
            {list.isPending ? (
              <LoanListSkeleton label="Loading the loans" />
            ) : data && (data.items.length === 0 ? (
              <EmptyState className="py-6" title="No loans match" hint="Loans show for the companies your role covers in full with Payroll." />
            ) : (
              <div className="overflow-x-auto">
                <Table aria-label="Loans" className="min-w-[760px] table-fixed text-[13px]">
                  <TableHeader>
                    <TableRow>{LOAN_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: LOAN_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="px-2 py-1.5">
                          <button type="button" className="block max-w-full truncate text-left font-medium underline-offset-4 hover:underline focus-visible:underline" onClick={() => setOpen(l.id)}>{l.employee?.name ?? '—'}</button>
                          <p className="truncate text-xs text-muted-foreground">{l.employee?.employeeCode} · {l.company.code}</p>
                        </TableCell>
                        <TableCell className="px-2 py-1.5"><p className="truncate">{l.type.name}</p><p className="truncate text-xs text-muted-foreground">{METHOD[l.type.method]}</p></TableCell>
                        <TableCell className="px-2 py-1.5 tabular-nums">{inr(l.amount)}</TableCell>
                        <TableCell className="px-2 py-1.5 tabular-nums">{inr(l.instalment)}</TableCell>
                        <TableCell className="px-2 py-1.5 tabular-nums">{inr(l.outstanding)}</TableCell>
                        <TableCell className="px-2 py-1.5"><Pill tone={STATUS[l.status][1]} className="py-0.5">{STATUS[l.status][0]}</Pill></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
            {data && <Pager page={page} pages={Math.ceil(data.total / PAGE_SIZE)} onPage={setPage} />}
          </section>
        </TabsContent>
        <TabsContent value="types" className="mt-3"><LoanTypes /></TabsContent>
      </Tabs>
      {asking && <LoanApplyDialog forEmployee close={() => setAsking(false)} saved={() => setAsking(false)} />}
      {open !== null && <LoanDrawer id={open} close={() => setOpen(null)} />}
      {bringing && <LoanSheetDrawer onClose={() => setBringing(false)} />}
    </div>
  )
}
