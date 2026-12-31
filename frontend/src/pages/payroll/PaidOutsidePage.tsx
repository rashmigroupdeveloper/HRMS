import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Ellipsis, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { leftText, monthText } from '@/lib/paid-outside'
import { ComeBackDialog, RemoveOutsideDialog, SetOutsideDialog } from '@/components/PaidOutsideDialogs'
import { Pager } from '@/components/Pager'
import { PaidOutsideSkeleton } from '@/components/skeletons/payroll/PaidOutsideSkeleton'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { toDateInput } from '@/lib/utils'
import { OUTSIDE_COLUMNS, OUTSIDE_TITLE, OUTSIDE_WIDTHS } from './components/outside-labels'

const PAGE_SIZE = 50
const positive = (text: string | null) => (text && /^\d+$/.test(text) && Number(text) > 0 && Number.isSafeInteger(Number(text)) ? Number(text) : undefined)

type Item = Awaited<ReturnType<typeof client.payroll.outside.list>>['items'][number]

// Paid outside HRMS (/manage/payroll/outside - the user, 2026-12-31): the people whose payroll is done outside HRMS - from
// which pay month, why, what HRMS has not deducted or paid yet - and their attendance of a month as Excel for whoever pays
// them. The "Paid outside HRMS" area over the whole company; the filters live in the address (company, show, page).
export function PaidOutsidePage() {
  const { can, ready } = useAccess()
  const [params, setParams] = useSearchParams()
  const filters = { companyId: positive(params.get('company')), show: params.get('show') === 'ALL' ? ('ALL' as const) : ('CURRENT' as const), page: positive(params.get('page')) ?? 1 }
  const query = useQuery(orpc.payroll.outside.list.queryOptions({ input: { ...filters, pageSize: PAGE_SIZE } }))
  const data = query.data
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<{ item: Item; what: 'back' | 'remove' } | null>(null)
  // the month of the attendance sheet: the pay month before the one running now, whose attendance is complete
  const [sheet, setSheet] = useState('')
  const month = sheet || (data ? toDateInput(new Date(Date.UTC(data.payMonth.getUTCFullYear(), data.payMonth.getUTCMonth() - 1, 1))).slice(0, 7) : '')
  const setFilter = (key: string, value: string) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        if (value) next.set(key, value)
        else next.delete(key)
        if (key !== 'page') next.delete('page')
        return next
      },
      { replace: true },
    )
  return (
    <div className="space-y-4">
      {/* (someone with this area alone has no Payroll page to go back to) */}
      {(!ready || can('PAYROLL')) && (
        <Link to="/manage/payroll" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />Payroll runs
        </Link>
      )}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title flex items-center gap-2">
          {OUTSIDE_TITLE}
          <InfoTip label="About people paid outside HRMS">
            <p>They stay on HRMS for attendance, leave and everything else, but no pay run has them. Their salary may still be kept here.</p>
            <p className="mt-2">PF, ESIC, professional tax and TDS are not worked out here for these people. Whoever runs their payroll must deposit those.</p>
          </InfoTip>
        </h1>
        {can('PAYROLL_OUTSIDE', 'WRITE') && (
          <Button variant="gold" className="h-10 rounded-full px-4" disabled={!data?.canAdd} onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add person
          </Button>
        )}
      </header>
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full space-y-1 sm:w-64">
            <Label htmlFor="po-company" className="text-xs text-muted-foreground">Company</Label>
            <NativeSelect id="po-company" className="w-full [&_select]:h-9" value={filters.companyId ? String(filters.companyId) : ''} onChange={(e) => setFilter('company', e.target.value)}>
              <NativeSelectOption value="">Every company</NativeSelectOption>
              {data?.companies.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} · {c.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="w-full space-y-1 sm:w-48">
            <Label htmlFor="po-show" className="text-xs text-muted-foreground">Show</Label>
            <NativeSelect id="po-show" className="w-full [&_select]:h-9" value={filters.show} onChange={(e) => setFilter('show', e.target.value === 'ALL' ? 'ALL' : '')}>
              <NativeSelectOption value="CURRENT">Outside now or later</NativeSelectOption>
              <NativeSelectOption value="ALL">Everyone, also back</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:ml-auto sm:w-auto">
            <div className="min-w-0 flex-1 space-y-1 sm:w-40 sm:flex-none">
              <Label htmlFor="po-month" className="text-xs text-muted-foreground">Attendance of</Label>
              <Input id="po-month" type="month" min="2000-01" max="2100-12" className="h-9" value={month} onChange={(e) => setSheet(e.target.value)} />
            </div>
            <ExportButton
              compact
              className="[&_button]:h-9"
              label="Attendance"
              title="Their paid and unpaid days of the month as Excel, for whoever runs their payroll"
              disabled={!/^\d{4}-\d{2}$/.test(month)}
              load={() => client.payroll.outside.attendance({ payMonth: new Date(`${month}-01T00:00:00Z`), companyId: filters.companyId })}
            />
          </div>
        </div>
        <FormError error={query.error} />
        {query.isPending ? (
          <PaidOutsideSkeleton label="Loading the people paid outside" />
        ) : data && (data.items.length === 0 ? (
          <EmptyState className="py-6" title="Nobody is paid outside HRMS" hint="Every employee is in the pay runs of their company." />
        ) : (
          <div className="overflow-x-auto">
            <Table aria-label="Paid outside HRMS" className="min-w-[860px] table-fixed text-[13px]">
              <TableHeader>
                <TableRow>{OUTSIDE_COLUMNS.map((h, i) => <TableHead key={h || 'actions'} style={{ width: OUTSIDE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h || <span className="sr-only">Actions</span>}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id} className="hover:bg-surface-2/60">
                    <TableCell className="px-2 py-1.5">
                      <p className="truncate font-medium">{can('EMPLOYEES') ? <Link className="underline-offset-4 hover:underline" to={`/manage/employees/${r.employee.employeeCode}`}>{r.employee.name}</Link> : r.employee.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">{r.employee.employeeCode}</p>
                    </TableCell>
                    <TableCell className="px-2 py-1.5">{r.company.code}</TableCell>
                    <TableCell className="px-2 py-1.5">{monthText(r.fromMonth)}</TableCell>
                    <TableCell className="px-2 py-1.5">{r.backFrom ? `From ${monthText(r.backFrom)}` : <span className="text-muted-foreground">Not planned</span>}</TableCell>
                    <TableCell className="px-2 py-1.5"><p className="line-clamp-2 break-words whitespace-normal" title={`${r.reason} - ${r.setBy?.name ?? ''}`}>{r.reason}</p></TableCell>
                    <TableCell className="px-2 py-1.5 whitespace-normal">{r.left.length ? <span className="inline-block text-warning-ink first-letter:uppercase">{leftText(r.left)}</span> : <span className="text-muted-foreground">Nothing</span>}</TableCell>
                    <TableCell className="px-2 py-1.5 text-right">
                      {r.canChange && (
                        <DropdownMenu>
                          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8 rounded-full" aria-label={`Change ${r.employee.name}`} />}><Ellipsis aria-hidden /></DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52 rounded-2xl p-2">
                            <DropdownMenuItem className="min-h-9" onClick={() => setOpen({ item: r, what: 'back' })}>{r.backFrom ? 'Change return month' : 'Pay in HRMS again'}</DropdownMenuItem>
                            <DropdownMenuItem className="min-h-9" onClick={() => setOpen({ item: r, what: 'remove' })}>Remove (a mistake)</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))}
        {data && <Pager page={filters.page} pages={Math.ceil(data.total / PAGE_SIZE)} onPage={(page) => setFilter('page', String(page))} />}
      </section>
      {adding && data && <SetOutsideDialog payMonth={data.payMonth} onClose={() => setAdding(false)} />}
      {open?.what === 'back' && data && <ComeBackDialog name={open.item.employee.name} entry={open.item} payMonth={data.payMonth} onClose={() => setOpen(null)} />}
      {open?.what === 'remove' && <RemoveOutsideDialog name={open.item.employee.name} entry={open.item} onClose={() => setOpen(null)} />}
    </div>
  )
}
