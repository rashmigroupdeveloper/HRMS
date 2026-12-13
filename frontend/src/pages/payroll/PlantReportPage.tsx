import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowLeftRight, Building2, Factory, Users, Wallet } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { PlantReportSkeleton } from '@/components/skeletons/payroll/PlantReportSkeleton'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { client, orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'

type Source = 'PAYROLL' | 'ACTIVE'
type Basis = 'MIS' | 'LEGAL'

const monthParam = (d: Date) => d.toISOString().slice(0, 7)

function moneyText(amount: number | null, currency: string | null, mixed: boolean) {
  if (mixed) return 'Mixed'
  if (amount === null) return '—'
  return formatMoney(amount, currency ?? 'INR')
}

export function PlantReportPage() {
  const { ready, can } = useAccess()
  const [params, setParams] = useSearchParams()

  const canPayroll = ready && can('PAYROLL') && can('SALARY')
  const canActive = ready && can('EMPLOYEES') && can('SALARY')
  const rawSource = params.get('source')
  const source: Source = rawSource === 'ACTIVE' && canActive ? 'ACTIVE' : rawSource === 'PAYROLL' && canPayroll ? 'PAYROLL' : canPayroll ? 'PAYROLL' : 'ACTIVE'
  const basis: Basis = params.get('basis') === 'LEGAL' ? 'LEGAL' : 'MIS'
  const rawRunId = Number(params.get('runId'))
  const runId = source === 'PAYROLL' && Number.isInteger(rawRunId) && rawRunId > 0 ? rawRunId : undefined
  const rawMonth = params.get('month') ?? ''
  const payMonth = source === 'PAYROLL' && !runId && /^\d{4}-\d{2}$/.test(rawMonth) ? new Date(`${rawMonth}-01T00:00:00Z`) : undefined
  const rawCompany = Number(params.get('company'))
  const companyId = !runId && Number.isInteger(rawCompany) && rawCompany > 0 ? rawCompany : undefined
  const rawSales = params.get('sales')
  const salesGroup: 'SALES' | 'NON_SALES' | 'NONE' | undefined =
    rawSales === 'SALES' || rawSales === 'NON_SALES' || rawSales === 'NONE' ? rawSales : undefined

  const input = { source, basis, payMonth, runId, companyId, salesGroup }
  const authorized = source === 'PAYROLL' ? canPayroll : canActive

  const query = useQuery({
    ...orpc.payroll.plantReport.get.queryOptions({ input }),
    enabled: authorized,
    retry: false,
  })
  const data = query.data

  const setParam = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === '') next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )

  const backTo = runId ? `/manage/payroll/${runId}` : source === 'ACTIVE' && !can('PAYROLL') ? '/manage/organisation-dashboard' : '/manage/payroll'
  const backLabel = runId ? 'Back to payroll run' : source === 'ACTIVE' && !can('PAYROLL') ? 'Workforce' : 'Payroll runs'

  const isPayroll = (data?.source ?? source) === 'PAYROLL'
  const crossRows = (data?.matrix ?? []).filter((m) => m.isCrossCompany)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={backTo} className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> {backLabel}
          </Link>
          <h1 className="page-title mt-1">Plant headcount &amp; salary</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isPayroll
              ? 'Counts people in calculated regular runs, including held pay. Only companies with full payroll and salary access are shown.'
              : 'Counts active employees and people on notice within your employee and salary access, including those without a salary record.'}
          </p>
        </div>
        <ExportButton
          disabled={!authorized || !data?.plants.length || query.isFetching}
          title="Download Plant headcount & salary workbook (Excel)"
          load={() => client.payroll.plantReport.export(input)}
        />
      </div>

      {ready && !can('SALARY') && (
        <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          Salary View access is required to view and download plant salary totals.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5 rounded-3xl bg-surface-2/60 p-3">
        {(canPayroll || canActive) && (
          <div role="group" aria-label="Salary data source" className="inline-flex rounded-full bg-background/80 p-1">
            {canPayroll && (
              <button
                type="button"
                aria-pressed={source === 'PAYROLL'}
                onClick={() => setParam({ source: 'PAYROLL', runId: null })}
                className={cn(
                  'min-h-9 rounded-full px-3 text-xs font-medium transition-colors',
                  source === 'PAYROLL' ? 'bg-hero text-hero-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Monthly payroll
              </button>
            )}
            {canActive && (
              <button
                type="button"
                aria-pressed={source === 'ACTIVE'}
                onClick={() => setParam({ source: 'ACTIVE', runId: null, month: null })}
                className={cn(
                  'min-h-9 rounded-full px-3 text-xs font-medium transition-colors',
                  source === 'ACTIVE' ? 'bg-hero text-hero-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Current workforce
              </button>
            )}
          </div>
        )}

        <div role="group" aria-label="Plant grouping basis" className="inline-flex rounded-full bg-background/80 p-1">
          {(
            [
              ['MIS', 'Working plant (MIS / OUMIS)'],
              ['LEGAL', 'Billing plant (Legal)'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              aria-pressed={basis === val}
              onClick={() => setParam({ basis: val })}
              className={cn(
                'min-h-9 rounded-full px-3 text-xs font-medium transition-colors',
                basis === val ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {source === 'PAYROLL' && !runId && (data?.availableMonths.length ?? 0) > 0 && (
          <NativeSelect
            aria-label="Pay month"
            className="w-full sm:w-44 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
            value={rawMonth || (data?.selectedMonth ? monthParam(data.selectedMonth) : '')}
            onChange={(e) => setParam({ month: e.target.value })}
          >
            {data!.availableMonths.map((m) => (
              <NativeSelectOption key={monthParam(m.payMonth)} value={monthParam(m.payMonth)}>
                {m.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}

        {!runId && (data?.companies.length ?? 0) > 1 && (
          <NativeSelect
            aria-label="Billing company"
            className="w-full sm:w-44 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
            value={companyId ? String(companyId) : ''}
            onChange={(e) => setParam({ company: e.target.value })}
          >
            <NativeSelectOption value="">All billing companies</NativeSelectOption>
            {data!.companies.map((c) => (
              <NativeSelectOption key={c.id} value={String(c.id)}>
                {c.code} · {c.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}

        <NativeSelect
          aria-label="Sales classification"
          className="w-full sm:w-40 [&_select]:h-9 [&_select]:rounded-full [&_select]:bg-card"
          value={salesGroup ?? ''}
          onChange={(e) => setParam({ sales: e.target.value })}
        >
          <NativeSelectOption value="">All classifications</NativeSelectOption>
          {Object.entries(SALES_CLASSIFICATION).map(([k, label]) => (
            <NativeSelectOption key={k} value={k}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelect>

        {runId && (
          <button
            type="button"
            onClick={() => setParam({ runId: null })}
            className="rounded-full bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Run #{runId} × All runs of month
          </button>
        )}
      </div>

      <FormError error={query.error} />

      {data && (data.excludedSalaryCompanies.length > 0 || data.uncomputedRunsCount > 0 || data.hasDraftRuns) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {data.hasDraftRuns && (
            <span className="rounded-full bg-gold-soft px-3 py-1 font-medium text-foreground">
              Includes draft / in-approval payroll runs (not final)
            </span>
          )}
          {data.uncomputedRunsCount > 0 && (
            <span className="rounded-full bg-surface-2 px-3 py-1 text-muted-foreground">
              {data.uncomputedRunsCount} uncomputed run{data.uncomputedRunsCount === 1 ? '' : 's'} excluded until pay is worked out
            </span>
          )}
          {data.excludedSalaryCompanies.length > 0 && (
            <span className="rounded-full bg-warning/15 px-3 py-1 text-warning-ink">
              Salary View missing for: {data.excludedSalaryCompanies.join(', ')}
            </span>
          )}
        </div>
      )}

      {query.isPending ? (
        <PlantReportSkeleton isPayroll={isPayroll} />
      ) : data && (
        <div className="space-y-5">
          {/* 4-card KPI strip: Warm Editorial dark hero + quiet paper tiles */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-hero-foreground/70">
                <span>{isPayroll ? 'Total net pay' : 'Total monthly gross'}</span>
                <Wallet className="size-3.5 text-gold" aria-hidden />
              </div>
              <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                {isPayroll
                  ? moneyText(data.totals.netPay, data.totals.currency, data.totals.mixedCurrency)
                  : moneyText(data.totals.monthlyGross, data.totals.currency, data.totals.mixedCurrency)}
              </p>
              <p className="mt-1.5 text-xs text-hero-foreground/70 tabular-nums">
                {isPayroll
                  ? `Earned ${moneyText(data.totals.earnedGross, data.totals.currency, data.totals.mixedCurrency)} · Ded. ${moneyText(data.totals.deductions, data.totals.currency, data.totals.mixedCurrency)}`
                  : `Current salaries · ${basis === 'MIS' ? 'Working plant' : 'Billing plant'}`}
              </p>
            </div>

            <div className="surface-card p-4 shadow-card sm:p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{isPayroll ? 'People in runs' : 'Working now'}</span>
                <Users className="size-3.5" aria-hidden />
              </div>
              <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                {data.totals.headcount.toLocaleString('en-IN')}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {isPayroll
                  ? `${data.totals.primaryCount} worked out${data.totals.secondaryCount > 0 ? ` · ${data.totals.secondaryCount} held` : ''}`
                  : `${data.totals.primaryCount} with salary${data.totals.secondaryCount > 0 ? ` · ${data.totals.secondaryCount} without salary` : ''}`}
              </p>
            </div>

            <div className="surface-card p-4 shadow-card sm:p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{isPayroll ? 'Total payroll cost' : 'Total annual CTC'}</span>
                <Building2 className="size-3.5" aria-hidden />
              </div>
              <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                {isPayroll
                  ? moneyText(data.totals.totalCost, data.totals.currency, data.totals.mixedCurrency)
                  : moneyText(data.totals.annualCtc, data.totals.currency, data.totals.mixedCurrency)}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {isPayroll
                  ? `Employer contrib. ${moneyText(data.totals.employerContributions, data.totals.currency, data.totals.mixedCurrency)}`
                  : basis === 'MIS'
                    ? 'Grouped by working plant'
                    : 'Grouped by legal billing plant'}
              </p>
            </div>

            <div className="surface-card p-4 shadow-card sm:p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Plants covered</span>
                <Factory className="size-3.5" aria-hidden />
              </div>
              <p className="mt-2.5 text-2xl font-light tracking-[-0.03em] tabular-nums sm:text-3xl">
                {data.plants.length.toLocaleString('en-IN')}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {crossRows.length > 0
                  ? `${crossRows.length} cross-company deployment${crossRows.length === 1 ? '' : 's'}`
                  : data.plants.length ? 'No cross-company rows shown' : 'No plants in this selection'}
              </p>
            </div>
          </div>

          {/* Primary plant summary table */}
          <section className="space-y-3 surface-card p-4 shadow-card sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-medium">
                {basis === 'MIS' ? 'By working plant (MIS / OUMIS)' : 'By legal billing plant'}
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {data.plants.length} plant{data.plants.length === 1 ? '' : 's'} · {data.totals.headcount.toLocaleString('en-IN')} {data.totals.headcount === 1 ? 'person' : 'people'}
              </span>
            </div>

            {data.plants.length === 0 ? (
              <div className="u-hatch rounded-2xl py-10 text-center">
                <p className="text-sm font-medium">No plant salary records match these filters.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {isPayroll
                    ? canActive ? 'Choose a month with calculated pay or switch to Current workforce.' : 'Choose a month with calculated pay.'
                    : 'Check the company, classification and your access to employee and salary records.'}
                </p>
              </div>
            ) : (
              <>
                {/* Phone card list (< 768px) — avoids sideways column clipping */}
                <ul className="space-y-2.5 md:hidden">
                  {data.plants.map((row) => {
                    const hasCross = row.billingMix.some((m) => m.companyId !== row.companyId)
                    return (
                      <li key={row.plantId} className="rounded-2xl bg-surface-2/60 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">
                              <span className="mr-1.5 text-muted-foreground tabular-nums">{row.plantCode}</span>
                              {row.plantName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {row.companyCode} · {row.companyName}
                            </p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <span className="text-base font-medium">{row.headcount.toLocaleString('en-IN')}</span>
                            <span className="block text-xs text-muted-foreground">
                              {row.secondaryCount > 0 ? `${row.secondaryCount} ${isPayroll ? 'held' : 'no salary'}` : 'headcount'}
                            </span>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {row.billingMix.map((b) => (
                            <Pill key={b.companyId} tone={hasCross && b.companyId !== row.companyId ? 'gold' : 'neutral'}>
                              <span className="tabular-nums">
                                {b.companyCode} · {b.headcount}
                              </span>
                            </Pill>
                          ))}
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border/60 pt-2.5 text-xs">
                          {isPayroll ? (
                            <>
                              <div>
                                <dt className="text-muted-foreground">Paid days</dt>
                                <dd className="font-medium tabular-nums">{row.paidDays === null ? '—' : row.paidDays.toLocaleString('en-IN')}</dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Earned gross</dt>
                                <dd className="font-medium tabular-nums">{moneyText(row.earnedGross, row.currency, row.mixedCurrency)}</dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Net pay</dt>
                                <dd className="font-medium tabular-nums">{moneyText(row.netPay, row.currency, row.mixedCurrency)}</dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Total cost</dt>
                                <dd className="font-medium tabular-nums">{moneyText(row.totalCost, row.currency, row.mixedCurrency)}</dd>
                              </div>
                            </>
                          ) : (
                            <>
                              <div>
                                <dt className="text-muted-foreground">Monthly gross</dt>
                                <dd className="font-medium tabular-nums">{moneyText(row.monthlyGross, row.currency, row.mixedCurrency)}</dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Annual CTC</dt>
                                <dd className="font-medium tabular-nums">{moneyText(row.annualCtc, row.currency, row.mixedCurrency)}</dd>
                              </div>
                            </>
                          )}
                        </dl>
                      </li>
                    )
                  })}
                  <li className="rounded-2xl bg-hero px-3.5 py-3 text-hero-foreground">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>Total across {data.plants.length} plant{data.plants.length === 1 ? '' : 's'}</span>
                      <span className="tabular-nums">
                        {data.totals.headcount.toLocaleString('en-IN')} {data.totals.headcount === 1 ? 'person' : 'people'}
                      </span>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs tabular-nums">
                      {isPayroll ? (
                        <>
                          <div>
                            <dt className="text-hero-foreground/70">Net pay</dt>
                            <dd className="font-medium">{moneyText(data.totals.netPay, data.totals.currency, data.totals.mixedCurrency)}</dd>
                          </div>
                          <div>
                            <dt className="text-hero-foreground/70">Total cost</dt>
                            <dd className="font-medium">{moneyText(data.totals.totalCost, data.totals.currency, data.totals.mixedCurrency)}</dd>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <dt className="text-hero-foreground/70">Monthly gross</dt>
                            <dd className="font-medium">{moneyText(data.totals.monthlyGross, data.totals.currency, data.totals.mixedCurrency)}</dd>
                          </div>
                          <div>
                            <dt className="text-hero-foreground/70">Annual CTC</dt>
                            <dd className="font-medium">{moneyText(data.totals.annualCtc, data.totals.currency, data.totals.mixedCurrency)}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                  </li>
                </ul>

                <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Plant</TableHead>
                      <TableHead>Billing company mix</TableHead>
                      <TableHead className="text-right">Headcount</TableHead>
                      {isPayroll ? (
                        <>
                          <TableHead className="text-right">Paid days</TableHead>
                          <TableHead className="text-right">Earned gross</TableHead>
                          <TableHead className="text-right">Deductions</TableHead>
                          <TableHead className="text-right">Net pay</TableHead>
                          <TableHead className="text-right">Total cost</TableHead>
                        </>
                      ) : (
                        <>
                          <TableHead className="text-right">With salary</TableHead>
                          <TableHead className="text-right">Monthly gross</TableHead>
                          <TableHead className="text-right">Annual CTC</TableHead>
                        </>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.plants.map((row) => {
                      const hasCross = row.billingMix.some((m) => m.companyId !== row.companyId)
                      return (
                        <TableRow key={row.plantId}>
                          <TableCell className="whitespace-normal">
                            <p className="font-medium">
                              <span className="mr-1.5 text-muted-foreground tabular-nums">{row.plantCode}</span>
                              {row.plantName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {row.companyCode} · {row.companyName}
                            </p>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {row.billingMix.map((b) => (
                                <Pill key={b.companyId} tone={hasCross && b.companyId !== row.companyId ? 'gold' : 'neutral'}>
                                  <span className="tabular-nums">
                                    {b.companyCode} · {b.headcount}
                                  </span>
                                </Pill>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {row.headcount.toLocaleString('en-IN')}
                            {row.secondaryCount > 0 && (
                              <span className="block text-xs font-normal text-warning-ink">
                                {row.secondaryCount} {isPayroll ? 'held' : 'no salary'}
                              </span>
                            )}
                          </TableCell>
                          {isPayroll ? (
                            <>
                              <TableCell className="text-right tabular-nums text-muted-foreground">
                                {row.paidDays === null ? '—' : row.paidDays.toLocaleString('en-IN')}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">{moneyText(row.earnedGross, row.currency, row.mixedCurrency)}</TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">{moneyText(row.deductions, row.currency, row.mixedCurrency)}</TableCell>
                              <TableCell className="text-right font-medium tabular-nums">{moneyText(row.netPay, row.currency, row.mixedCurrency)}</TableCell>
                              <TableCell className="text-right font-medium tabular-nums">{moneyText(row.totalCost, row.currency, row.mixedCurrency)}</TableCell>
                            </>
                          ) : (
                            <>
                              <TableCell className="text-right tabular-nums">{row.primaryCount.toLocaleString('en-IN')}</TableCell>
                              <TableCell className="text-right font-medium tabular-nums">{moneyText(row.monthlyGross, row.currency, row.mixedCurrency)}</TableCell>
                              <TableCell className="text-right tabular-nums">{moneyText(row.annualCtc, row.currency, row.mixedCurrency)}</TableCell>
                            </>
                          )}
                        </TableRow>
                      )
                    })}
                  </TableBody>
                  <TableFooter className="bg-surface-2/50 font-medium">
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={2}>Total across {data.plants.length} plant{data.plants.length === 1 ? '' : 's'}</TableCell>
                      <TableCell className="text-right tabular-nums">{data.totals.headcount.toLocaleString('en-IN')}</TableCell>
                      {isPayroll ? (
                        <>
                          <TableCell className="text-right tabular-nums">{data.totals.paidDays?.toLocaleString('en-IN') ?? '—'}</TableCell>
                          <TableCell className="text-right tabular-nums">{moneyText(data.totals.earnedGross, data.totals.currency, data.totals.mixedCurrency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{moneyText(data.totals.deductions, data.totals.currency, data.totals.mixedCurrency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{moneyText(data.totals.netPay, data.totals.currency, data.totals.mixedCurrency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{moneyText(data.totals.totalCost, data.totals.currency, data.totals.mixedCurrency)}</TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell className="text-right tabular-nums">{data.totals.primaryCount.toLocaleString('en-IN')}</TableCell>
                          <TableCell className="text-right tabular-nums">{moneyText(data.totals.monthlyGross, data.totals.currency, data.totals.mixedCurrency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{moneyText(data.totals.annualCtc, data.totals.currency, data.totals.mixedCurrency)}</TableCell>
                        </>
                      )}
                    </TableRow>
                  </TableFooter>
                </Table>
                </div>
              </>
            )}
          </section>

          {/* Working plant vs Billing company matrix */}
          {data.matrix.length > 0 && (
            <section className="space-y-3 surface-card p-4 shadow-card sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="inline-flex items-center gap-2 text-base font-medium">
                  <ArrowLeftRight className="size-4 text-muted-foreground" aria-hidden />
                  Working plant vs legal billing company
                </h2>
                <span className="text-xs text-muted-foreground">Shows exact salary cost to bill per company for each working plant</span>
              </div>

              {/* Phone card list (< 768px) */}
              <ul className="space-y-2.5 md:hidden">
                {data.matrix.map((m) => (
                  <li
                    key={`${m.workingPlantId}:${m.legalCompanyId}`}
                    className={cn('rounded-2xl p-3.5', m.isCrossCompany ? 'bg-gold-soft/40' : 'bg-surface-2/60')}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {m.workingCompanyCode} · {m.workingPlantCode}{' '}
                          <span className="font-normal text-muted-foreground">{m.workingPlantName}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Bill to <span className="font-medium text-foreground">{m.legalCompanyCode}</span> · {m.legalCompanyName}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-medium tabular-nums">
                        {m.headcount.toLocaleString('en-IN')}
                      </span>
                    </div>
                    {m.isCrossCompany && (
                      <div className="mt-2">
                        <Pill tone="gold">Cross-company</Pill>
                      </div>
                    )}
                    <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border/60 pt-2 text-xs tabular-nums">
                      {isPayroll ? (
                        <>
                          <div>
                            <dt className="text-muted-foreground">Earned gross</dt>
                            <dd className="font-medium">{moneyText(m.earnedGross, m.currency, m.mixedCurrency)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Net pay</dt>
                            <dd className="font-medium">{moneyText(m.netPay, m.currency, m.mixedCurrency)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Total cost</dt>
                            <dd className="font-medium">{moneyText(m.totalCost, m.currency, m.mixedCurrency)}</dd>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <dt className="text-muted-foreground">Monthly gross</dt>
                            <dd className="font-medium">{moneyText(m.monthlyGross, m.currency, m.mixedCurrency)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Annual CTC</dt>
                            <dd className="font-medium">{moneyText(m.annualCtc, m.currency, m.mixedCurrency)}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Working plant</TableHead>
                      <TableHead>Legal billing company</TableHead>
                      <TableHead className="text-right">Headcount</TableHead>
                      {isPayroll ? (
                        <>
                          <TableHead className="text-right">Earned gross</TableHead>
                          <TableHead className="text-right">Net pay</TableHead>
                          <TableHead className="text-right">Total cost</TableHead>
                        </>
                      ) : (
                        <>
                          <TableHead className="text-right">Monthly gross</TableHead>
                          <TableHead className="text-right">Annual CTC</TableHead>
                        </>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.matrix.map((m) => (
                      <TableRow key={`${m.workingPlantId}:${m.legalCompanyId}`} className={m.isCrossCompany ? 'bg-gold-soft/35' : undefined}>
                        <TableCell>
                          <span className="font-medium">
                            {m.workingCompanyCode} · {m.workingPlantCode}
                          </span>{' '}
                          <span className="text-muted-foreground">{m.workingPlantName}</span>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{m.legalCompanyCode}</span>
                            <span className="text-xs text-muted-foreground">{m.legalCompanyName}</span>
                            {m.isCrossCompany && <Pill tone="gold">Cross-company</Pill>}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{m.headcount.toLocaleString('en-IN')}</TableCell>
                        {isPayroll ? (
                          <>
                            <TableCell className="text-right tabular-nums">{moneyText(m.earnedGross, m.currency, m.mixedCurrency)}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{moneyText(m.netPay, m.currency, m.mixedCurrency)}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{moneyText(m.totalCost, m.currency, m.mixedCurrency)}</TableCell>
                          </>
                        ) : (
                          <>
                            <TableCell className="text-right font-medium tabular-nums">{moneyText(m.monthlyGross, m.currency, m.mixedCurrency)}</TableCell>
                            <TableCell className="text-right tabular-nums">{moneyText(m.annualCtc, m.currency, m.mixedCurrency)}</TableCell>
                          </>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
