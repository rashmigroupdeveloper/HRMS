import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { Pill, type Tone } from '@/components/Pill'
import { RunVarianceSkeleton } from '@/components/skeletons/payroll/RunVarianceSkeleton'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { client, orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'
import { VARIANCE_COLUMNS, VARIANCE_KINDS, VARIANCE_SUMMARY_LABELS, VARIANCE_TITLE, VARIANCE_WIDTHS, monthLabel } from './payroll-labels'

type VarianceData = Awaited<ReturnType<typeof client.payroll.variance.get>>
type VarianceRow = VarianceData['items'][number]
type VarianceKind = NonNullable<Parameters<typeof client.payroll.variance.get>[0]['kind']>

const KIND_TONE: Record<VarianceRow['changeKind'], Tone> = {
  INCREASED: 'positive',
  DECREASED: 'warning',
  ADDED: 'gold',
  REMOVED: 'negative',
  HELD: 'warning',
  UNCHANGED: 'neutral',
}

const signedMoney = (amount: number | null) => {
  if (amount === null) return '—'
  if (amount === 0) return formatMoney(0, 'INR')
  return `${amount > 0 ? '+' : '−'}${formatMoney(Math.abs(amount), 'INR')}`
}

const plainMoney = (amount: number | null) => (amount === null ? '—' : formatMoney(amount, 'INR'))
const signedNum = (n: number | null, suffix = '') => (n === null ? '—' : `${n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0'}${suffix}`)
const fmtDays = (n: number | null) => (n === null ? '—' : `${n}d`)

export function RunVariance({ runId, computed }: { runId: number; computed: boolean }) {
  const [compareRunId, setCompareRunId] = useState<number | undefined>(undefined)
  const [salesGroup, setSalesGroup] = useState<Parameters<typeof client.payroll.variance.get>[0]['salesGroup']>(undefined)
  const [kind, setKind] = useState<VarianceKind>('ALL')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)

  const filter = {
    runId,
    compareRunId,
    salesGroup,
    kind,
    search: deferredSearch.trim() || undefined,
  }

  const query = useQuery({
    ...orpc.payroll.variance.get.queryOptions({ input: filter }),
    enabled: computed,
    placeholderData: keepPreviousData,
  })
  const data = query.data
  const stale = query.isFetching || search !== deferredSearch

  if (!computed) {
    return (
      <section className="rounded-2xl bg-card p-4 shadow-card sm:p-5">
        <EmptyState
          className="py-6"
          title="Work out the pay first"
          hint="Month-over-month variance compares worked-out gross, deductions, net pay and LOP days against the previous finalised regular run."
        />
      </section>
    )
  }

  const s = data?.summary

  return (
    <section className="min-w-0 space-y-3 rounded-2xl bg-card p-3 shadow-card sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-medium">{VARIANCE_TITLE}</h2>
          <p className="text-xs text-muted-foreground">
            {data?.previousRun
              ? `Comparing ${monthLabel(data.run.payMonth)} against finalised baseline ${monthLabel(data.previousRun.payMonth)}.`
              : 'Compare this run’s worked-out figures against an earlier finalised regular month.'}
          </p>
        </div>
        <ExportButton
          disabled={!data?.hasBaseline || data.salaryHidden || !data.total || stale}
          title={data?.salaryHidden ? 'Salary View required to export variance amounts' : 'Export month-over-month variance to Excel'}
          load={() => client.payroll.variance.export(filter)}
        />
      </div>

      <div className="grid grid-cols-2 items-end gap-2 lg:grid-cols-4">
        <label className="col-span-2 space-y-1 sm:col-span-1">
          <span className="text-xs text-muted-foreground">Baseline month</span>
          <NativeSelect
            aria-label="Baseline payroll month"
            disabled={!data?.baselineOptions.length}
            value={compareRunId ? String(compareRunId) : data?.previousRun ? String(data.previousRun.id) : ''}
            className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl"
            onChange={(e) => setCompareRunId(e.target.value ? Number(e.target.value) : undefined)}
          >
            {!data?.baselineOptions.length && <NativeSelectOption value="">No earlier final run</NativeSelectOption>}
            {data?.baselineOptions.map((b) => (
              <NativeSelectOption key={b.id} value={String(b.id)}>
                {monthLabel(b.payMonth)} (Final)
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Change view</span>
          <NativeSelect
            aria-label="Variance change filter"
            value={kind}
            className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl"
            onChange={(e) => setKind(e.target.value as VarianceKind)}
          >
            {VARIANCE_KINDS.map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Sales classification</span>
          <NativeSelect
            aria-label="Variance Sales classification"
            value={salesGroup ?? ''}
            className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl"
            onChange={(e) => setSalesGroup((e.target.value || undefined) as typeof salesGroup)}
          >
            <NativeSelectOption value="">All employees</NativeSelectOption>
            {Object.entries(SALES_CLASSIFICATION).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <div className="col-span-2 space-y-1 sm:col-span-1">
          <Label htmlFor="variance-search" className="text-xs text-muted-foreground">
            Employee
          </Label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="variance-search"
              value={search}
              maxLength={100}
              placeholder="Name or code"
              className="h-9 rounded-xl pl-9"
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <FormError error={query.error} />
      {query.isPending && <RunVarianceSkeleton />}

      {data && !data.hasBaseline && (
        <EmptyState
          className="py-6"
          title="No previous finalised regular run"
          hint="Finalise at least one earlier regular monthly run for this company to compare month-over-month pay variance."
        />
      )}

      {data && data.hasBaseline && s && (
        <div className={cn('space-y-3 transition-opacity', stale && 'opacity-70')}>
          <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 lg:grid-cols-4">
            <div className="rounded-2xl bg-surface-2/50 px-3 py-2">
              <dt className="text-xs text-muted-foreground">{VARIANCE_SUMMARY_LABELS[0]}</dt>
              <dd
                className={cn(
                  'mt-0.5 text-lg font-medium tabular-nums sm:text-xl',
                  s.netDelta !== null && s.netDelta > 0 && 'text-positive-ink',
                  s.netDelta !== null && s.netDelta < 0 && 'text-negative-ink',
                )}
              >
                {data.salaryHidden ? 'Salary hidden' : signedMoney(s.netDelta)}
              </dd>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.salaryHidden
                  ? 'Requires Salary View'
                  : `${plainMoney(s.previousNet)} → ${plainMoney(s.currentNet)}${s.netDeltaPercent !== null ? ` (${s.netDeltaPercent > 0 ? '+' : ''}${s.netDeltaPercent}%)` : ''}`}
              </p>
            </div>

            <div className="rounded-2xl bg-surface-2/50 px-3 py-2">
              <dt className="text-xs text-muted-foreground">{VARIANCE_SUMMARY_LABELS[1]}</dt>
              <dd className="mt-0.5 text-lg font-medium tabular-nums sm:text-xl">
                {data.salaryHidden ? 'Salary hidden' : signedMoney(s.grossDelta)}
              </dd>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.salaryHidden ? 'Requires Salary View' : `${plainMoney(s.previousGross)} → ${plainMoney(s.currentGross)}`}
              </p>
            </div>

            <div className="rounded-2xl bg-surface-2/50 px-3 py-2">
              <dt className="text-xs text-muted-foreground">{VARIANCE_SUMMARY_LABELS[2]}</dt>
              <dd className="mt-0.5 text-lg font-medium tabular-nums sm:text-xl">
                {data.salaryHidden ? 'Salary hidden' : signedMoney(s.deductionsDelta)}
              </dd>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.salaryHidden ? 'Requires Salary View' : `${plainMoney(s.previousDeductions)} → ${plainMoney(s.currentDeductions)}`}
              </p>
            </div>

            <div className="rounded-2xl bg-surface-2/50 px-3 py-2">
              <dt className="text-xs text-muted-foreground">{VARIANCE_SUMMARY_LABELS[3]}</dt>
              <dd className="mt-0.5 text-lg font-medium tabular-nums sm:text-xl">
                {s.previousPeople} → {s.currentPeople}
              </dd>
              <p className="text-xs text-muted-foreground tabular-nums">
                {[
                  s.added ? `+${s.added} new` : '',
                  s.removed ? `-${s.removed} left` : '',
                  `${signedNum(s.paidDaysDelta, 'd')} paid`,
                  s.unpaidDaysDelta ? `${signedNum(s.unpaidDaysDelta, 'd')} LOP` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </dl>

          {data.items.length === 0 ? (
            <EmptyState className="py-5" title="No matching variance rows" hint="Change the classification filter or search text." />
          ) : (
            <div className="overflow-x-auto">
              <Table aria-label="Payroll variance" className="min-w-[920px] table-fixed text-[13px]">
                <TableHeader>
                  <TableRow>
                    {VARIANCE_COLUMNS.map((h, i) => (
                      <TableHead
                        key={h}
                        style={{ width: VARIANCE_WIDTHS[i] }}
                        className={cn('h-8 px-2 text-xs', i >= 3 && i <= 5 && 'text-right')}
                      >
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => (
                    <TableRow key={r.employeeCode} className="h-14">
                      <TableCell className="px-2 py-2 align-top whitespace-normal">
                        <p className="truncate font-medium">{r.name || r.employeeCode}</p>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">
                          {r.employeeCode}
                          {r.department ? ` · ${r.department}` : ''}
                        </p>
                      </TableCell>
                      <TableCell className="px-2 py-2 align-top">
                        <Pill tone={KIND_TONE[r.changeKind]}>{r.changeLabel}</Pill>
                      </TableCell>
                      <TableCell className="px-2 py-2 align-top whitespace-normal tabular-nums">
                        <p>
                          {fmtDays(r.paidDays)} vs {fmtDays(r.prevPaidDays)}
                          {r.paidDaysDelta !== null && r.paidDaysDelta !== 0 && (
                            <span className={cn('ml-1 text-xs font-medium', r.paidDaysDelta > 0 ? 'text-positive-ink' : 'text-warning-ink')}>
                              ({signedNum(r.paidDaysDelta, 'd')})
                            </span>
                          )}
                        </p>
                        {(!!r.unpaidDays || !!r.prevUnpaidDays) && (
                          <p className="text-xs text-muted-foreground">
                            LOP {fmtDays(r.unpaidDays)} vs {fmtDays(r.prevUnpaidDays)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="px-2 py-2 text-right align-top tabular-nums whitespace-normal">
                        {data.salaryHidden ? (
                          <span className="text-xs text-muted-foreground">Hidden</span>
                        ) : (
                          <>
                            <p className="font-medium">{signedMoney(r.grossDelta)}</p>
                            <p className="text-xs text-muted-foreground">
                              {plainMoney(r.prevGross)} → {plainMoney(r.gross)}
                            </p>
                          </>
                        )}
                      </TableCell>
                      <TableCell className="px-2 py-2 text-right align-top tabular-nums whitespace-normal">
                        {data.salaryHidden ? (
                          <span className="text-xs text-muted-foreground">Hidden</span>
                        ) : (
                          <>
                            <p className="font-medium">{signedMoney(r.deductionsDelta)}</p>
                            <p className="text-xs text-muted-foreground">
                              {plainMoney(r.prevDeductions)} → {plainMoney(r.deductions)}
                            </p>
                          </>
                        )}
                      </TableCell>
                      <TableCell className="px-2 py-2 text-right align-top tabular-nums whitespace-normal">
                        {data.salaryHidden ? (
                          <span className="text-xs text-muted-foreground">Hidden</span>
                        ) : (
                          <>
                            <p
                              className={cn(
                                'font-medium',
                                r.netDelta !== null && r.netDelta > 0 && 'text-positive-ink',
                                r.netDelta !== null && r.netDelta < 0 && 'text-negative-ink',
                              )}
                            >
                              {signedMoney(r.netDelta)}
                              {r.netDeltaPercent !== null && (
                                <span className="ml-1 text-xs font-normal">
                                  ({r.netDeltaPercent > 0 ? '+' : ''}{r.netDeltaPercent}%)
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {plainMoney(r.prevNet)} → {plainMoney(r.net)}
                            </p>
                          </>
                        )}
                      </TableCell>
                      <TableCell className="px-2 py-2 align-top text-xs text-muted-foreground whitespace-normal">
                        {r.reason}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
