import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Fingerprint, Info, RotateCcw, Search, X } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { AttendanceReportsSkeleton, RawPunchesSkeleton } from '@/components/skeletons/attendance/AttendanceReportsSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { cn, formatDate, fromDateInput, initialsOf, toDateInput, todayDay } from '@/lib/utils'
import { OrgPulseBreakdown, PunchTimelineBar } from './CrextioAttendanceCharts'
import { CrextioErrorCard } from './CrextioErrorCard'
import { cycleRange, type Overview, hours, STATUS } from './labels'
import { PersonMonth } from './PeopleView'
import { ReportSummary } from './ReportSummary'
import { EXCEPTION_OPTIONS, REPORT_COLUMNS } from './report-labels'
import { useAttendanceMonth, useCycleStartDay } from './useAttendanceMonth'

type Filter = Parameters<typeof client.attendance.reports.list>[0]
type Row = Awaited<ReturnType<typeof client.attendance.reports.list>>['items'][number]
const clock = (date: Date | null) =>
  date ? date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) : null
const integer = (value: string | null) =>
  value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined

export function AttendanceReportView({ overview, overviewFailed }: { overview?: Overview; overviewFailed: boolean }) {
  const [params, setParams] = useSearchParams()
  const [opened, setOpened] = useState<Row | null>(null)
  const [monthPerson, setMonthPerson] = useState<string | null>(null)

  const now = todayDay()
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const yesterday = new Date(now.getTime() - 86_400_000)
  const weekOffset = (now.getUTCDay() + 6) % 7
  const weekStart = new Date(now.getTime() - weekOffset * 86_400_000)
  const currentCycle = useAttendanceMonth()
  const cycleStartDay = useCycleStartDay()
  const cycleBounds = cycleRange(currentCycle.year, currentCycle.month, cycleStartDay)
  const cycleEnd = cycleBounds.to < now ? cycleBounds.to : now

  const presets: { label: string; from: string; to: string }[] = [
    { label: 'Today', from: toDateInput(now), to: toDateInput(now) },
    { label: 'Yesterday', from: toDateInput(yesterday), to: toDateInput(yesterday) },
    { label: 'This week', from: toDateInput(weekStart), to: toDateInput(now) },
    { label: 'This cycle', from: toDateInput(cycleBounds.from), to: toDateInput(cycleEnd) },
    { label: 'This month', from: toDateInput(monthStart), to: toDateInput(now) },
  ]

  const from = params.get('from') ?? toDateInput(monthStart)
  const to = params.get('to') ?? toDateInput(now)
  const fromDay = fromDateInput(from)
  const toDay = fromDateInput(to)
  const rawSales = params.get('sales')
  const salesGroup: Filter['salesGroup'] = rawSales === 'SALES' || rawSales === 'NON_SALES' || rawSales === 'NONE' ? rawSales : undefined
  const valid = (!rawSales || !!salesGroup) && !!fromDay && !!toDay && toDay >= fromDay && toDay.getTime() - fromDay.getTime() < 366 * 86_400_000
  const scopes = [
    ...(overview?.teamSize ? [['TEAM', 'My team'] as const] : []),
    ...(overview?.departmentSize ? [['DEPARTMENT', 'My department'] as const] : []),
    ...(overview?.canSeeAll ? [['ALL', 'Within my access'] as const] : []),
  ]
  const scope = scopes.find(([value]) => value === params.get('scope'))?.[0] ?? scopes[0]?.[0] ?? 'TEAM'
  const mode = params.get('mode') === 'EXCEPTIONS' ? 'EXCEPTIONS' : 'DETAIL'
  const exception = EXCEPTION_OPTIONS.find(([key]) => key === params.get('exception'))?.[0] ?? 'ANY'
  const status = Object.keys(STATUS).find((key) => key === params.get('status')) as Filter['status']
  const search = params.get('search') ?? ''
  const deferredSearch = useDeferredValue(search)

  const companyId = integer(params.get('company'))
  const plantId = integer(params.get('plant'))
  const departmentId = integer(params.get('department'))

  const filter: Filter = {
    scope,
    salesGroup,
    from: fromDay!,
    to: toDay!,
    mode,
    exception,
    status,
    search: deferredSearch.trim() || undefined,
    companyIds: companyId ? [companyId] : undefined,
    plantIds: plantId ? [plantId] : undefined,
    departmentIds: departmentId ? [departmentId] : undefined,
  }
  const page = Math.min(integer(params.get('page')) ?? 1, 1_000_000)

  const report = useQuery({
    ...orpc.attendance.reports.list.queryOptions({ input: { ...filter, page, pageSize: 25 } }),
    enabled: valid && !!overview && scopes.length > 0,
    placeholderData: keepPreviousData,
  })
  const data = report.data
  const stale = report.isFetching || search !== deferredSearch

  function updateParams(changes: Record<string, string | null>) {
    setOpened(null)
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === '') next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )
  }

  function change(key: string, value: string) {
    setOpened(null)
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        if (value) next.set(key, value)
        else next.delete(key)
        if (key !== 'page') next.delete('page')
        if (key === 'scope') ['company', 'plant', 'department'].forEach((k) => next.delete(k))
        if (key === 'company') next.delete('plant')
        return next
      },
      { replace: true },
    )
  }

  const toggleExceptionCard = (kind: 'LATE' | 'EARLY' | 'ABSENT' | 'MISSED_PUNCH') => {
    if (mode === 'EXCEPTIONS' && exception === kind) {
      updateParams({ mode: 'DETAIL', exception: null, page: null })
    } else {
      updateParams({ mode: 'EXCEPTIONS', exception: kind, page: null })
    }
  }

  const hasFilters = Boolean(
    params.get('search') ||
      params.get('sales') ||
      params.get('company') ||
      params.get('plant') ||
      params.get('department') ||
      params.get('status') ||
      params.get('from') ||
      params.get('to') ||
      mode === 'EXCEPTIONS',
  )

  if (overviewFailed) return null

  return (
    <div className="min-w-0 space-y-4">
      {/* Unified Crextio Glass Filter Bar */}
      <section className="crextio-glass p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Report mode"
              value={mode}
              onChange={(v) => change('mode', v)}
              options={[
                { value: 'DETAIL', label: 'Attendance detail' },
                { value: 'EXCEPTIONS', label: 'Exceptions' },
              ]}
            />
            <div className="flex flex-wrap items-center gap-1 rounded-full bg-surface-2/80 p-1" role="group" aria-label="Quick date range">
              {presets.map((p) => {
                const active = from === p.from && to === p.to
                return (
                  <button
                    key={p.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateParams({ from: p.from, to: p.to, page: null })}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                      active ? 'crextio-dark-pill shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {p.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-surface-2/80 p-1">
              <Input
                id="report-from"
                type="date"
                aria-label="From"
                min="2020-01-01"
                max="2100-12-31"
                className="h-7 w-34 rounded-full border-transparent bg-card px-2.5 text-xs font-medium shadow-xs"
                value={from}
                onChange={(e) => change('from', e.target.value)}
              />
              <span className="text-xs text-muted-foreground">–</span>
              <Input
                id="report-to"
                type="date"
                aria-label="To"
                min="2020-01-01"
                max="2100-12-31"
                className="h-7 w-34 rounded-full border-transparent bg-card px-2.5 text-xs font-medium shadow-xs"
                value={to}
                onChange={(e) => change('to', e.target.value)}
              />
            </div>
            <ExportButton disabled={!data?.total || stale || !valid} load={() => client.attendance.reports.export(filter)} />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2.5">
          <NativeSelect
            aria-label="People"
            value={scope}
            onChange={(e) => change('scope', e.target.value)}
            className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
          >
            {scopes.length ? (
              scopes.map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))
            ) : (
              <NativeSelectOption value="TEAM">My team</NativeSelectOption>
            )}
          </NativeSelect>

          <div className="relative min-w-44 flex-1 sm:max-w-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Name or employee code"
              className="h-9 rounded-full border-transparent bg-card/85 pr-8 pl-8 text-xs shadow-xs"
              placeholder="Name or code…"
              maxLength={100}
              value={search}
              onChange={(e) => change('search', e.target.value)}
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => change('search', '')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <NativeSelect
            aria-label="Attendance Sales classification"
            value={salesGroup ?? ''}
            onChange={(e) => change('sales', e.target.value)}
            className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
          >
            <NativeSelectOption value="">All classifications</NativeSelectOption>
            {Object.entries(SALES_CLASSIFICATION).map(([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          <NativeSelect
            aria-label="Status"
            className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
            value={status ?? ''}
            onChange={(e) => change('status', e.target.value)}
          >
            <NativeSelectOption value="">Every status</NativeSelectOption>
            {Object.entries(STATUS).map(([key, value]) => (
              <NativeSelectOption key={key} value={key}>
                {value.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          {mode === 'EXCEPTIONS' && (
            <NativeSelect
              aria-label="Exception"
              className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
              value={exception}
              onChange={(e) => change('exception', e.target.value)}
            >
              {EXCEPTION_OPTIONS.map(([key, label]) => (
                <NativeSelectOption key={key} value={key}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}

          {(['company', 'plant', 'department'] as const).map((key) => {
            const options =
              key === 'company'
                ? data?.options.companies
                : key === 'plant'
                  ? data?.options.plants.filter((p) => !filter.companyIds || p.companyId === filter.companyIds[0])
                  : data?.options.departments
            if (!options?.length && !params.get(key)) return null
            if ((options?.length ?? 0) <= 1 && !params.get(key)) return null
            return (
              <NativeSelect
                key={key}
                aria-label={key[0]!.toUpperCase() + key.slice(1)}
                value={params.get(key) ?? ''}
                onChange={(e) => change(key, e.target.value)}
                className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:max-w-52 [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
              >
                <NativeSelectOption value="">
                  {key === 'company' ? 'Every company' : key === 'plant' ? 'Every plant' : 'Every department'}
                </NativeSelectOption>
                {options?.map((option) => (
                  <NativeSelectOption key={option.id} value={String(option.id)}>
                    {option.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )
          })}

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto h-8 rounded-full text-xs"
              onClick={() => {
                setOpened(null)
                setParams({}, { replace: true })
              }}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </Button>
          )}
        </div>

        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden />
          Calendar work dates · current placement &amp; Sales classification · stored attendance only · punch times in IST. Missing days are not counted as absent.
        </p>
      </section>

      {!valid && (
        <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-medium text-negative-ink">
          Use valid filters and an ordered date range of at most 366 days.
        </p>
      )}
      <CrextioErrorCard error={report.error} onRetry={() => void report.refetch()} title="Could not load attendance report" />

      {!overview && !overviewFailed && <AttendanceReportsSkeleton />}
      {overview && scopes.length === 0 && (
        <EmptyState title="No attendance reports to show" hint="Reports cover your reporting team, HOD department or Attendance View access." />
      )}
      {overview && scopes.length > 0 && valid && report.isPending && <AttendanceReportsSkeleton />}

      {data && valid && !report.error && (
        <div aria-busy={stale} className="space-y-4">
          <ReportSummary
            summary={data.summary}
            breakdown={data.breakdown}
            mode={mode}
            activeException={exception}
            onSelectException={toggleExceptionCard}
          />

          <OrgPulseBreakdown
            mode="report"
            reportBreakdown={data.breakdown}
            selectedCompanyId={companyId}
            selectedPlantId={plantId}
            selectedDepartmentId={departmentId}
            onSelectCompany={(id) => updateParams({ company: id ? String(id) : null, plant: null, page: null })}
            onSelectPlant={(id) => change('plant', id ? String(id) : '')}
            onSelectDepartment={(id) => change('department', id ? String(id) : '')}
          />

          <section className="crextio-glass crextio-enter overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  {mode === 'EXCEPTIONS' ? 'Exception records' : 'Attendance register'}
                </h2>
                <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                  {data.total.toLocaleString('en-IN')} days
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Inspect stored raw punches or jump to an employee’s full month calendar
              </p>
            </div>

            {data.total === 0 ? (
              <div className="p-4 sm:p-5">
                <EmptyState
                  className="py-8"
                  title="No stored days match"
                  hint="Try a different period or clear the filters. Attendance is not calculated by opening this report."
                />
              </div>
            ) : (
              <>
                <div className={cn('overflow-x-auto', stale && 'opacity-60 transition-opacity')}>
                  <Table className="max-md:table-fixed">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        {REPORT_COLUMNS.map((c) => (
                          <TableHead key={c.label} className={c.className}>
                            {c.label}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.items.map((row) => (
                        <AttendanceRow
                          key={row.id}
                          row={row}
                          onOpenPunches={() => setOpened(row)}
                          onOpenMonth={() => setMonthPerson(row.employeeCode)}
                        />
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <nav aria-label="Report pages" className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-4 py-3 text-xs text-muted-foreground sm:px-5">
                  <p className="tabular-nums">
                    {(data.page - 1) * data.pageSize + 1}–{Math.min(data.page * data.pageSize, data.total)} of {data.total.toLocaleString('en-IN')} days
                  </p>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Previous page"
                      disabled={data.page <= 1 || stale}
                      onClick={() => change('page', String(data.page - 1))}
                    >
                      <ChevronLeft />
                    </Button>
                    <span className="px-1 tabular-nums">Page {data.page}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Next page"
                      disabled={data.page * data.pageSize >= data.total || stale}
                      onClick={() => change('page', String(data.page + 1))}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                </nav>
              </>
            )}
          </section>
        </div>
      )}

      {opened && <RawPunches row={opened} onClose={() => setOpened(null)} />}
      {monthPerson && <PersonMonth employeeCode={monthPerson} canEdit={overview?.canEdit ?? false} onClose={() => setMonthPerson(null)} />}
    </div>
  )
}

function AttendanceRow({
  row: r,
  onOpenPunches,
  onOpenMonth,
}: {
  row: Row
  onOpenPunches: () => void
  onOpenMonth: () => void
}) {
  const firstIn = clock(r.firstIn)
  const lastOut = clock(r.lastOut)
  const corrected = r.status !== r.autoStatus

  return (
    <TableRow className="transition-colors hover:bg-card/80">
      <TableCell className="py-3 pl-4 whitespace-normal break-words sm:pl-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 hidden size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold sm:grid">
            {initialsOf(r.employee)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <button
                type="button"
                onClick={onOpenMonth}
                className="text-left font-medium text-foreground hover:underline"
              >
                {r.employee}
              </button>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">{formatDate(r.date)}</span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {r.employeeCode} · {r.company} · {r.plant}
              {r.department ? ` · ${r.department}` : ''} · {r.salesClassification}
            </p>
            {r.note && <p className="mt-1 text-[11px] text-warning-ink">{r.note}</p>}
          </div>
        </div>
      </TableCell>

      <TableCell className="py-3 whitespace-normal break-words">
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill>
          {r.firstHalf !== r.secondHalf && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-foreground">
              {STATUS[r.firstHalf].short} / {STATUS[r.secondHalf].short}
            </span>
          )}
          {corrected && (
            <span className="text-[11px] text-muted-foreground" title={`Punch-derived: ${STATUS[r.autoStatus].label}`}>
              was {STATUS[r.autoStatus].short}
            </span>
          )}
        </div>
        <div className="mt-1 space-y-0.5 text-xs text-muted-foreground md:hidden">
          <p className="tabular-nums">
            {firstIn ?? '—'} – {lastOut ?? '—'}
            {r.shift ? ` · ${r.shift.code}` : ''}
          </p>
          <p className="tabular-nums">
            {hours(r.workedMinutes)} · late {r.lateMinutes}m / early {r.earlyMinutes}m
          </p>
        </div>
      </TableCell>

      <TableCell className="hidden py-3 md:table-cell">
        <PunchTimelineBar
          inAt={firstIn}
          outAt={lastOut}
          lateMinutes={r.lateMinutes}
          earlyMinutes={r.earlyMinutes}
          shiftCode={r.shift?.code}
        />
      </TableCell>

      <TableCell className="hidden py-3 text-right sm:table-cell">
        <p className="font-medium tabular-nums">{hours(r.workedMinutes)}</p>
        <p className="text-[11px] text-muted-foreground tabular-nums">{r.employeePeriodRows}d in period</p>
      </TableCell>

      <TableCell className="hidden py-3 text-right text-xs tabular-nums lg:table-cell">
        <p>
          {r.lateMinutes > 0 || r.earlyMinutes > 0 ? (
            <>
              <span className={r.lateMinutes > 0 ? 'font-medium text-negative-ink' : 'text-muted-foreground'}>+{r.lateMinutes}m</span>
              <span className="mx-1 text-muted-foreground">/</span>
              <span className={r.earlyMinutes > 0 ? 'font-medium text-warning-ink' : 'text-muted-foreground'}>-{r.earlyMinutes}m</span>
            </>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </p>
        <p className="text-[11px] text-muted-foreground">
          Period {r.employeeLateMinutes}m / {r.employeeEarlyMinutes}m
        </p>
      </TableCell>

      <TableCell className="py-3 pr-4 text-right sm:pr-5">
        <div className="inline-flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-8 gap-1.5 rounded-full px-3 text-xs"
            aria-label={`Raw punches for ${r.employeeCode} on ${toDateInput(r.date)}`}
            onClick={onOpenPunches}
          >
            <Fingerprint className="size-3.5" aria-hidden />
            <span className="tabular-nums">{r.punchCount}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            title="Open employee month calendar"
            aria-label={`Open month calendar for ${r.employeeCode}`}
            onClick={onOpenMonth}
          >
            <CalendarDays className="size-3.5" aria-hidden />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

function RawPunches({ row, onClose }: { row: Row; onClose: () => void }) {
  const input = { employeeCode: row.employeeCode, date: row.date }
  const punches = useQuery(orpc.attendance.days.punches.queryOptions({ input }))
  return (
    <FormDrawer
      title="Raw punches"
      description={`${row.employee} · ${row.employeeCode} · work date ${formatDate(row.date)}`}
      onClose={onClose}
      width={600}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs text-muted-foreground">Shift-owned punches, including overnight exits. Source details are shown as stored.</p>
          <ExportButton disabled={!punches.data?.length || punches.isFetching} load={() => client.attendance.reports.exportPunches(input)} />
        </div>
        <FormError error={punches.error} />
        {punches.isPending && <RawPunchesSkeleton rows={Math.min(row.punchCount, 10)} />}
        {punches.data && (
          <>
            <p className="text-xs text-muted-foreground">
              {punches.data.length} stored punches · displayed in the employee’s work-location time zone
            </p>
            {punches.data.length === 0 && (
              <EmptyState title="No stored punches" hint="The attendance status may come from a correction, leave or on-duty approval." />
            )}
            <ol className="space-y-2.5">
              {punches.data.map((p, idx) => (
                <li key={p.id} className="rounded-2xl border border-border/70 bg-surface-2/45 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="grid size-6 place-items-center rounded-full bg-card text-xs font-semibold tabular-nums shadow-xs">
                        {idx + 1}
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                        <Clock3 className="size-3.5 text-muted-foreground" aria-hidden />
                        {p.time}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {p.at.toLocaleDateString('en-IN', { timeZone: p.timezone })} · {p.timezone}
                      </span>
                    </div>
                    <Pill tone={p.direction === 'IN' ? 'positive' : p.direction === 'OUT' ? 'gold' : 'neutral'}>
                      {p.direction === 'IN' ? 'In' : p.direction === 'OUT' ? 'Out' : p.direction === 'UNKNOWN' ? 'Unknown' : 'Historical'}
                    </Pill>
                  </div>
                  <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                    <p>
                      Device: <span className="text-foreground">{p.device ?? 'Not supplied'}</span> · Source: {p.source}
                      {p.uploadId ? ` · upload #${p.uploadId}` : ''}
                    </p>
                    {p.uploadFile && <p className="break-all">File: {p.uploadFile}</p>}
                    <p className="break-all opacity-80">
                      UTC: {p.at.toISOString()} · Stored: {p.storedAt.toISOString()}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          These are retained punches, not the original machine payload. Direction is retained for new imports; historical timestamps have no direction. Card, door and GPS fields are not stored.
        </p>
      </div>
    </FormDrawer>
  )
}
