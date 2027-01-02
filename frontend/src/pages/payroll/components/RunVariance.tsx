import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useDeferredValue, useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill, type Tone } from '@/components/Pill'
import { RunVarianceSkeleton } from '@/components/skeletons/payroll/RunVarianceSkeleton'
import { NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { client, orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'
import { VARIANCE_COLUMNS, VARIANCE_HINT, VARIANCE_KINDS, VARIANCE_SUMMARY_LABELS, VARIANCE_TITLE, VARIANCE_WIDTHS, monthLabel } from './payroll-labels'
import { FilterChips, PillSelect, RangePager, RunPanel, RunTiles, SearchPill } from './RunPanel'
import { usePaged } from './usePaged'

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
  const { rows, pager } = usePaged(data?.items ?? [], 50, JSON.stringify(filter))
  const stale = query.isFetching || search !== deferredSearch

  if (!computed) {
    return (
      <RunPanel title={VARIANCE_TITLE} hint={VARIANCE_HINT}>
        <EmptyState
          className="py-6"
          title="Work out the pay first"
          hint="Month-over-month variance compares worked-out gross, deductions, net pay and LOP days against the previous finalised regular run."
        />
      </RunPanel>
    )
  }

  const s = data?.summary

  return (
    <RunPanel label={VARIANCE_TITLE}>
      <div className="flex flex-wrap items-center gap-2">
        <SearchPill value={search} onChange={setSearch} />
        <PillSelect
          label="Baseline payroll month"
          disabled={!data?.baselineOptions.length}
          value={compareRunId ? String(compareRunId) : data?.previousRun ? String(data.previousRun.id) : ''}
          onChange={(value) => setCompareRunId(value ? Number(value) : undefined)}
        >
          {!data?.baselineOptions.length && <NativeSelectOption value="">{data ? 'No earlier final run' : 'Loading…'}</NativeSelectOption>}
          {data?.baselineOptions.map((b) => (
            <NativeSelectOption key={b.id} value={String(b.id)}>
              Against {monthLabel(b.payMonth)}
            </NativeSelectOption>
          ))}
        </PillSelect>
        <PillSelect label="Sales classification" value={salesGroup ?? ''} onChange={(value) => setSalesGroup((value || undefined) as typeof salesGroup)}>
          <NativeSelectOption value="">All employees</NativeSelectOption>
          {Object.entries(SALES_CLASSIFICATION).map(([value, label]) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
        </PillSelect>
        <InfoTip label="About the variance">{VARIANCE_HINT}</InfoTip>
        <span className="sm:ml-auto">
          <ExportButton
            disabled={!data?.hasBaseline || data.salaryHidden || !data.total || stale}
            title={data?.salaryHidden ? 'Salary View required to export variance amounts' : 'Export month-over-month variance to Excel'}
            load={() => client.payroll.variance.export(filter)}
          />
        </span>
      </div>
      <FilterChips label="Changes shown" value={kind} options={VARIANCE_KINDS.map(([value, label]) => ({ value, label }))} onChange={setKind} />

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
          <RunTiles
            tiles={[
              {
                label: VARIANCE_SUMMARY_LABELS[0],
                value: data.salaryHidden ? 'Hidden' : signedMoney(s.netDelta),
                tone: data.salaryHidden || !s.netDelta ? undefined : s.netDelta > 0 ? 'positive' : 'negative',
                note: data.salaryHidden ? 'Needs Salary View' : `${plainMoney(s.previousNet)} → ${plainMoney(s.currentNet)}${s.netDeltaPercent !== null ? ` (${s.netDeltaPercent > 0 ? '+' : ''}${s.netDeltaPercent}%)` : ''}`,
              },
              { label: VARIANCE_SUMMARY_LABELS[1], value: data.salaryHidden ? 'Hidden' : signedMoney(s.grossDelta), note: data.salaryHidden ? 'Needs Salary View' : `${plainMoney(s.previousGross)} → ${plainMoney(s.currentGross)}` },
              { label: VARIANCE_SUMMARY_LABELS[2], value: data.salaryHidden ? 'Hidden' : signedMoney(s.deductionsDelta), note: data.salaryHidden ? 'Needs Salary View' : `${plainMoney(s.previousDeductions)} → ${plainMoney(s.currentDeductions)}` },
              {
                label: VARIANCE_SUMMARY_LABELS[3],
                value: `${s.previousPeople} → ${s.currentPeople}`,
                note: [s.added ? `+${s.added} new` : '', s.removed ? `-${s.removed} left` : '', `${signedNum(s.paidDaysDelta, 'd')} paid`, s.unpaidDaysDelta ? `${signedNum(s.unpaidDaysDelta, 'd')} LOP` : ''].filter(Boolean).join(' · '),
              },
            ]}
          />

          {data.items.length === 0 ? (
            <EmptyState className="py-5" title="No matching variance rows" hint="Change the classification filter or search text." />
          ) : (
            <>
              <ul aria-label="Payroll variance" className="divide-y divide-foreground/8 md:hidden">
                {rows.map((r) => (
                  <li key={r.employeeCode} className="space-y-2 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <Who row={r} />
                      <Delta hidden={data.salaryHidden} delta={r.netDelta} was={r.prevNet} now={r.net} percent={r.netDeltaPercent} toned />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Pill tone={KIND_TONE[r.changeKind]}>{r.changeLabel}</Pill>
                      <span className="text-xs text-muted-foreground">{r.reason}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block">
              <Table aria-label="Payroll variance" className="min-w-[760px] table-fixed text-[13px]">
                <TableHeader>
                  <TableRow>
                    {VARIANCE_COLUMNS.map((h, i) => (
                      <TableHead
                        key={h}
                        style={{ width: VARIANCE_WIDTHS[i] }}
                        className={cn(i >= 3 && 'text-right')}
                      >
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.employeeCode}>
                      <TableCell className="align-top"><Who row={r} /></TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <Pill tone={KIND_TONE[r.changeKind]}>{r.changeLabel}</Pill>
                        {besidesDays(r.reason) && <p className="mt-1 text-xs text-muted-foreground">{besidesDays(r.reason)}</p>}
                      </TableCell>
                      <TableCell className="align-top whitespace-normal tabular-nums">
                        <p className="font-medium">{signedNum(r.paidDaysDelta, 'd')}</p>
                        <p className="text-xs text-muted-foreground">{fmtDays(r.prevPaidDays)} → {fmtDays(r.paidDays)}</p>
                        {(!!r.unpaidDays || !!r.prevUnpaidDays) && <p className="text-xs text-muted-foreground">LOP {fmtDays(r.prevUnpaidDays)} → {fmtDays(r.unpaidDays)}</p>}
                      </TableCell>
                      <TableCell className="text-right align-top"><Delta hidden={data.salaryHidden} delta={r.grossDelta} was={r.prevGross} now={r.gross} /></TableCell>
                      <TableCell className="text-right align-top"><Delta hidden={data.salaryHidden} delta={r.deductionsDelta} was={r.prevDeductions} now={r.deductions} /></TableCell>
                      <TableCell className="text-right align-top"><Delta hidden={data.salaryHidden} delta={r.netDelta} was={r.prevNet} now={r.net} percent={r.netDeltaPercent} toned /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
              <RangePager label="Variance pages" {...pager} />
            </>
          )}
        </div>
      )}
    </RunPanel>
  )
}

function Who({ row }: { row: { name: string; employeeCode: string; department: string | null } }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-medium">{row.name || row.employeeCode}</p>
      <p className="truncate text-xs text-muted-foreground tabular-nums">{[row.employeeCode, row.department].filter(Boolean).join(' · ')}</p>
    </div>
  )
}

// (the days have a column of their own beside it)
const besidesDays = (reason: string) => reason.split(' · ').filter((cue) => !/^(Paid|Unpaid) days /.test(cue)).join(' · ')

// One figure against last time: how much it moved, over what it was and is. `toned`: green up, red down (net pay only).
function Delta({ hidden, delta, was, now, percent, toned }: { hidden: boolean; delta: number | null; was: number | null; now: number | null; percent?: number | null; toned?: boolean }) {
  if (hidden) return <span className="text-xs text-muted-foreground">Hidden</span>
  return (
    <div className="shrink-0 text-right whitespace-normal tabular-nums">
      <p className={cn('font-medium', toned && 'text-[15px]', toned && !!delta && (delta > 0 ? 'text-positive-ink' : 'text-negative-ink'))}>
        <span className="whitespace-nowrap">{signedMoney(delta)}</span>
        {percent !== null && percent !== undefined && <span className="text-xs font-normal whitespace-nowrap"> {signedNum(percent, '%')}</span>}
      </p>
      <p className="text-xs text-muted-foreground"><span className="whitespace-nowrap">{plainMoney(was)}</span> <span className="whitespace-nowrap">→ {plainMoney(now)}</span></p>
    </div>
  )
}
