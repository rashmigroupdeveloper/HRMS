import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, RotateCcw, Search } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { ProbationReportSkeleton } from '@/components/skeletons/employees/ProbationReportSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { EMPLOYMENT_TYPE, SALES_CLASSIFICATION } from '@/lib/choices'
import { client, orpc } from '@/lib/orpc'
import { cn, formatDate } from '@/lib/utils'
import { ProbationReportSummary } from './ProbationReportSummary'
import { BUCKET_TONE, PROBATION_COLUMNS, PROBATION_NOTE, PROBATION_STATES, type ProbationRow, type ProbationState, WINDOW_OPTIONS } from './probation-labels'

const positiveId = (v: string | null) => (v && /^\d+$/.test(v) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : undefined)

function statusLabel(r: ProbationRow) {
  if (r.bucket === 'OVERDUE') return `Overdue · ${r.daysDelta}d`
  if (r.bucket === 'DUE_SOON') return r.daysDelta === 0 ? 'Due today' : `Due in ${-(r.daysDelta ?? 0)}d`
  if (r.bucket === 'IN_PROBATION') return `In ${-(r.daysDelta ?? 0)}d`
  if (r.bucket === 'CONFIRMED') return 'Confirmed'
  return 'No dates set'
}

export function ProbationReportView() {
  const { ready, can } = useAccess()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') ?? '')
  const deferredSearch = useDeferredValue(search)

  const rawState = params.get('state')
  const state: NonNullable<ProbationState> = PROBATION_STATES.find(([key]) => key === rawState)?.[0] ?? 'ATTENTION'
  const rawWindow = Number(params.get('window') ?? '30')
  const windowDays = WINDOW_OPTIONS.includes(rawWindow as (typeof WINDOW_OPTIONS)[number]) ? rawWindow : 30
  const rawSales = params.get('sales')
  const salesGroup: Parameters<typeof client.employees.probation.export>[0]['salesGroup'] =
    rawSales === 'SALES' || rawSales === 'NON_SALES' || rawSales === 'NONE' ? rawSales : undefined

  const valid =
    (!rawState || PROBATION_STATES.some(([k]) => k === rawState)) &&
    (!params.has('window') || WINDOW_OPTIONS.includes(rawWindow as (typeof WINDOW_OPTIONS)[number])) &&
    (!rawSales || !!salesGroup) &&
    ['company', 'plant', 'department', 'page'].every((k) => !params.has(k) || !!positiveId(params.get(k)))

  const filter = {
    state,
    windowDays,
    salesGroup,
    search: deferredSearch.trim() || undefined,
    companyIds: positiveId(params.get('company')) ? [positiveId(params.get('company'))!] : undefined,
    plantIds: positiveId(params.get('plant')) ? [positiveId(params.get('plant'))!] : undefined,
    departmentIds: positiveId(params.get('department')) ? [positiveId(params.get('department'))!] : undefined,
  }
  const page = Math.min(positiveId(params.get('page')) ?? 1, 20_000)
  const report = useQuery({
    ...orpc.employees.probation.list.queryOptions({ input: { ...filter, page, pageSize: 25 } }),
    enabled: valid && ready && can('EMPLOYEES'),
    placeholderData: keepPreviousData,
  })
  const data = report.isError ? undefined : report.data
  const stale = report.isFetching || search !== deferredSearch

  function change(key: string, value: string) {
    setParams(
      (old) => {
        const p = new URLSearchParams(old)
        p.set('view', 'probation')
        if (value) p.set(key, value)
        else p.delete(key)
        if (key !== 'page') p.delete('page')
        if (key === 'company') {
          p.delete('plant')
          p.delete('department')
        }
        if (key === 'plant') p.delete('department')
        return p
      },
      { replace: true },
    )
  }

  return (
    <section className="min-w-0 space-y-3 rounded-3xl bg-card p-4 shadow-card sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-medium tracking-tight">Probation &amp; confirmation</h2>
          <p className="text-xs text-muted-foreground">Track employees due for confirmation, overdue reviews and confirmed dates.</p>
        </div>
        <ExportButton disabled={!data?.total || !valid || stale} load={() => client.employees.probation.export(filter)} />
      </div>

      <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4">
        <div className="col-span-2 space-y-1 sm:col-span-1">
          <Label htmlFor="probation-search" className="text-xs text-muted-foreground">
            Employee
          </Label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="probation-search"
              value={search}
              placeholder="Name or code"
              maxLength={100}
              className="h-9 rounded-xl pl-9"
              onChange={(e) => {
                setSearch(e.target.value)
                change('page', '')
              }}
            />
          </div>
        </div>

        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Status view</span>
          <NativeSelect aria-label="Probation view" value={state} className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl" onChange={(e) => change('state', e.target.value === 'ATTENTION' ? '' : e.target.value)}>
            {PROBATION_STATES.map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Due within</span>
          <NativeSelect aria-label="Due within days" value={String(windowDays)} className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl" onChange={(e) => change('window', e.target.value === '30' ? '' : e.target.value)}>
            {WINDOW_OPTIONS.map((days) => (
              <NativeSelectOption key={days} value={String(days)}>
                Next {days} days
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <label className="col-span-2 space-y-1 sm:col-span-1">
          <span className="text-xs text-muted-foreground">Sales classification</span>
          <NativeSelect aria-label="Probation Sales classification" value={salesGroup ?? ''} className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl" onChange={(e) => change('sales', e.target.value)}>
            <NativeSelectOption value="">All employees</NativeSelectOption>
            {Object.entries(SALES_CLASSIFICATION).map(([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>

      <details className="rounded-xl bg-surface-2/50 px-3">
        <summary className="flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-2 text-sm focus-visible:outline-2 focus-visible:outline-ring">
          <span>Company, plant &amp; department</span>
          <span className="text-xs text-muted-foreground">{['company', 'plant', 'department'].filter((k) => params.has(k)).length || 'All'} within your access</span>
        </summary>
        <div className="flex flex-wrap gap-2 pb-3">
          {(['company', 'plant', 'department'] as const).map((key, i) => {
            const options = data?.options[(['companies', 'plants', 'departments'] as const)[i]!]
            const selected = positiveId(params.get(key))
            return (
              <label key={key} className="min-w-0 space-y-1">
                <span className="block text-xs text-muted-foreground capitalize">{key}</span>
                <NativeSelect
                  aria-label={key[0]!.toUpperCase() + key.slice(1)}
                  value={params.get(key) ?? ''}
                  onChange={(e) => change(key, e.target.value)}
                  className="min-w-0 [&_select]:h-9 [&_select]:max-w-60 [&_select]:rounded-full"
                >
                  <NativeSelectOption value="">Every {key}</NativeSelectOption>
                  {params.has(key) && !options?.some((o) => o.id === selected) && <NativeSelectOption value={params.get(key)!}>Selected {key}</NativeSelectOption>}
                  {options?.map((o) => (
                    <NativeSelectOption key={o.id} value={String(o.id)}>
                      {o.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
            )
          })}
          <Button
            variant="ghost"
            className="mt-auto min-h-9 rounded-full"
            onClick={() => {
              setSearch('')
              setParams({ view: 'probation' }, { replace: true })
            }}
          >
            <RotateCcw aria-hidden />
            Reset
          </Button>
        </div>
      </details>

      <details className="text-xs text-muted-foreground">
        <summary className="flex min-h-9 cursor-pointer items-center focus-visible:outline-2 focus-visible:outline-ring">Recorded dates &amp; scope details</summary>
        <p className="pb-2 leading-relaxed">{PROBATION_NOTE}</p>
      </details>

      {!valid && (
        <p role="alert" className="text-sm text-negative-ink">
          Use valid filter values.
        </p>
      )}
      <FormError error={report.error} />
      {valid && report.isPending && <ProbationReportSkeleton windowDays={windowDays} />}

      {valid && data && (
        <div className={cn('space-y-3 transition-opacity', stale && 'opacity-70')}>
          <ProbationReportSummary summary={data.summary} windowDays={windowDays} activeState={state} onSelect={(next) => change('state', next === 'ATTENTION' ? '' : next)} />
          <p className="text-xs text-muted-foreground">
            Click a summary card to switch views · counts cover {data.summary.totalWorking.toLocaleString('en-IN')} matching working employees as of {formatDate(data.asOf)}.
          </p>

          {data.total === 0 ? (
            <EmptyState
              className="py-6"
              title="No employees in this probation view"
              hint={state === 'ATTENTION' ? 'No working employees are overdue or due within this window — pick another summary bucket above.' : 'Clear filters or pick another status bucket.'}
            />
          ) : (
            <>
              {data.items.length === 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>No employees on this page.</span>
                  <Button variant="secondary" className="rounded-full" onClick={() => change('page', '')}>
                    First page
                  </Button>
                </div>
              )}
              <div className="overflow-x-auto">
                <Table className="max-md:[&_th]:px-1.5 max-md:[&_td]:px-1.5">
                  <TableHeader>
                    <TableRow>
                      {PROBATION_COLUMNS.map((c) => (
                        <TableHead key={c.label} className={c.className}>
                          {c.label}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((r) => (
                      <TableRow key={r.employeeCode} className="h-20">
                        <TableCell className="whitespace-normal break-words">
                          <Link
                            to={`/manage/employees/${r.employeeCode}`}
                            className="inline-flex min-h-9 items-center font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {r.name}
                          </Link>
                          <p className="text-xs text-muted-foreground tabular-nums">{r.employeeCode}</p>
                          <details className="text-xs text-muted-foreground md:hidden">
                            <summary className="min-h-9 cursor-pointer py-2">Placement &amp; manager</summary>
                            <p>
                              {r.company.name} · {r.plant.name} · {r.department?.name ?? 'No department'}
                            </p>
                            <p>
                              {r.salesClassification} · {EMPLOYMENT_TYPE[r.employmentType]}
                              {r.manager ? ` · Reports to ${r.manager.name}` : ''}
                            </p>
                          </details>
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          {r.confirmationDate ? (
                            <>
                              <p className="text-sm tabular-nums">Confirmed {formatDate(r.confirmationDate)}</p>
                              {r.probationEndDate && <p className="text-xs text-muted-foreground tabular-nums">Probation due {formatDate(r.probationEndDate)}</p>}
                            </>
                          ) : r.probationEndDate ? (
                            <>
                              <p className="text-sm tabular-nums">Due {formatDate(r.probationEndDate)}</p>
                              <p className="text-xs text-muted-foreground tabular-nums">Joined {formatDate(r.dateOfJoining)}</p>
                            </>
                          ) : (
                            <>
                              <p className="text-sm text-muted-foreground">Not recorded</p>
                              <p className="text-xs text-muted-foreground tabular-nums">Joined {formatDate(r.dateOfJoining)}</p>
                            </>
                          )}
                        </TableCell>
                        <TableCell className="hidden whitespace-normal lg:table-cell">
                          <p className="text-sm">{r.manager ? `${r.manager.name}` : <span className="text-muted-foreground">No manager</span>}</p>
                          <p className="text-xs text-muted-foreground">
                            {r.salesClassification} · {EMPLOYMENT_TYPE[r.employmentType]}
                          </p>
                        </TableCell>
                        <TableCell className="hidden whitespace-normal md:table-cell">
                          <p className="text-sm">{r.company.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {r.plant.name} · {r.department?.name ?? 'No department'}
                          </p>
                          {r.designation && <p className="text-xs text-muted-foreground">{r.designation}</p>}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Pill tone={BUCKET_TONE[r.bucket]}>{statusLabel(r)}</Pill>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <nav aria-label="Probation report pages" className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {data.items.length ? (page - 1) * 25 + 1 : 0}–{data.items.length ? Math.min(page * 25, data.total) : 0} of {data.total} employees
                </span>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" className="size-9 rounded-full" aria-label="Previous page" disabled={page <= 1 || stale} onClick={() => change('page', page - 1 > 1 ? String(page - 1) : '')}>
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span>Page {page}</span>
                  <Button variant="ghost" size="sm" className="size-9 rounded-full" aria-label="Next page" disabled={page * 25 >= data.total || stale} onClick={() => change('page', String(page + 1))}>
                    <ChevronRight aria-hidden />
                  </Button>
                </div>
              </nav>
            </>
          )}
        </div>
      )}
    </section>
  )
}
