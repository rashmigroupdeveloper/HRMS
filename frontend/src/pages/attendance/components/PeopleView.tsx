import { ExportButton } from '@/components/ExportButton'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, ChevronLeft, ChevronRight, Lock, Pencil, RotateCcw, Search, Sparkles, X } from 'lucide-react'
import { useDeferredValue, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { DayBoardSkeleton } from '@/components/skeletons/attendance/DayBoardSkeleton'
import { MonthSkeleton } from '@/components/skeletons/attendance/MonthSkeleton'
import { MusterSkeleton } from '@/components/skeletons/attendance/MusterSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { cn, formatDate, fromDateInput, initialsOf, toDateInput, todayDay } from '@/lib/utils'
import { AttendanceRingGauge, OrgPulseBreakdown, PunchTimelineBar } from './CrextioAttendanceCharts'
import { CrextioErrorCard } from './CrextioErrorCard'
import { BOARD_STATE, cycleRange, REACH, type Reach, HALF_STATUSES, type HalfStatus, hours, type MonthDay, MUSTER_TOTALS, STATUS, splitFill, statusOfCode } from './labels'
import { useAttendanceMonth, useCycleStartDay } from './useAttendanceMonth'
import { MonthCalendar, MonthPicker, MonthTotals } from './MonthCalendar'

type Scope = 'TEAM' | 'DEPARTMENT' | 'ALL'
type BoardInput = Parameters<typeof client.attendance.days.board>[0]
type BoardStateFilter = NonNullable<BoardInput['state']>
type Filter = {
  scope: Exclude<Scope, 'TEAM'> | Reach
  salesGroup?: 'SALES' | 'NON_SALES' | 'NONE'
  search?: string
  companyIds?: number[]
  plantIds?: number[]
  departmentIds?: number[]
}
type Paging = { page: number; onPage: (page: number) => void }

// people a page on the day board and the muster (the user, 2026-11-27 - thousands of rows at once before)
const PAGE_SIZE = 50

const STATE_FILTER_META: Record<BoardStateFilter, { label: string; dot: string }> = {
  IN: { label: 'In today', dot: 'bg-positive' },
  AT_WORK: { label: 'At work now', dot: 'bg-positive' },
  LATE: { label: 'Late arrivals', dot: 'bg-warning' },
  NOT_IN: { label: 'Not in yet', dot: 'bg-muted-foreground/45' },
  ABSENT: { label: 'Absent', dot: 'bg-destructive' },
  MISSED_PUNCH: { label: 'Missed punch', dot: 'bg-warning' },
  HALF_DAY: { label: 'Half day', dot: 'bg-warning' },
  LEAVE: { label: 'On leave', dot: 'bg-[var(--crextio-accent)]' },
  ON_DUTY: { label: 'On duty', dot: 'bg-info' },
  OFF: { label: 'Weekly off / Holiday', dot: 'bg-muted-foreground/30' },
  CORRECTED: { label: 'HR corrected', dot: 'bg-info' },
}

export function PeopleView({ scope, canEdit }: { scope: Scope; canEdit: boolean }) {
  const [params] = useSearchParams()
  const [view, setView] = useState<'board' | 'muster'>(() => params.get('display') === 'muster' ? 'muster' : 'board')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [salesGroup, setSalesGroup] = useState<Filter['salesGroup']>(undefined)
  const [companyId, setCompanyId] = useState<number | undefined>(() => { const value = Number(params.get('company')); return Number.isSafeInteger(value) && value > 0 ? value : undefined })
  const [plantId, setPlantId] = useState<number | undefined>(undefined)
  const [departmentId, setDepartmentId] = useState<number | undefined>(undefined)
  const [stateFilter, setStateFilter] = useState<BoardStateFilter | undefined>(() => {
    const state = params.get('state')
    return state && Object.hasOwn(STATE_FILTER_META, state) ? state as BoardStateFilter : undefined
  })
  // the team view starts with the direct reports (as the People directory's "My team")
  const [reach, setReach] = useState<Reach>('DIRECT')
  const [person, setPerson] = useState<string | null>(null)
  const [date, setDate] = useState(() => {
    const raw = params.get('date') ?? ''
    const parsed = /^20\d{2}-\d{2}-\d{2}$/.test(raw) ? fromDateInput(raw) : undefined
    return parsed && Number.isFinite(parsed.getTime()) && parsed <= todayDay() && toDateInput(parsed) === raw ? raw : toDateInput(todayDay())
  })
  const defaultMonth = useAttendanceMonth()
  const [ym, setYm] = useState(() => { const year = Number(params.get('year')), month = Number(params.get('month')); return year >= 2000 && year <= 2200 && month >= 1 && month <= 12 ? { year, month } : defaultMonth })

  const filter: Filter = {
    scope: scope === 'TEAM' ? reach : scope,
    salesGroup,
    search: deferredSearch.trim() || undefined,
    companyIds: companyId ? [companyId] : undefined,
    plantIds: plantId ? [plantId] : undefined,
    departmentIds: departmentId ? [departmentId] : undefined,
  }

  const listKey = JSON.stringify([view, filter, view === 'board' ? [date, stateFilter] : ym])
  const [paging, setPaging] = useState({ key: listKey, page: 1 })
  const page = paging.key === listKey ? paging.page : 1
  const setPage = (p: number) => setPaging({ key: listKey, page: p })

  const todayStr = toDateInput(todayDay())
  const moveDay = (step: number) => setDate(toDateInput(new Date(fromDateInput(date)!.getTime() + step * 86_400_000)))
  const hasFilters = Boolean(search.trim() || salesGroup || companyId || plantId || departmentId || (view === 'board' && stateFilter))

  const resetFilters = () => {
    setSearch('')
    setSalesGroup(undefined)
    setCompanyId(undefined)
    setPlantId(undefined)
    setDepartmentId(undefined)
    setStateFilter(undefined)
    setPage(1)
  }

  // Keep org options synced from whichever view is active.
  const boardQuery = useQuery({
    ...orpc.attendance.days.board.queryOptions({
      input: { ...filter, date: fromDateInput(date)!, state: stateFilter, page, pageSize: PAGE_SIZE },
    }),
    enabled: view === 'board',
    placeholderData: keepPreviousData,
  })
  const musterQuery = useQuery({
    ...orpc.attendance.days.muster.queryOptions({
      input: { ...filter, ...ym, page, pageSize: PAGE_SIZE },
    }),
    enabled: view === 'muster',
    placeholderData: keepPreviousData,
  })

  const options = view === 'board' ? boardQuery.data?.options : musterQuery.data?.options
  const visiblePlants = options?.plants.filter((p) => !companyId || p.companyId === companyId) ?? []
  const cycleStartDay = useCycleStartDay()
  const musterRange = cycleRange(ym.year, ym.month, cycleStartDay)

  return (
    <div className="space-y-4">
      {/* Unified Crextio glass command toolbar */}
      <section className="crextio-glass p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Attendance view"
              value={view}
              onChange={(v) => setView(v)}
              options={[
                { value: 'board', label: 'Day board' },
                { value: 'muster', label: 'Month muster' },
              ]}
            />
            {scope === 'TEAM' && (
              <SegmentedControl
                label="Whose attendance"
                value={reach}
                onChange={(v) => setReach(v)}
                options={REACH.map(([value, label]) => ({ value, label }))}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === 'board' ? (
              <div className="inline-flex items-center gap-1 rounded-full bg-surface-2/80 p-1">
                <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Previous day" onClick={() => moveDay(-1)}>
                  <ChevronLeft className="size-4" />
                </Button>
                <div className="relative flex items-center">
                  <Calendar className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" aria-hidden />
                  <Input
                    type="date"
                    aria-label="Day"
                    className="h-7 w-36 rounded-full border-transparent bg-card pr-2 pl-7 text-xs font-medium shadow-xs"
                    value={date}
                    onChange={(e) => e.target.value && setDate(e.target.value)}
                  />
                </div>
                <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Next day" onClick={() => moveDay(1)}>
                  <ChevronRight className="size-4" />
                </Button>
                {date !== todayStr && (
                  <button
                    type="button"
                    onClick={() => setDate(todayStr)}
                    className="crextio-accent-pill rounded-full px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-90"
                  >
                    Today
                  </button>
                )}
              </div>
            ) : (
              <MonthPicker
                year={ym.year}
                month={ym.month}
                onChange={(year, month) => {
                  setYm({ year, month })
                  setPage(1)
                }}
                range={musterQuery.data ?? musterRange}
                locked={musterQuery.data?.locked}
              />
            )}
            <ExportButton
              disabled={
                view === 'board'
                  ? !boardQuery.data?.items.length || boardQuery.isFetching
                  : !musterQuery.data?.rows.length || musterQuery.isFetching
              }
              load={() =>
                view === 'board'
                  ? client.attendance.days.exportBoard({ ...filter, date: fromDateInput(date)!, state: stateFilter })
                  : client.attendance.days.exportMuster({ ...filter, ...ym })
              }
            />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2.5">
          <div className="relative min-w-48 flex-1 sm:max-w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              aria-label="Name or employee code"
              className="h-9 rounded-full border-transparent bg-card/85 pr-8 pl-8 text-xs shadow-xs"
              placeholder="Search name or code…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <NativeSelect
            className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
            aria-label="Sales classification"
            value={salesGroup ?? ''}
            onChange={(e) => setSalesGroup((e.target.value || undefined) as Filter['salesGroup'])}
          >
            <NativeSelectOption value="">All classifications</NativeSelectOption>
            {Object.entries(SALES_CLASSIFICATION).map(([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          {(options?.companies.length ?? 0) > 1 || companyId ? (
            <NativeSelect
              className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
              aria-label="Company"
              value={companyId ? String(companyId) : ''}
              onChange={(e) => {
                const next = e.target.value ? Number(e.target.value) : undefined
                setCompanyId(next)
                if (plantId && next && options?.plants.find((p) => p.id === plantId)?.companyId !== next) {
                  setPlantId(undefined)
                }
              }}
            >
              <NativeSelectOption value="">Every company</NativeSelectOption>
              {options?.companies.map((c) => (
                <NativeSelectOption key={c.id} value={String(c.id)}>
                  {c.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}

          {visiblePlants.length > 1 || plantId ? (
            <NativeSelect
              className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
              aria-label="Plant"
              value={plantId ? String(plantId) : ''}
              onChange={(e) => setPlantId(e.target.value ? Number(e.target.value) : undefined)}
            >
              <NativeSelectOption value="">Every plant</NativeSelectOption>
              {visiblePlants.map((p) => (
                <NativeSelectOption key={p.id} value={String(p.id)}>
                  {p.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}

          {(options?.departments.length ?? 0) > 1 || departmentId ? (
            <NativeSelect
              className="w-full sm:w-auto [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card/85 [&_select]:text-xs [&_select]:shadow-xs"
              aria-label="Department"
              value={departmentId ? String(departmentId) : ''}
              onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : undefined)}
            >
              <NativeSelectOption value="">Every department</NativeSelectOption>
              {options?.departments.map((d) => (
                <NativeSelectOption key={d.id} value={String(d.id)}>
                  {d.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}

          {view === 'board' && stateFilter && (
            <button
              type="button"
              onClick={() => setStateFilter(undefined)}
              className="crextio-accent-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium"
            >
              <span className={cn('size-1.5 rounded-full bg-current')} />
              {STATE_FILTER_META[stateFilter].label}
              <X className="size-3.5" aria-hidden />
            </button>
          )}

          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters} className="ml-auto h-8 rounded-full text-xs">
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </Button>
          )}
        </div>
      </section>

      {view === 'board' ? (
        <DayBoard
          board={boardQuery}
          date={date}
          stateFilter={stateFilter}
          onToggleState={(next) => setStateFilter((curr) => (curr === next ? undefined : next))}
          companyId={companyId}
          plantId={plantId}
          departmentId={departmentId}
          onSelectCompany={(id) => {
            setCompanyId(id)
            if (plantId && id && options?.plants.find((p) => p.id === plantId)?.companyId !== id) setPlantId(undefined)
          }}
          onSelectPlant={setPlantId}
          onSelectDepartment={setDepartmentId}
          page={page}
          onPage={setPage}
          onOpen={setPerson}
          canEdit={canEdit}
        />
      ) : (
        <Muster
          muster={musterQuery}
          range={musterRange}
          page={page}
          onPage={setPage}
          onOpen={setPerson}
        />
      )}

      {person && <PersonMonth employeeCode={person} canEdit={canEdit} onClose={() => setPerson(null)} />}
    </div>
  )
}

type BoardData = Awaited<ReturnType<typeof client.attendance.days.board>>

function DayBoard({
  board,
  date,
  stateFilter,
  onToggleState,
  companyId,
  plantId,
  departmentId,
  onSelectCompany,
  onSelectPlant,
  onSelectDepartment,
  page,
  onPage,
  onOpen,
  canEdit,
}: {
  board: { data?: BoardData; isPending: boolean; isFetching: boolean; error: unknown; refetch: () => Promise<unknown> }
  date: string
  stateFilter?: BoardStateFilter
  onToggleState: (state: BoardStateFilter) => void
  companyId?: number
  plantId?: number
  departmentId?: number
  onSelectCompany: (id?: number) => void
  onSelectPlant: (id?: number) => void
  onSelectDepartment: (id?: number) => void
  onOpen: (code: string) => void
  canEdit: boolean
} & Paging) {
  if (board.error) {
    return <CrextioErrorCard error={board.error} onRetry={() => void board.refetch()} title="Could not load the day board" />
  }
  if (board.isPending || !board.data) {
    return <DayBoardSkeleton label="Loading the day board" />
  }

  const data = board.data
  const s = data.summary
  const expected = Math.max(0, s.total - s.off)
  const inPct = expected > 0 ? Math.round((s.in / expected) * 100) : s.total > 0 ? 100 : 0
  const dateObj = fromDateInput(date)

  const kpis: { key: BoardStateFilter; label: string; value: number; dot: string; sub?: string }[] = [
    { key: 'IN', label: 'In today', value: s.in, dot: 'bg-positive' },
    { key: 'LATE', label: 'Late arrivals', value: s.late, dot: 'bg-warning' },
    ...(data.isToday
      ? [{ key: 'NOT_IN' as const, label: 'Not in yet', value: s.notIn, dot: 'bg-muted-foreground/45' }]
      : [{ key: 'HALF_DAY' as const, label: 'Half days', value: s.halfDay, dot: 'bg-warning' }]),
    { key: 'ABSENT', label: 'Absent', value: s.absent, dot: 'bg-destructive' },
    { key: 'MISSED_PUNCH', label: 'Missed punch', value: s.missedPunch, dot: 'bg-warning' },
    { key: 'LEAVE', label: 'On leave', value: s.leave, dot: 'bg-[var(--crextio-accent)]' },
    { key: 'ON_DUTY', label: 'On duty', value: s.onDuty, dot: 'bg-info' },
    { key: 'OFF', label: 'Off / Holiday', value: s.off, dot: 'bg-muted-foreground/30' },
  ]

  const barParts = [
    { label: 'In', value: s.in, cls: 'bg-positive' },
    { label: 'Leave / OD', value: s.leave + s.onDuty, cls: 'bg-[var(--crextio-accent)]' },
    { label: 'Not in yet', value: s.notIn, cls: 'bg-muted-foreground/30' },
    { label: 'Absent / MP', value: s.absent + s.missedPunch, cls: 'bg-destructive' },
    { label: 'Off', value: s.off, cls: 'bg-surface-2' },
  ].filter((p) => p.value > 0)

  return (
    <div className="space-y-4">
      {/* Crextio Gradient Border Shell Hero */}
      <section className="crextio-shell crextio-enter">
        <div className="grid gap-3 lg:grid-cols-12">
          {/* Dark Hero Card */}
          <div className="crextio-dark-surface flex flex-col justify-between gap-4 p-5 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-hero-foreground/10 px-2.5 py-1 text-xs font-medium text-hero-foreground">
                {data.isToday && <span className="home-live size-1.5 rounded-full bg-positive" aria-hidden />}
                {data.isToday ? 'Live today · IST' : formatDate(dateObj)}
              </span>
              <span className="text-xs text-hero-muted tabular-nums">{s.total} people</span>
            </div>

            <div className="flex items-center gap-4">
              <AttendanceRingGauge
                valueLabel={`${inPct}%`}
                subLabel={`${s.in}/${expected || s.total} in`}
                total={Math.max(s.total, 1)}
                ariaLabel={`${s.in} of ${expected || s.total} expected employees punched in (${inPct}%)`}
                segments={[
                  { label: 'In', value: s.in, strokeClass: 'stroke-[var(--crextio-accent)]' },
                  { label: 'Leave / OD', value: s.leave + s.onDuty, strokeClass: 'stroke-positive' },
                  { label: 'Absent / MP', value: s.absent + s.missedPunch, strokeClass: 'stroke-destructive' },
                  { label: 'Not in yet', value: s.notIn, strokeClass: 'stroke-hero-foreground/25' },
                  { label: 'Off', value: s.off, strokeClass: 'stroke-hero-foreground/10' },
                ]}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs text-hero-muted">Checked in</p>
                <p className="crextio-display text-hero-foreground">{s.in}</p>
                <p className="text-xs text-hero-muted tabular-nums">
                  {expected} scheduled · {s.off} off
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-hero-foreground/10 pt-3">
              {data.isToday && (
                <button
                  type="button"
                  onClick={() => onToggleState('AT_WORK')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    stateFilter === 'AT_WORK' ? 'crextio-accent-pill' : 'bg-hero-foreground/10 text-hero-foreground hover:bg-hero-foreground/20',
                  )}
                >
                  <span className="size-1.5 rounded-full bg-positive" aria-hidden />
                  <span className="tabular-nums">{s.atWork}</span> at work now
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleState('CORRECTED')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  stateFilter === 'CORRECTED' ? 'crextio-accent-pill' : 'bg-hero-foreground/10 text-hero-foreground hover:bg-hero-foreground/20',
                )}
              >
                <Pencil className="size-3" aria-hidden />
                <span className="tabular-nums">{s.corrected}</span> corrected
              </button>
            </div>
          </div>

          {/* Right Glass KPI Grid + Live Split Bar */}
          <div className="crextio-glass flex flex-col justify-between gap-4 p-4 sm:p-5 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-foreground">Daily attendance pulse</h2>
                <p className="text-xs text-muted-foreground">
                  {data.isToday
                    ? 'Click any card to filter the board · “Not in yet” is never counted absent'
                    : 'Click any card to inspect matching employees · Stored work-date results'}
                </p>
              </div>
              {stateFilter && (
                <button
                  type="button"
                  onClick={() => onToggleState(stateFilter)}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface-2/80"
                >
                  Show all ({s.total})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {kpis.map((k) => {
                const active = stateFilter === k.key
                return (
                  <button
                    key={k.key}
                    type="button"
                    aria-pressed={active}
                    data-interactive="true"
                    data-active={active}
                    onClick={() => onToggleState(k.key)}
                    className="crextio-glass-card flex flex-col justify-between gap-1.5 p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate font-medium">{k.label}</span>
                      <span className={cn('size-2 shrink-0 rounded-full', k.dot)} aria-hidden />
                    </span>
                    <span className="text-2xl leading-none font-medium tracking-tight text-foreground tabular-nums">{k.value}</span>
                  </button>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <div className="flex h-2.5 w-full gap-1 overflow-hidden rounded-full bg-surface-2" role="img" aria-label="Attendance distribution bar">
                {barParts.map((p) => (
                  <span key={p.label} className={cn('crextio-bar-fill h-full rounded-full', p.cls)} style={{ flex: `${p.value} 1 0%` }} />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {barParts.map((p) => (
                  <li key={p.label} className="inline-flex items-center gap-1.5">
                    <span className={cn('size-2 rounded-full', p.cls)} aria-hidden />
                    <span className="font-medium text-foreground tabular-nums">{p.value}</span> {p.label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Super Admin Company / Plant / Department Pulse */}
      <OrgPulseBreakdown
        mode="board"
        boardBreakdown={data.breakdown}
        selectedCompanyId={companyId}
        selectedPlantId={plantId}
        selectedDepartmentId={departmentId}
        onSelectCompany={onSelectCompany}
        onSelectPlant={onSelectPlant}
        onSelectDepartment={onSelectDepartment}
      />

      {/* Day Board Table */}
      <section className="crextio-glass crextio-enter overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Employee day board</h2>
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {data.total} {data.total === 1 ? 'person' : 'people'}
            </span>
          </div>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="size-3.5 text-warning-ink" aria-hidden />
            {canEdit ? 'Select any person to view month calendar or correct punches' : 'Select any person to open their month calendar'}
          </p>
        </div>

        {data.items.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState className="py-8" title="Nobody matches this view" hint="Clear the active status card or adjust your placement filters." />
          </div>
        ) : (
          <div className={cn('overflow-x-auto', board.isFetching && 'opacity-60 transition-opacity')}>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4 sm:pl-5">Employee</TableHead>
                  <TableHead className="hidden min-w-52 md:table-cell">Shift &amp; punch timeline</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Worked</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Late / Early</TableHead>
                  <TableHead className="pr-4 text-right sm:pr-5">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((i) => {
                  const shift = i.holiday ?? i.shift?.code
                  const atWork = data.isToday && i.planned === 'WORK' && !!i.inAt && !i.outAt
                  const mobileSummary = [
                    i.employeeCode,
                    shift,
                    i.inAt && `${i.inAt}–${i.outAt ?? (atWork ? 'active' : '—')}`,
                    i.workedMinutes > 0 && hours(i.workedMinutes),
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  return (
                    <TableRow
                      key={i.employeeCode}
                      className="group cursor-pointer transition-colors hover:bg-card/80"
                      onClick={() => onOpen(i.employeeCode)}
                    >
                      <TableCell className="w-full max-w-0 py-3 pl-4 sm:max-w-none sm:pl-5">
                        <div className="flex items-center gap-3">
                          <span
                            className={cn(
                              'grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold',
                              atWork ? 'bg-positive/15 text-positive-ink' : 'bg-surface-2 text-foreground',
                            )}
                          >
                            {initialsOf(i.name)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-foreground group-hover:underline">{i.name}</p>
                            <p className="hidden truncate text-xs text-muted-foreground sm:block">
                              {i.employeeCode} · {i.company}
                              {i.plant && ` · ${i.plant}`}
                              {i.department && ` · ${i.department}`}
                              {` · ${i.salesClassification}`}
                            </p>
                            <p className="truncate text-xs text-muted-foreground tabular-nums sm:hidden">{mobileSummary}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden py-3 md:table-cell">
                        <PunchTimelineBar
                          inAt={i.inAt}
                          outAt={i.outAt}
                          atWork={atWork}
                          lateMinutes={i.lateMinutes}
                          earlyMinutes={i.earlyMinutes}
                          shiftCode={shift}
                          shiftWindow={i.shiftWindow}
                        />
                      </TableCell>
                      <TableCell className="hidden py-3 text-right font-medium tabular-nums sm:table-cell">
                        {hours(i.workedMinutes)}
                      </TableCell>
                      <TableCell className="hidden py-3 text-right text-xs tabular-nums lg:table-cell">
                        {i.lateMinutes > 0 || i.earlyMinutes > 0 ? (
                          <div className="inline-flex flex-col items-end gap-0.5">
                            {i.lateMinutes > 0 && <span className="font-medium text-negative-ink">+{i.lateMinutes}m late</span>}
                            {i.earlyMinutes > 0 && <span className="text-warning-ink">-{i.earlyMinutes}m early</span>}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="py-3 pr-4 text-right sm:pr-5">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {i.correction && (
                            <Pill tone="info" className="hidden sm:inline-flex">
                              <Pencil className="size-3" aria-hidden /> Corrected
                            </Pill>
                          )}
                          <Pill tone={atWork ? 'positive' : BOARD_STATE[i.state].tone}>
                            {atWork ? 'At work' : BOARD_STATE[i.state].label}
                          </Pill>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <div className="border-t border-border/50 px-4 py-3 sm:px-5">
          <Pager page={page} pages={Math.ceil(data.total / PAGE_SIZE)} onPage={onPage} />
        </div>
      </section>
    </div>
  )
}

type MusterData = Awaited<ReturnType<typeof client.attendance.days.muster>>

function Muster({
  muster,
  range,
  page,
  onPage,
  onOpen,
}: {
  muster: { data?: MusterData; isPending: boolean; isFetching: boolean; error: unknown; refetch: () => Promise<unknown> }
  range: { from: Date; to: Date }
  onOpen: (code: string) => void
} & Paging) {
  const todayStr = toDateInput(todayDay())
  const cellTone = (code: string) => Object.values(STATUS).find((s) => s.short === code)?.cell ?? (code ? STATUS.LEAVE.cell : 'text-muted-foreground')

  if (muster.error) {
    return <CrextioErrorCard error={muster.error} onRetry={() => void muster.refetch()} title="Could not load the month muster" />
  }
  if (muster.isPending || !muster.data) {
    return (
      <section className="crextio-glass space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Month muster</h2><p className="text-xs text-muted-foreground">{formatDate(range.from)} – {formatDate(range.to)} · Totals before daily columns; scroll dates horizontally.</p></div>
        <MusterSkeleton
          days={Array.from({ length: Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000) + 1 }, (_, i) => new Date(range.from.getTime() + i * 86_400_000))}
          label="Loading the month muster"
        />
      </section>
    )
  }

  const data = muster.data
  return (
    <section className="crextio-glass crextio-enter space-y-3 overflow-hidden p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">Month muster</h2>
          <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
            {data.total} {data.total === 1 ? 'person' : 'people'}
          </span>
          {data.locked && (
            <Pill tone="neutral">
              <Lock className="size-3" aria-hidden /> Locked for payroll
            </Pill>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{formatDate(range.from)} – {formatDate(range.to)} · Totals before daily columns; scroll dates horizontally.</p>
      </div>

      {data.rows.length === 0 ? (
        <EmptyState className="py-8" title="Nobody to show" hint="Nobody matches the active filters in this cycle." />
      ) : (
        <div className={cn('overflow-x-auto rounded-2xl border border-border/80 bg-card/80', muster.isFetching && 'opacity-60 transition-opacity')}>
          <table className="w-full border-collapse text-xs">
            <thead className="bg-surface-2/80 text-muted-foreground">
              <tr>
                <th className="sticky left-0 z-10 min-w-36 bg-surface-2 px-3 py-2 text-left font-semibold text-foreground sm:min-w-48">Employee</th>
                {MUSTER_TOTALS.map((h) => (
                  <th key={h} className="hidden sm:table-cell bg-surface-2/60 px-2 py-2 text-center font-semibold text-foreground">
                    {h}
                  </th>
                ))}
                {data.days.map((d) => {
                  const isToday = toDateInput(d) === todayStr
                  const isWeekend = [0, 6].includes(d.getUTCDay())
                  return (
                    <th
                      key={d.toISOString()}
                      className={cn(
                        'w-7 px-0.5 py-2 text-center font-medium tabular-nums',
                        isWeekend && 'bg-surface-2/90',
                        isToday && 'bg-[var(--crextio-accent)]/30 font-semibold text-foreground',
                      )}
                    >
                      {d.getUTCDate()}
                    </th>
                  )
                })}

              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.rows.map((r) => (
                <tr key={r.employeeCode} className="group hover:bg-surface-2/50">
                  <td className="sticky left-0 z-10 bg-card/95 px-3 py-1.5 backdrop-blur-xs">
                    <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => onOpen(r.employeeCode)}>
                      <span className="hidden size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold sm:grid">
                        {initialsOf(r.name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground group-hover:underline">{r.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {r.employeeCode}
                          {r.department ? ` · ${r.department}` : ''}
                        </span>
                      </span>
                    </button>
                    <span className="mt-1 block max-w-40 whitespace-normal text-xs tabular-nums sm:hidden">P {r.totals.present} · HD {r.totals.halfDay} · A {r.totals.absent} · MP {r.totals.missedPunch} · L {r.totals.leave} · OD {r.totals.onDuty} · Late {r.totals.late}</span>
                  </td>
                  <td className="hidden sm:table-cell px-2 text-center font-medium tabular-nums">{r.totals.present}</td>
                  <td className="hidden sm:table-cell px-2 text-center tabular-nums">{r.totals.halfDay}</td>
                  <td className={cn('hidden sm:table-cell px-2 text-center tabular-nums', r.totals.absent > 0 && 'font-semibold text-negative-ink')}>{r.totals.absent}</td>
                  <td className={cn('hidden sm:table-cell px-2 text-center tabular-nums', r.totals.missedPunch > 0 && 'font-semibold text-warning-ink')}>{r.totals.missedPunch}</td>
                  <td className="hidden sm:table-cell px-2 text-center tabular-nums">{r.totals.leave}</td>
                  <td className="hidden sm:table-cell px-2 text-center tabular-nums">{r.totals.onDuty}</td>
                  <td className={cn('hidden sm:table-cell px-2 text-center tabular-nums', r.totals.late > 0 && 'font-semibold text-warning-ink')}>{r.totals.late}</td>
                  {r.cells.map((c, i) => (
                    <td key={i} className="px-0.5 py-1 text-center">
                      {c.code ? (
                        <span
                          style={c.first && c.second && c.first !== c.second ? { background: splitFill(statusOfCode(c.first), statusOfCode(c.second)) } : undefined}
                          className={cn(
                            'inline-block min-w-6 rounded-md px-0.5 py-0.5 font-semibold whitespace-nowrap',
                            c.first && c.second && c.first !== c.second ? 'text-foreground' : cellTone(c.first || c.code),
                            c.late && 'ring-1 ring-negative-ink/60',
                            c.corrected && 'underline',
                          )}
                          title={[c.late && 'late', c.corrected && 'corrected by HR'].filter(Boolean).join(', ') || undefined}
                        >
                          {c.code}
                        </span>
                      ) : c.unsettled ? (
                        <span
                          className="u-hatch inline-block min-w-6 rounded-md bg-surface-2/80 px-0.5 py-0.5 font-semibold whitespace-nowrap text-muted-foreground ring-1 ring-border/80 ring-inset"
                          title="Past working day not settled yet"
                        >
                          NS
                        </span>
                      ) : null}
                    </td>
                  ))}

                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pager page={page} pages={Math.ceil(data.total / PAGE_SIZE)} onPage={onPage} />

      <ul className="flex flex-wrap gap-x-3 gap-y-1.5 border-t border-border/50 pt-3 text-xs text-foreground/75">
        {Object.values(STATUS)
          .filter((st) => st.short !== 'HD')
          .map((st) => (
            <li key={st.short} className="flex items-center gap-1.5">
              <span className={cn('min-w-6 rounded-md px-1 py-0.5 text-center font-semibold', st.cell)}>{st.short}</span>
              {st.label}
            </li>
          ))}
        <li className="flex items-center gap-1.5">
          <span className="rounded-md px-1 py-0.5 text-center font-semibold text-foreground" style={{ background: splitFill('PRESENT', 'ABSENT') }}>
            P/A
          </span>
          First half / second half
        </li>
        <li className="flex items-center gap-1.5">
          <span className="rounded-md px-1 py-0.5 text-center font-semibold text-foreground" style={{ background: splitFill('PRESENT', 'WEEKLY_OFF') }}>
            P/WO
          </span>
          Half day + half off
        </li>
        <li className="flex items-center gap-1.5">
          <span className="u-hatch min-w-6 rounded-md bg-surface-2/80 px-1 py-0.5 text-center font-semibold text-muted-foreground ring-1 ring-border/80 ring-inset">
            NS
          </span>
          Not settled yet
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-4 rounded-md ring-1 ring-negative-ink/60 ring-inset" />
          Late
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="font-semibold underline">P</span>
          Corrected by HR
        </li>
      </ul>
    </section>
  )
}

// One person's month in a drawer; HR (Attendance: Edit) corrects a day from its details
export function PersonMonth({ employeeCode, canEdit, onClose }: { employeeCode: string; canEdit: boolean; onClose: () => void }) {
  const now = todayDay()
  const [ym, setYm] = useState(useAttendanceMonth())
  const month = useQuery({ ...orpc.attendance.days.employeeMonth.queryOptions({ input: { employeeCode, ...ym } }), placeholderData: keepPreviousData })
  // the attendance month's days before it answers (the picker's line and the skeleton)
  const range = cycleRange(ym.year, ym.month, useCycleStartDay())
  // a day correction typed and not saved - closing asks first
  const [unsaved, setUnsaved] = useState(false)
  return (
    <FormDrawer
      onClose={onClose}
      dirty={unsaved}
      width={760}
      title={month.data ? month.data.employee.name : employeeCode}
      description={month.data ? [month.data.employee.employeeCode, month.data.employee.designation, month.data.employee.department].filter(Boolean).join(' · ') : undefined}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MonthPicker year={ym.year} month={ym.month} onChange={(year, month) => setYm({ year, month })} range={month.data ?? range} locked={month.data?.locked} />
          <ExportButton disabled={!month.data || month.isFetching} load={() => client.attendance.days.exportMonth({ employeeCode, ...ym })} />
        </div>
        <FormError error={month.error} />
        {month.isPending && <MonthSkeleton year={ym.year} month={ym.month} range={range} label="Loading the month" />}
        {month.data && (
          <>
            <MonthTotals totals={month.data.totals} />
            <MonthCalendar data={month.data} actions={(day) => (canEdit && month.data.canCorrect && !month.data.locked && day.date <= now ? <CorrectDay key={day.date.toISOString()} employeeCode={employeeCode} day={day} onDirty={setUnsaved} /> : null)} />
          </>
        )}
      </div>
    </FormDrawer>
  )
}

// HR sets a half or both with a reason (or removes the correction); a half left on "as the punches" keeps following them
// (2026-11-22, was one status for the day)
function CorrectDay({ employeeCode, day, onDirty }: { employeeCode: string; day: MonthDay; onDirty: (dirty: boolean) => void }) {
  const queryClient = useQueryClient()
  const saved = { first: (day.correction?.firstHalf ?? '') as HalfStatus | '', second: (day.correction?.secondHalf ?? '') as HalfStatus | '' }
  const [first, setFirst] = useState<HalfStatus | ''>(saved.first)
  const [second, setSecond] = useState<HalfStatus | ''>(saved.second)
  const [reason, setReason] = useState('')
  // a reason typed or a half changed, not yet saved (tells the drawer; cleared when this day closes)
  const dirty = !!reason.trim() || first !== saved.first || second !== saved.second
  useEffect(() => onDirty(dirty), [dirty, onDirty])
  useEffect(() => () => onDirty(false), [onDirty])
  // after a save the form matches the day again: the reason is cleared, the halves are the ones now saved
  const done = (f: HalfStatus | '', s: HalfStatus | '') => {
    setReason('')
    setFirst(f)
    setSecond(s)
    void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() })
  }
  const correct = useMutation(orpc.attendance.days.correct.mutationOptions({ onSuccess: (_data, input) => done(input.firstHalf ?? '', input.secondHalf ?? '') }))
  const remove = useMutation(orpc.attendance.days.removeCorrection.mutationOptions({ onSuccess: () => done('', '') }))
  const halfSelect = (label: string, value: HalfStatus | '', set: (v: HalfStatus | '') => void) => (
    <NativeSelect className="[&_select]:h-9 [&_select]:rounded-xl" aria-label={label} value={value} onChange={(e) => set(e.target.value as HalfStatus | '')}>
      <NativeSelectOption value="">{label}: as the punches</NativeSelectOption>
      {HALF_STATUSES.map((s) => (
        <NativeSelectOption key={s} value={s}>
          {label}: {STATUS[s].label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
  return (
    // a light card inside the dark day panel: its own text colour, or the heading, dropdowns and buttons inherit the
    // panel's light text and vanish
    <div className="space-y-2 surface-card p-3 text-card-foreground">
      <p className="text-xs font-medium">Correct this day (HR)</p>
      <div className="flex flex-wrap items-center gap-2">
        {halfSelect('First half', first, setFirst)}
        {halfSelect('Second half', second, setSecond)}
        <Input className="h-9 min-w-48 flex-1 rounded-xl" placeholder="Reason, e.g. card not read at exit" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button
          size="sm"
          variant="gold"
          disabled={(!first && !second) || reason.trim().length < 3 || correct.isPending}
          // both halves as the form shows them: "as the punches" (null) clears that half's correction
          onClick={() => correct.mutate({ employeeCode, date: day.date, firstHalf: first || null, secondHalf: second || null, reason })}
        >
          Save
        </Button>
        {day.correction && (
          <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate({ employeeCode, date: day.date })}>
            Remove correction
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Kept in the change history with your name. {formatDate(day.date)}</p>
      <FormError error={correct.error ?? remove.error} />
    </div>
  )
}
