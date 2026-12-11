import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Gift, Layers, RotateCcw, TrendingUp, Users, Wallet } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { Pill, type Tone } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { IncentivesReportSkeleton } from '@/components/skeletons/payroll/IncentivesReportSkeleton'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'
import {
  KIND_LABELS,
  PAYROLL_COLUMNS,
  SALARY_COLUMNS,
  STATUS_LABELS,
  type IncentiveKind,
  type IncentiveSource,
  type IncentiveStatusFilter,
} from './components/incentives-labels'

const PAGE_SIZE = 25

const salaryDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})
const monthLabel = new Intl.DateTimeFormat('en-GB', {
  month: 'short', year: 'numeric', timeZone: 'UTC',
})

function money(n: number, currency = 'INR') {
  return formatMoney(n, currency)
}

function statusTone(status: string): Tone {
  if (status === 'ACTIVE' || status === 'FINALISED') return 'positive'
  if (status === 'ON_NOTICE' || status === 'IN_APPROVAL') return 'gold'
  return 'neutral'
}

function EmployeeLink({ code, name, linked, compact = false }: {
  code: string; name: string; linked: boolean; compact?: boolean
}) {
  const cls = compact
    ? 'inline-flex min-h-9 items-center text-sm font-medium'
    : 'font-medium'
  if (!linked) return <span className={cls}>{name}</span>
  return (
    <Link
      to={`/manage/employees/${code}?tab=salary`}
      className={cn(cls, 'underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
    >
      {name}
    </Link>
  )
}

export function IncentivesReportPage() {
  const { ready, can } = useAccess()
  const [params] = useSearchParams()

  const canSalary = ready && can('EMPLOYEES') && can('SALARY')
  const canPayroll = ready && can('PAYROLL') && can('SALARY')

  const initialCompanyRaw = Number(params.get('company'))
  const [source, setSource] = useState<IncentiveSource>('SALARY')
  const [kind, setKind] = useState<IncentiveKind>('ALL')
  const [statusFilter, setStatusFilter] = useState<IncentiveStatusFilter>('ALL_EVER')
  const [companyId, setCompanyId] = useState<number | undefined>(
    Number.isInteger(initialCompanyRaw) && initialCompanyRaw > 0 ? initialCompanyRaw : undefined,
  )
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [page, setPage] = useState(1)

  const effectiveSource: IncentiveSource = canPayroll && (source === 'PAYROLL' || !canSalary) ? 'PAYROLL' : 'SALARY'

  const input = {
    source: effectiveSource,
    kind,
    statusFilter,
    companyId,
    search: deferredSearch.trim() || undefined,
    page,
    pageSize: PAGE_SIZE,
  }

  const authorized = effectiveSource === 'PAYROLL' ? canPayroll : canSalary

  const query = useQuery({
    ...orpc.payroll.variablePay.get.queryOptions({ input }),
    enabled: authorized,
    retry: false,
  })
  const data = authorized && !query.isError ? query.data : undefined

  const resetPage = () => setPage(1)
  const resetFilters = () => {
    setKind('ALL')
    setStatusFilter('ALL_EVER')
    setCompanyId(undefined)
    setSearch('')
    setPage(1)
  }

  const isSalarySource = effectiveSource === 'SALARY'
  const kpi = data?.source === 'SALARY' ? data.kpi : null
  const performanceTotals = kpi?.activeTotals.filter((a) => a.performancePayAnnual > 0 || a.perfBonusMonthly > 0) ?? []
  const bonusTotals = kpi?.activeTotals.filter((a) => a.bonusMonthly > 0) ?? []
  const allowanceTotals = kpi?.activeTotals.filter((a) => a.allowancesMonthly > 0) ?? []
  const total = data?.total ?? 0
  const pages = Math.ceil(total / PAGE_SIZE)
  const hasFilters = kind !== 'ALL' || statusFilter !== 'ALL_EVER' || companyId !== undefined || search.trim().length > 0
  const backTo = !canPayroll && canSalary ? '/manage/organisation-dashboard' : '/manage/payroll'
  const backLabel = !canPayroll && canSalary ? 'Workforce' : 'Payroll runs'
  const perfShare = kpi && kpi.everRecipients > 0 ? Math.min(100, Math.round((kpi.activeWithPerfPay / kpi.everRecipients) * 100)) : 0

  const sourceOptions = [
    ...(canSalary ? [{ value: 'SALARY' as const, label: 'Salary structure' }] : []),
    ...(canPayroll ? [{ value: 'PAYROLL' as const, label: 'Monthly inputs' }] : []),
  ]

  return (
    <div className="crextio-enter space-y-4">
      {/* Header band */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={backTo}
            className="group/back inline-flex min-h-9 items-center gap-1 rounded-full bg-card py-1 pr-3.5 pl-2 text-sm text-foreground shadow-card outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4 transition-transform duration-150 group-hover/back:-translate-x-0.5" aria-hidden />
            {backLabel}
          </Link>
          <div className="mt-1.5 flex items-center gap-1.5">
            <h1 className="page-title">Variable pay &amp; incentives</h1>
            <InfoTip label="About variable pay, incentives and Excel exports">
              <p className="font-medium text-foreground">What this report includes</p>
              <p className="mt-1">
                <strong>Salary structure</strong> tracks annual performance pay, monthly performance bonuses, fixed bonuses and allowances from CTC revisions effective by today.
              </p>
              <p className="mt-1">
                <strong>Monthly inputs</strong> lists entered-monthly earnings from pay runs. Excel exports include all itemized allowance columns plus a dedicated sheet for every historical incentive &amp; performance bonus revision.
              </p>
            </InfoTip>
          </div>
        </div>

        <ExportButton
          disabled={!authorized || !data || query.isFetching}
          title="Download Excel workbook (summary, incentives & monthly inputs)"
          load={() => client.payroll.variablePay.export(input)}
        />
      </header>

      {/* Access guard */}
      {ready && !canSalary && !canPayroll && (
        <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          Salary View access together with Employees View or Payroll View is required to view variable pay and incentives.
        </p>
      )}

      {/* Filter bar */}
      {(canSalary || canPayroll) && (
        <div className="surface-card flex flex-wrap items-center gap-2 p-2.5 shadow-card sm:p-3">
          {sourceOptions.length > 1 && (
            <SegmentedControl
              tone="hero"
              label="Data source"
              value={effectiveSource}
              onChange={(next) => { setSource(next); setCompanyId(undefined); resetPage() }}
              options={sourceOptions}
            />
          )}

          <NativeSelect
            aria-label="Company"
            className="w-full sm:w-48 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
            value={companyId ?? ''}
            disabled={!data}
            onChange={(e) => { setCompanyId(Number(e.target.value) || undefined); resetPage() }}
          >
            <NativeSelectOption value="">All companies</NativeSelectOption>
            {data?.companies.map((company) => (
              <NativeSelectOption key={company.id} value={company.id}>
                {company.code} · {company.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          {isSalarySource && (
            <NativeSelect
              aria-label="Variable pay kind"
              className="w-full sm:w-48 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
              value={kind}
              onChange={(e) => { setKind(e.target.value as IncentiveKind); resetPage() }}
            >
              {(Object.entries(KIND_LABELS) as [IncentiveKind, string][]).map(([k, label]) => (
                <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>
              ))}
            </NativeSelect>
          )}

          {isSalarySource && (
            <NativeSelect
              aria-label="Employee status"
              className="w-full sm:w-48 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as IncentiveStatusFilter); resetPage() }}
            >
              {(Object.entries(STATUS_LABELS) as [IncentiveStatusFilter, string][]).map(([k, label]) => (
                <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>
              ))}
            </NativeSelect>
          )}

          <Input
            type="search"
            aria-label={isSalarySource ? 'Search by name or employee code' : 'Search by employee, component or note'}
            placeholder={isSalarySource ? 'Name or code…' : 'Employee, component or note…'}
            className="h-9 w-full rounded-full sm:min-w-44 sm:flex-1 sm:max-w-64"
            value={search}
            maxLength={100}
            onChange={(e) => { setSearch(e.target.value); resetPage() }}
          />

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-xs font-medium text-foreground transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </button>
          )}
        </div>
      )}

      <FormError error={query.error} />

      {!ready || (authorized && query.isPending) ? (
        <IncentivesReportSkeleton source={effectiveSource} />
      ) : (
        <div className="space-y-4">
          {/* SALARY source KPI grid */}
          {isSalarySource && kpi && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
              <button
                type="button"
                onClick={() => { setKind('PERFORMANCE_PAY'); setStatusFilter('ACTIVE_CURRENT'); resetPage() }}
                className={cn(
                  'col-span-2 flex flex-col justify-between rounded-3xl bg-hero p-4 text-left text-hero-foreground shadow-card outline-none transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-gold motion-reduce:hover:translate-y-0 sm:p-5 lg:col-span-1',
                  kind === 'PERFORMANCE_PAY' && statusFilter === 'ACTIVE_CURRENT' && 'ring-2 ring-gold',
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-hero-muted">
                    <span>Active perf. pay &amp; incentives</span>
                    <TrendingUp className="size-4 text-gold" aria-hidden />
                  </div>
                  <p className="crextio-display mt-2 text-hero-foreground">
                    {kpi.activeWithPerfPay.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="mt-2.5 space-y-2">
                  <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-hero-foreground/10">
                    <span className="crextio-bar-fill block h-full rounded-full bg-gold" style={{ width: `${perfShare}%` }} />
                  </div>
                  <p className="text-xs text-hero-muted tabular-nums">
                    {performanceTotals.length
                      ? performanceTotals
                        .map((a) => [
                          a.performancePayAnnual > 0 ? `${money(a.performancePayAnnual, a.currency)} / yr` : null,
                          a.perfBonusMonthly > 0 ? `${money(a.perfBonusMonthly, a.currency)} / mo` : null,
                        ].filter(Boolean).join(' + '))
                        .join(' · ')
                      : 'No active performance pay'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => { setKind('ALL'); setStatusFilter('ALL_EVER'); resetPage() }}
                data-interactive="true"
                data-active={kind === 'ALL' && statusFilter === 'ALL_EVER' ? 'true' : undefined}
                className="surface-card flex flex-col justify-between p-4 text-left shadow-card outline-none transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:translate-y-0 sm:p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                    <span>Ever recipients</span>
                    <Gift className="size-4" aria-hidden />
                  </div>
                  <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums sm:text-[2rem] sm:leading-none">
                    {kpi.everRecipients.toLocaleString('en-IN')}
                  </p>
                </div>
                <p className="mt-2.5 text-xs text-muted-foreground">
                  Across past &amp; current salaries
                </p>
              </button>

              <button
                type="button"
                onClick={() => { setKind('BONUS'); setStatusFilter('ACTIVE_CURRENT'); resetPage() }}
                data-interactive="true"
                data-active={kind === 'BONUS' && statusFilter === 'ACTIVE_CURRENT' ? 'true' : undefined}
                className="surface-card flex flex-col justify-between p-4 text-left shadow-card outline-none transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:translate-y-0 sm:p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                    <span>Active fixed bonus</span>
                    <Wallet className="size-4" aria-hidden />
                  </div>
                  <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums sm:text-[2rem] sm:leading-none">
                    {kpi.activeWithBonus.toLocaleString('en-IN')}
                  </p>
                </div>
                <p className="mt-2.5 text-xs text-muted-foreground tabular-nums">
                  {bonusTotals.length ? bonusTotals.map((a) => `${money(a.bonusMonthly, a.currency)} / mo`).join(' · ') : 'No active bonus'}
                </p>
              </button>

              <div className="surface-card flex flex-col justify-between p-4 shadow-card sm:p-5">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                    <span>Matching filter</span>
                    <Users className="size-4" aria-hidden />
                  </div>
                  <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums sm:text-[2rem] sm:leading-none">
                    {total.toLocaleString('en-IN')}
                  </p>
                </div>
                <p className="mt-2.5 text-xs text-muted-foreground tabular-nums">
                  {kind === 'ALLOWANCES' && allowanceTotals.length
                    ? `Allowances: ${allowanceTotals.map((a) => `${money(a.allowancesMonthly, a.currency)} / mo`).join(' · ')}`
                    : `${KIND_LABELS[kind]}`}
                </p>
              </div>
            </div>
          )}

          {/* PAYROLL source KPI grid */}
          {!isSalarySource && data?.source === 'PAYROLL' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-hero-muted">
                  <span>Monthly incentive inputs</span>
                  <Layers className="size-4 text-gold" aria-hidden />
                </div>
                <p className="crextio-display mt-2 text-hero-foreground">{total.toLocaleString('en-IN')}</p>
                <p className="mt-2.5 text-xs text-hero-muted">Entered-monthly EARNING items in pay runs</p>
              </div>

              <div className="surface-card p-4 shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span>Total entered amount</span>
                  <Wallet className="size-4" aria-hidden />
                </div>
                <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums sm:text-[2rem] sm:leading-none">
                  {money(data.totalAmount)}
                </p>
                <p className="mt-2.5 text-xs text-muted-foreground">Sum across all matching inputs</p>
              </div>

              <div className="surface-card p-4 shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span>Pay runs on page</span>
                  <Users className="size-4" aria-hidden />
                </div>
                <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums sm:text-[2rem] sm:leading-none">
                  {new Set(data.items.map((item) => item.runId)).size.toLocaleString('en-IN')}
                </p>
                <p className="mt-2.5 text-xs text-muted-foreground">Open any month row to inspect the run</p>
              </div>
            </div>
          )}

          {/* SALARY source table */}
          {isSalarySource && data?.source === 'SALARY' && (
            <section className="surface-card space-y-3 p-4 shadow-card sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-medium">Salary structure — variable components</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {total.toLocaleString('en-IN')} {total === 1 ? 'employee' : 'employees'} · page {page} of {Math.max(1, pages)}
                </span>
              </div>

              {total === 0 ? (
                <EmptyState
                  title="No employees match these filters."
                  hint="Try switching variable kind to All variable pay, including past revisions, or clearing the search."
                />
              ) : (
                <>
                  {/* Phone card list (< 768px) */}
                  <ul className="space-y-2.5 md:hidden">
                    {data.items.map((emp) => (
                      <li key={emp.employeeCode} className="rounded-2xl bg-surface-2/60 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <EmployeeLink code={emp.employeeCode} name={emp.name} linked={can('EMPLOYEES')} compact />
                            <p className="text-xs text-muted-foreground">
                              <span className="tabular-nums">{emp.employeeCode}</span>
                              {emp.company ? ` · ${emp.company.code}` : ''}
                              {emp.plant ? ` · ${emp.plant.code}` : ''}
                              {emp.designation ? ` · ${emp.designation}` : ''}
                            </p>
                          </div>
                          <Pill tone={statusTone(emp.status)}>{emp.status.replace('_', ' ')}</Pill>
                        </div>
                        {emp.salary && (
                          <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border/60 pt-2.5 text-xs">
                            <div>
                              <dt className="text-muted-foreground">Perf. pay / yr</dt>
                              <dd className="font-medium tabular-nums">
                                {emp.salary.performancePayAnnual > 0
                                  ? money(emp.salary.performancePayAnnual, emp.salary.currency)
                                  : '—'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Annual CTC</dt>
                              <dd className="font-medium tabular-nums">
                                {money(emp.salary.annualCtc, emp.salary.currency)}
                              </dd>
                            </div>
                            {emp.salary.variableLines.map((l) => (
                              <div key={`${l.componentCode}:${l.componentName}`}>
                                <dt className="text-muted-foreground">{l.componentName} / mo</dt>
                                <dd className="font-medium tabular-nums">{money(l.monthlyAmount, emp.salary?.currency)}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </li>
                    ))}
                  </ul>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          {SALARY_COLUMNS.map((col) => (
                            <TableHead key={col.label} className={col.numeric ? 'text-right' : undefined}>{col.label}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.items.map((emp) => {
                          const sal = emp.salary
                          const allowancesList = sal
                            ? sal.variableLines.filter((l) => l.bucket === 'ALLOWANCE')
                            : []
                          const perfLabel = sal
                            ? [
                                sal.performancePayAnnual > 0 ? `${money(sal.performancePayAnnual, sal.currency)} / yr` : null,
                                sal.perfBonusMonthly > 0 ? `${money(sal.perfBonusMonthly, sal.currency)} / mo` : null,
                              ].filter(Boolean)
                            : []
                          return (
                            <TableRow key={emp.employeeCode}>
                              <TableCell>
                                <EmployeeLink code={emp.employeeCode} name={emp.name} linked={can('EMPLOYEES')} />
                                <p className="text-xs text-muted-foreground tabular-nums">
                                  {emp.employeeCode}
                                  {sal ? ` · ${salaryDate.format(sal.effectiveFrom)}` : ''}
                                </p>
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Pill tone="neutral">{emp.company.code}</Pill>
                                  {emp.plant && <span className="text-xs text-muted-foreground">{emp.plant.code}</span>}
                                </div>
                                {emp.department && (
                                  <p className="mt-0.5 text-xs text-muted-foreground">{emp.department}</p>
                                )}
                              </TableCell>
                              <TableCell className="text-muted-foreground">{emp.designation ?? '—'}</TableCell>
                              <TableCell><Pill tone={statusTone(emp.status)}>{emp.status.replace('_', ' ')}</Pill></TableCell>
                              <TableCell className="text-right tabular-nums">
                                {perfLabel.length > 0 ? (
                                  <div className="space-y-0.5">
                                    {perfLabel.map((line) => <div key={line} className="font-medium">{line}</div>)}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {sal && sal.bonusMonthly > 0
                                  ? money(sal.bonusMonthly, sal.currency)
                                  : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {sal && sal.allowancesMonthly > 0 ? (
                                  <div>
                                    <span>{money(sal.allowancesMonthly, sal.currency)}</span>
                                    {allowancesList.length > 0 && (
                                      <p className="text-xs text-muted-foreground">
                                        {allowancesList.slice(0, 2).map((l) => l.componentCode || l.componentName).join(' · ')}
                                        {allowancesList.length > 2 ? ` +${allowancesList.length - 2}` : ''}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {sal ? (
                                  <span>{money(sal.annualCtc, sal.currency)}</span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {pages > 1 && (
                    <div className="flex justify-end pt-1">
                      <Pager page={page} pages={pages} onPage={setPage} />
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* PAYROLL source table */}
          {!isSalarySource && data?.source === 'PAYROLL' && (
            <section className="surface-card space-y-3 p-4 shadow-card sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-medium">Monthly variable pay inputs</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {total.toLocaleString('en-IN')} {total === 1 ? 'input' : 'inputs'} · page {page} of {Math.max(1, pages)}
                </span>
              </div>

              {total === 0 ? (
                <EmptyState
                  title="No monthly incentive inputs found."
                  hint="Entered-monthly EARNING items such as Performance Bonus or spot incentives appear here once added to a pay run."
                />
              ) : (
                <>
                  <ul className="space-y-2.5 md:hidden">
                    {data.items.map((inp) => (
                      <li key={inp.id} className="rounded-2xl bg-surface-2/60 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <EmployeeLink code={inp.employeeCode} name={inp.employeeName} linked={can('EMPLOYEES')} compact />
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {inp.employeeCode} ·{' '}
                              <Link
                                to={`/manage/payroll/${inp.runId}`}
                                className="inline-flex min-h-9 items-center underline-offset-4 hover:underline"
                              >
                                {monthLabel.format(inp.payMonth)}
                              </Link>
                            </p>
                          </div>
                          <span className="shrink-0 text-sm font-medium tabular-nums">{money(inp.amount)}</span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <Pill tone="neutral">{inp.componentName}</Pill>
                          <Pill tone="neutral">{inp.company.code}{inp.plant ? ` · ${inp.plant.code}` : ''}</Pill>
                          <Pill tone={statusTone(inp.runStatus)}>{inp.runStatus.replace('_', ' ')}</Pill>
                        </div>
                        {inp.note && <p className="mt-2 text-xs text-muted-foreground">{inp.note}</p>}
                      </li>
                    ))}
                  </ul>

                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          {PAYROLL_COLUMNS.map((col) => (
                            <TableHead key={col.label} className={col.numeric ? 'text-right' : undefined}>{col.label}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.items.map((inp) => (
                          <TableRow key={inp.id}>
                            <TableCell>
                              <Link
                                to={`/manage/payroll/${inp.runId}`}
                                className="font-medium tabular-nums underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {monthLabel.format(inp.payMonth)}
                              </Link>
                              <div className="mt-0.5">
                                <Pill tone={statusTone(inp.runStatus)}>{inp.runStatus.replace('_', ' ')}</Pill>
                              </div>
                            </TableCell>
                            <TableCell>
                              <EmployeeLink code={inp.employeeCode} name={inp.employeeName} linked={can('EMPLOYEES')} />
                              <p className="text-xs text-muted-foreground tabular-nums">{inp.employeeCode}</p>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Pill tone="neutral">{inp.company.code}</Pill>
                                {inp.plant && <span className="text-xs text-muted-foreground">{inp.plant.code}</span>}
                              </div>
                              {inp.department && <p className="mt-0.5 text-xs text-muted-foreground">{inp.department}</p>}
                            </TableCell>
                            <TableCell>{inp.componentName}</TableCell>
                            <TableCell className="max-w-xs text-xs text-muted-foreground">{inp.note || '—'}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money(inp.amount)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {pages > 1 && (
                    <div className="flex justify-end pt-1">
                      <Pager page={page} pages={pages} onPage={setPage} />
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
