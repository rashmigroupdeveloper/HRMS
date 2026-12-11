import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Gift, TrendingUp, Users, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill, type Tone } from '@/components/Pill'
import { IncentivesReportSkeleton } from '@/components/skeletons/payroll/IncentivesReportSkeleton'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'

// COLUMNS must match IncentivesReportSkeleton's COLUMNS (change both together)
const COLUMNS = ['Employee', 'Designation', 'Company', 'Status', 'Perf. pay / yr', 'Bonus / mo', 'Allowances / mo']

type Source = 'SALARY' | 'PAYROLL'
type Kind = 'ALL' | 'PERFORMANCE_PAY' | 'BONUS' | 'ALLOWANCES'
type StatusFilter = 'ALL_EVER' | 'ACTIVE_CURRENT'

const PAGE_SIZE = 25

const KIND_LABELS: Record<Kind, string> = {
  ALL: 'All variable pay',
  PERFORMANCE_PAY: 'Performance pay only',
  BONUS: 'Fixed bonus only',
  ALLOWANCES: 'Other allowances only',
}

const STATUS_LABELS: Record<StatusFilter, string> = {
  ALL_EVER: 'All (past & current)',
  ACTIVE_CURRENT: 'Active / on notice, current salary',
}

const salaryDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})

function money(n: number, currency = 'INR') {
  return formatMoney(n, currency)
}

function statusTone(status: string): Tone {
  if (status === 'ACTIVE') return 'positive'
  if (status === 'ON_NOTICE') return 'gold'
  return 'neutral'
}

export function IncentivesReportPage() {
  const { ready, can } = useAccess()

  const canSalary = ready && can('EMPLOYEES') && can('SALARY')
  const canPayroll = ready && can('PAYROLL') && can('SALARY')

  const [source, setSource] = useState<Source>('SALARY')
  const [kind, setKind] = useState<Kind>('ALL')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL_EVER')
  const [companyId, setCompanyId] = useState<number | undefined>()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const effectiveSource: Source = canPayroll && (source === 'PAYROLL' || !canSalary) ? 'PAYROLL' : 'SALARY'

  const input = {
    source: effectiveSource,
    kind,
    statusFilter,
    companyId,
    search: effectiveSource === 'SALARY' ? search.trim() || undefined : undefined,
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
  const isSalarySource = effectiveSource === 'SALARY'
  const performanceTotals = data?.source === 'SALARY' ? data.kpi.activeTotals.filter((amount) => amount.performancePayAnnual > 0) : []
  const bonusTotals = data?.source === 'SALARY' ? data.kpi.activeTotals.filter((amount) => amount.bonusMonthly > 0) : []
  const kpi = data?.source === 'SALARY' ? data.kpi : null
  const total = data?.total ?? 0
  const pages = Math.ceil(total / PAGE_SIZE)

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/manage/payroll"
            className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden /> Payroll runs
          </Link>
          <h1 className="page-title mt-1">Variable pay &amp; incentives</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Who holds performance pay, fixed bonuses or other allowances.
          </p>
        </div>
        <ExportButton
          disabled={!authorized || !data || query.isFetching}
          title="Download variable pay report (Excel)"
          load={() => client.payroll.variablePay.export(input)}
        />
      </div>

      {/* Access notice */}
      {ready && !authorized && (
        <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          This report requires Salary View together with Employees View or Payroll View.
        </p>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-3xl bg-surface-2/60 p-3">
        {/* Source toggle */}
        {(canSalary || canPayroll) && (
          <div role="group" aria-label="Data source" className="inline-flex rounded-full bg-background/80 p-1">
            {canSalary && (
              <button
                type="button"
                aria-pressed={effectiveSource === 'SALARY'}
                onClick={() => { setSource('SALARY'); setCompanyId(undefined); resetPage() }}
                className={cn(
                  'min-h-8 rounded-full px-3 text-xs font-medium transition-colors',
                  effectiveSource === 'SALARY' ? 'bg-hero text-hero-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Salary structure
              </button>
            )}
            {canPayroll && (
              <button
                type="button"
                aria-pressed={effectiveSource === 'PAYROLL'}
                onClick={() => { setSource('PAYROLL'); setCompanyId(undefined); resetPage() }}
                className={cn(
                  'min-h-8 rounded-full px-3 text-xs font-medium transition-colors',
                  effectiveSource === 'PAYROLL' ? 'bg-hero text-hero-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Monthly inputs
              </button>
            )}
          </div>
        )}

        <NativeSelect
          aria-label="Company"
          className="w-full sm:w-48 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
          value={companyId ?? ''}
          disabled={!data}
          onChange={(e) => { setCompanyId(Number(e.target.value) || undefined); resetPage() }}
        >
          <NativeSelectOption value="">All companies</NativeSelectOption>
          {data?.companies.map((company) => <NativeSelectOption key={company.id} value={company.id}>{company.name}</NativeSelectOption>)}
        </NativeSelect>

        {/* Kind filter (SALARY source only) */}
        {isSalarySource && (
          <NativeSelect
            aria-label="Variable pay kind"
            className="w-full sm:w-48 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
            value={kind}
            onChange={(e) => { setKind(e.target.value as Kind); resetPage() }}
          >
            {(Object.entries(KIND_LABELS) as [Kind, string][]).map(([k, label]) => (
              <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>
            ))}
          </NativeSelect>
        )}

        {/* Status filter (SALARY source only) */}
        {isSalarySource && (
          <NativeSelect
            aria-label="Employee status"
            className="w-full sm:w-44 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as StatusFilter); resetPage() }}
          >
            {(Object.entries(STATUS_LABELS) as [StatusFilter, string][]).map(([k, label]) => (
              <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>
            ))}
          </NativeSelect>
        )}

        {/* Search (SALARY source only) */}
        {isSalarySource && (
          <Input
            aria-label="Search by name or code"
            placeholder="Name or code..."
            className="h-9 w-full rounded-full sm:w-48"
            value={search}
            maxLength={100}
            onChange={(e) => { setSearch(e.target.value); resetPage() }}
          />
        )}
      </div>

      <FormError error={query.error} />

      {/* Loading skeleton */}
      {!ready || (authorized && query.isPending) ? (
        <IncentivesReportSkeleton />
      ) : (
        <div className="space-y-5">
          {/* KPI tiles - SALARY source only */}
          {isSalarySource && kpi && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs text-hero-foreground/70">
                  <span>Ever recipients</span>
                  <Gift className="size-3.5 text-gold" aria-hidden />
                </div>
                <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                  {kpi.everRecipients.toLocaleString('en-IN')}
                </p>
                <p className="mt-1.5 text-xs text-hero-foreground/70">
                  Employees who ever had any variable pay
                </p>
              </div>

              <div className="surface-card p-4 shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Active with perf. pay</span>
                  <TrendingUp className="size-3.5" aria-hidden />
                </div>
                <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                  {kpi.activeWithPerfPay.toLocaleString('en-IN')}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                  {performanceTotals.length ? performanceTotals.map((amount) => `${money(amount.performancePayAnnual, amount.currency)} / yr`).join(' · ') : 'No performance pay'}
                </p>
              </div>

              <div className="surface-card p-4 shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Active with bonus</span>
                  <Wallet className="size-3.5" aria-hidden />
                </div>
                <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                  {kpi.activeWithBonus.toLocaleString('en-IN')}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                  {bonusTotals.length ? bonusTotals.map((amount) => `${money(amount.bonusMonthly, amount.currency)} / mo`).join(' · ') : 'No bonus'}
                </p>
              </div>

              <div className="surface-card p-4 shadow-card sm:p-5">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Matching employees</span>
                  <Users className="size-3.5" aria-hidden />
                </div>
                <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                  {total.toLocaleString('en-IN')}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {KIND_LABELS[kind]} · {STATUS_LABELS[statusFilter]}
                </p>
              </div>
            </div>
          )}

          {/* SALARY source table */}
          {isSalarySource && data?.source === 'SALARY' && (
            <section className="surface-card space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-medium">Salary structure — variable components</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {total.toLocaleString('en-IN')} {total === 1 ? 'employee' : 'employees'} · page {page} of {Math.max(1, pages)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {statusFilter === 'ACTIVE_CURRENT' ? 'Salary in force today.' : 'Latest matching salary revision effective by today.'}
              </p>

              {total === 0 ? (
                <div className="u-hatch rounded-2xl py-10 text-center">
                  <p className="text-sm font-medium">No employees match these filters.</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Try widening the kind or status filters, or clearing the search.
                  </p>
                </div>
              ) : (
                <>
                  {/* Phone card list */}
                  <ul className="space-y-2.5 md:hidden">
                    {data.items.map((emp) => (
                      <li key={emp.employeeCode} className="rounded-2xl bg-surface-2/60 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{emp.name}</p>
                            <p className="text-xs text-muted-foreground">
                              <span className="tabular-nums">{emp.employeeCode}</span>
                              {emp.designation ? ` · ${emp.designation}` : ''}
                              {emp.salary ? ` · ${salaryDate.format(emp.salary.effectiveFrom)}` : ''}
                            </p>
                          </div>
                          <Pill tone={statusTone(emp.status)}>{emp.status.replace('_', ' ')}</Pill>
                        </div>
                        {emp.salary && (
                          <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border/60 pt-2.5 text-xs">
                            <div>
                              <dt className="text-muted-foreground">Perf. pay / yr</dt>
                              <dd className="font-medium tabular-nums">
                                {emp.salary.performancePayAnnual > 0 ? money(emp.salary.performancePayAnnual, emp.salary.currency) : '—'}
                              </dd>
                            </div>
                            {emp.salary.variableLines.map((l) => (
                              <div key={l.componentCode}>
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
                          {COLUMNS.map((h, i) => (
                            <TableHead key={h} className={i >= 4 ? 'text-right' : undefined}>{h}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.items.map((emp) => {
                          const sal = emp.salary
                          const bonusTotal = sal ? sal.variableLines
                            .filter((l) => l.componentCode === 'BONUS')
                            .reduce((s, l) => s + l.monthlyAmount, 0) : 0
                          const allowTotal = sal ? sal.variableLines
                            .filter((l) => l.componentCode !== 'BONUS')
                            .reduce((s, l) => s + l.monthlyAmount, 0) : 0
                          return (
                            <TableRow key={emp.employeeCode}>
                              <TableCell>
                                <p className="font-medium">{emp.name}</p>
                                <p className="text-xs text-muted-foreground tabular-nums">{emp.employeeCode}{sal ? ` · ${salaryDate.format(sal.effectiveFrom)}` : ''}</p>
                              </TableCell>
                              <TableCell className="text-muted-foreground">{emp.designation ?? '—'}</TableCell>
                              <TableCell><Pill tone="neutral">{emp.company.code}</Pill></TableCell>
                              <TableCell><Pill tone={statusTone(emp.status)}>{emp.status.replace('_', ' ')}</Pill></TableCell>
                              <TableCell className="text-right tabular-nums">
                                {sal && sal.performancePayAnnual > 0 ? money(sal.performancePayAnnual, sal.currency) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {bonusTotal > 0 ? money(bonusTotal, sal?.currency) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {allowTotal > 0 ? money(allowTotal, sal?.currency) : <span className="text-muted-foreground">—</span>}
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
            <section className="surface-card space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-medium">Monthly variable pay inputs (entered in pay runs)</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {total.toLocaleString('en-IN')} {total === 1 ? 'input' : 'inputs'}
                </span>
              </div>

              {total === 0 ? (
                <div className="u-hatch rounded-2xl py-10 text-center">
                  <p className="text-sm font-medium">No monthly incentive inputs found.</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Entered-monthly earnings appear here once a pay run includes them.
                  </p>
                </div>
              ) : (
                <>
                  <ul className="space-y-2.5 md:hidden">
                    {data.items.map((inp) => (
                      <li key={inp.id} className="rounded-2xl bg-surface-2/60 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{inp.employeeName}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">{inp.employeeCode}</p>
                          </div>
                          <span className="shrink-0 text-sm font-medium tabular-nums">{money(inp.amount)}</span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          <Pill tone="neutral">{inp.componentName}</Pill>
                          <Pill tone="neutral">{inp.company.code}</Pill>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">{inp.note}</p>
                      </li>
                    ))}
                  </ul>

                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Employee</TableHead>
                          <TableHead>Component</TableHead>
                          <TableHead>Company</TableHead>
                          <TableHead>Note</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.items.map((inp) => (
                          <TableRow key={inp.id}>
                            <TableCell>
                              <p className="font-medium">{inp.employeeName}</p>
                              <p className="text-xs text-muted-foreground tabular-nums">{inp.employeeCode}</p>
                            </TableCell>
                            <TableCell>{inp.componentName}</TableCell>
                            <TableCell><Pill tone="neutral">{inp.company.code}</Pill></TableCell>
                            <TableCell className="max-w-xs text-xs text-muted-foreground">{inp.note}</TableCell>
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
