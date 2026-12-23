import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useState } from 'react'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { SegmentedControl } from '@/components/SegmentedControl'
import { COMPONENT_COLUMNS, SalaryListRowsSkeleton } from '@/components/skeletons/salaries/SalaryListSkeleton'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SALARY_REASON } from '@/lib/choices'
import { client, orpc } from '@/lib/orpc'
import { InrEquivalent } from '@/components/InrEquivalent'
import { cn, formatDate, formatMoney } from '@/lib/utils'
import { FIRST_AMOUNT_HEADING, PAGE_SIZES, SALARY_LIST_HEADINGS, STATUS_CHOICES } from './salaries-labels'

// The Salaries page's list (the user, 2026-12-19): everyone's current salary - one row a person, the fixed CTC, the
// monthly gross and CTC and one column per salary component (monthly). Whose: the employees the active role's
// "Salary · Details" access covers by their legal company / plant / department (the server decides; the filters only narrow).
// A name opens that person in the page's "One employee" view (the same access).

type Status = (typeof STATUS_CHOICES)[number]['value']
type SalaryFilter = '' | 'WITH' | 'WITHOUT' | 'MISMATCH'
const FIELD = '[&_select]:h-8 [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card [&_select]:text-xs [&_select]:shadow-xs'
const STICKY = 'sticky left-0 z-10 bg-card'

export function SalaryList({ enabled = true, onOpen }: { enabled?: boolean; onOpen: (employeeCode: string) => void }) {
  const [search, setSearch] = useState('')
  const [company, setCompany] = useState('')
  const [plant, setPlant] = useState('')
  const [department, setDepartment] = useState('')
  const [status, setStatus] = useState<Status>('WORKING')
  const [salary, setSalary] = useState<SalaryFilter>('')
  // the annual fixed CTC range, as typed (whole rupees - digits only)
  const [ctcFrom, setCtcFrom] = useState('')
  const [ctcTo, setCtcTo] = useState('')
  // the salary structure recorded on the salary shown - an id, NONE (none recorded) or '' (any) - 2026-12-19
  const [structure, setStructure] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const plants = useQuery(orpc.organization.plants.list.queryOptions({ input: {} }))
  const departments = useQuery(orpc.organization.departments.list.queryOptions({ input: {} }))
  const structures = useQuery(orpc.organization.salaryStructures.list.queryOptions())
  const filters = {
    search: search.trim() || undefined,
    companyIds: company ? [Number(company)] : undefined,
    plantIds: plant ? [Number(plant)] : undefined,
    departmentIds: department ? [Number(department)] : undefined,
    status,
    salary: salary || undefined,
    ctcFrom: ctcFrom ? Number(ctcFrom) : undefined,
    ctcTo: ctcTo ? Number(ctcTo) : undefined,
    structureId: structure === 'NONE' ? ('NONE' as const) : structure ? Number(structure) : undefined,
  }
  const list = useQuery({ ...orpc.employees.salaries.list.queryOptions({ input: { ...filters, page, pageSize } }), placeholderData: keepPreviousData, enabled })
  // any filter change starts again on the first page
  const change = <T,>(set: (value: T) => void) => (value: T) => {
    set(value)
    setPage(1)
  }
  const shownPlants = (plants.data ?? []).filter((p) => !company || String(p.company.id) === company)
  const data = list.data
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const companyCode = (id: string) => companies.data?.find((c) => String(c.id) === id)?.code
  const selection = [
    STATUS_CHOICES.find((s) => s.value === status)?.label,
    companyCode(company),
    plants.data?.find((p) => String(p.id) === plant)?.name,
    departments.data?.find((d) => String(d.id) === department)?.name,
    salary === 'WITH' ? 'With a salary' : salary === 'WITHOUT' ? 'Without a salary' : salary === 'MISMATCH' ? 'Breakup not adding up to CTC' : '',
    ctcFrom || ctcTo ? `CTC ${ctcFrom || '0'} to ${ctcTo || 'any'}` : '',
    structure === 'NONE' ? 'No structure recorded' : structures.data?.find((st) => String(st.id) === structure)?.name,
    search.trim(),
  ].filter(Boolean).join(' · ')
  const select = (label: string, value: string, onChange: (value: string) => void, any: string, options: { value: string; label: string }[] | undefined, width: string) => (
    <NativeSelect aria-label={label} className={cn(FIELD, width, 'max-sm:w-[calc(50%-0.25rem)] [&_select]:w-full')} value={value} onChange={(e) => onChange(e.target.value)}>
      <NativeSelectOption value="">{options ? any : 'Loading…'}</NativeSelectOption>
      {options?.map((o) => (
        <NativeSelectOption key={o.value} value={o.value}>
          {o.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )

  return (
    <section className="surface-card space-y-3 p-4 shadow-card">
      {/* two short rows (the user, 2026-12-19 - "keep the height low"): the filters, the CTC range and who; then the
          counts, the salary-saved filter and the export - everything 32px high */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative w-full sm:w-52">
          <span className="sr-only">Search by name or employee code</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => change(setSearch)(e.target.value)} placeholder="Name or employee code" className="h-8 rounded-full border-transparent bg-card pl-8 text-xs shadow-xs" />
        </label>
        {select('Company', company, (v) => { change(setCompany)(v); setPlant('') }, 'Every company', companies.data?.map((c) => ({ value: String(c.id), label: c.code })), 'w-36')}
        {select('Plant', plant, change(setPlant), 'Every plant', plants.data && shownPlants.map((p) => ({ value: String(p.id), label: `${p.name} · ${p.company.code}` })), 'w-36')}
        {select('Department', department, change(setDepartment), 'Every department', departments.data?.map((d) => ({ value: String(d.id), label: d.name })), 'w-36')}
        <fieldset className="flex h-8 items-center gap-1 rounded-full bg-card pr-1 pl-3 text-xs shadow-xs max-sm:w-full">
          <legend className="sr-only">Annual CTC</legend>
          <span className="text-muted-foreground">CTC</span>
          {([['From', ctcFrom, setCtcFrom], ['To', ctcTo, setCtcTo]] as const).map(([label, value, set], i) => (
            <span key={label} className="flex items-center gap-1 max-sm:flex-1">
              {i === 1 && <span aria-hidden className="text-muted-foreground">–</span>}
              <Input
                aria-label={`Annual CTC ${label.toLowerCase()}`}
                inputMode="numeric"
                value={value}
                onChange={(e) => change(set)(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder={i === 0 ? 'Min / yr' : 'Max / yr'}
                className="h-6 w-20 rounded-full border-transparent bg-surface-2/70 px-2 text-xs tabular-nums shadow-none max-sm:w-full"
              />
            </span>
          ))}
        </fieldset>
        <SegmentedControl label="Employees" value={status} onChange={change(setStatus)} options={STATUS_CHOICES} />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
          {data ? (
            <>
              <span className="tabular-nums">
                {data.total.toLocaleString('en-IN')} {data.total === 1 ? 'employee' : 'employees'} · {data.withSalary.toLocaleString('en-IN')} with a salary ·{' '}
                {(data.total - data.withSalary).toLocaleString('en-IN')} without
              </span>
              <InfoTip label="Which salary is shown">
                The salary in force today; for someone whose first salary starts later, that one, marked with its start. Amounts are monthly unless the
                column says annual, each in the person's own currency - the CTC filter too. A salary that is not in INR also shows its live INR
                equivalent, for display only. Only the employees your Salary · Details access covers by their
                legal company, plant and department.
              </InfoTip>
            </>
          ) : (
            <Skeleton className="h-3 w-64 rounded-full" />
          )}
        </p>
        {select('Salary saved', salary, (v) => change(setSalary)(v as SalaryFilter), 'With or without salary', [{ value: 'WITH', label: 'With a salary' }, { value: 'WITHOUT', label: 'Without a salary' }, { value: 'MISMATCH', label: 'Breakup ≠ CTC' }], 'w-44')}
        {select('Salary structure', structure, change(setStructure), 'Any structure', structures.data && [...structures.data.map((st) => ({ value: String(st.id), label: st.name })), { value: 'NONE', label: 'None recorded' }], 'w-48')}
        <ExportButton compact className="ml-auto" disabled={!data?.total} load={() => client.employees.salaries.export({ ...filters, selection: selection.slice(0, 300) })} />
      </div>

      <FormError error={list.error} />

      <div className="overflow-x-auto rounded-2xl border border-border/60">
        <Table className="text-sm">
          <TableHeader>
            <TableRow>
              {SALARY_LIST_HEADINGS.map((heading, i) => (
                <TableHead key={heading} className={cn('whitespace-nowrap text-xs', i === 0 && STICKY, i >= FIRST_AMOUNT_HEADING && 'text-right')}>
                  {heading}
                </TableHead>
              ))}
              {!data &&
                Array.from({ length: COMPONENT_COLUMNS }, (_, i) => (
                  <TableHead key={i} className="text-right">
                    <Skeleton className="ml-auto h-3 w-14 rounded-full" />
                  </TableHead>
                ))}
              {data?.components.map((c) => (
                <TableHead key={c.id} className="text-right text-xs whitespace-nowrap">
                  {c.name}
                </TableHead>
              ))}
              <TableHead className="text-right text-xs whitespace-nowrap">Performance pay (annual)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className={cn(list.isFetching && list.isPlaceholderData && 'opacity-60')}>
            {!data && list.isPending && <SalaryListRowsSkeleton rows={pageSize > 8 ? 8 : pageSize} />}
            {data && !data.items.length && (
              <TableRow>
                <TableCell colSpan={SALARY_LIST_HEADINGS.length + data.components.length + 1} className="py-8 text-center text-sm text-muted-foreground">
                  No employees match.
                </TableCell>
              </TableRow>
            )}
            {data?.items.map((item) => {
              const s = item.salary
              const money = (amount: number | null | undefined) => (s && amount != null ? formatMoney(amount, s.currency) : '')
              return (
                <TableRow key={item.employeeCode}>
                  <TableCell className={cn(STICKY, 'max-w-64 py-1.5')}>
                    <button type="button" onClick={() => onOpen(item.employeeCode)} className="block max-w-full truncate text-left font-medium hover:underline">
                      {item.name}
                    </button>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.employeeCode}
                      {item.designation && ` · ${item.designation}`}
                      {item.status !== 'ACTIVE' && ` · ${item.status === 'ON_NOTICE' ? 'On notice' : 'Left'}`}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-64 py-1.5 text-xs">
                    <span className="block truncate">
                      {item.company.code} · {item.plant.name}
                    </span>
                    <span className="block truncate text-muted-foreground">{item.department ?? 'No department'}</span>
                  </TableCell>
                  {s ? (
                    <>
                      <TableCell className="py-1.5 text-xs whitespace-nowrap">
                        <span className={cn(s.upcoming && 'font-medium text-warning-ink')}>
                          {s.upcoming ? 'Starts ' : ''}
                          {formatDate(s.effectiveFrom)}
                        </span>
                        <span className="block text-muted-foreground">{SALARY_REASON[s.reason]}</span>
                      </TableCell>
                      <TableCell className={cn('max-w-44 truncate text-xs', !s.structure && 'text-muted-foreground')} title={s.structure?.name}>
                        {s.structure?.name ?? 'None recorded'}
                      </TableCell>
                      <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">
                        {money(s.annualCtc)}
                        <InrEquivalent amount={s.annualCtc} currency={s.currency} className="justify-end" />
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap tabular-nums">{money(s.monthlyGross)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap tabular-nums">
                        {money(s.monthlyCtc)}
                        {s.breakupDifference !== 0 && (
                          <span className="block text-xs font-medium text-warning-ink" title="The monthly breakup does not add up to the annual CTC / 12">
                            {s.breakupDifference > 0 ? '+' : '−'}
                            {money(Math.abs(s.breakupDifference))} vs CTC
                          </span>
                        )}
                      </TableCell>
                      {data.components.map((c) => (
                        <TableCell key={c.id} className="text-right whitespace-nowrap text-muted-foreground tabular-nums">
                          {money(s.lines.find((l) => l.salaryComponentId === c.id)?.monthlyAmount)}
                        </TableCell>
                      ))}
                      <TableCell className="text-right whitespace-nowrap text-muted-foreground tabular-nums">{money(s.performancePayAnnual)}</TableCell>
                    </>
                  ) : (
                    <TableCell colSpan={SALARY_LIST_HEADINGS.length - 2 + data.components.length + 1} className="text-xs text-muted-foreground">
                      No salary saved
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Rows a page
          <NativeSelect className={FIELD} value={String(pageSize)} onChange={(e) => change(setPageSize)(Number(e.target.value))}>
            {PAGE_SIZES.map((size) => (
              <NativeSelectOption key={size} value={String(size)}>
                {size}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Pager page={page} pages={pages} onPage={setPage} />
      </div>
    </section>
  )
}
