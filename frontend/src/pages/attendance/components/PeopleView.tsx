import { ExportButton } from '@/components/ExportButton'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, ChevronLeft, ChevronRight, Lock, Pencil, RotateCcw, Search, RefreshCw, SlidersHorizontal, X } from 'lucide-react'
import { useDeferredValue, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { usePortal } from '@/hooks/usePortal'
import { EmptyState } from '@/components/EmptyState'
import { FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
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
import { OrgPulseBreakdown, PunchTimelineBar } from './CrextioAttendanceCharts'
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
  IN: { label: 'Checked in', dot: 'bg-positive' },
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

// A day from the 26th onward belongs to the following cycle when payroll starts on the 26th.
function cycleFor(date: Date, start: number) {
  const offset = start > 1 && date.getUTCDate() >= start ? 1 : 0
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1))
  return { year: end.getUTCFullYear(), month: end.getUTCMonth() + 1 }
}

export function PeopleView({ scope, canEdit }: { scope: Scope; canEdit: boolean }) {
  const [params, setParams] = useSearchParams()
  const { to } = usePortal()
  const [view, setView] = useState<'board' | 'muster'>(() => params.get('display') === 'muster' ? 'muster' : 'board')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [salesGroup, setSalesGroup] = useState<Filter['salesGroup']>(undefined)
  const [companyId, setCompanyId] = useState<number | undefined>(() => { const value = Number(params.get('company')); return Number.isSafeInteger(value) && value > 0 ? value : undefined })
  const [plantId, setPlantId] = useState<number | undefined>(undefined)
  const [departmentId, setDepartmentId] = useState<number | undefined>(undefined)
  const reach: Reach = params.get('reach') === 'direct' ? 'DIRECT' : 'TEAM'
  const [person, setPerson] = useState<{code: string; day?: Date} | null>(null)
  const [expanded, setExpanded] = useState(false)
  const placementCount = [companyId, plantId, departmentId, salesGroup].filter(Boolean).length
  const [date, setDate] = useState(() => {
    const raw = params.get('date') ?? ''
    const parsed = /^20\d{2}-\d{2}-\d{2}$/.test(raw) ? fromDateInput(raw) : undefined
    return parsed && Number.isFinite(parsed.getTime()) && parsed <= todayDay() && toDateInput(parsed) === raw ? raw : toDateInput(todayDay())
  })
  const [stateFilter, setStateFilter] = useState<BoardStateFilter | undefined>(() => {
    const state = params.get('state')
    if (date !== toDateInput(todayDay()) && (state === 'AT_WORK' || state === 'NOT_IN')) return undefined
    return state && Object.hasOwn(STATE_FILTER_META, state) ? state as BoardStateFilter : undefined
  })
  const cycleStartDay = useCycleStartDay()
  const currentMonth = useAttendanceMonth()
  const defaultMonth = date === toDateInput(todayDay()) ? currentMonth : cycleFor(fromDateInput(date)!, cycleStartDay)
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
  const [cycleDate, setCycleDate] = useState(date)
  const changeDate = (next: string) => {
    if (!next || next > todayStr || next < '2000-01-01') return
    if (next !== todayStr && (stateFilter === 'AT_WORK' || stateFilter === 'NOT_IN')) setStateFilter(undefined)
    setDate(next)
  }
  const moveDay = (step: number) => changeDate(toDateInput(new Date(fromDateInput(date)!.getTime() + step * 86_400_000)))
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
  const musterRange = cycleRange(ym.year, ym.month, cycleStartDay)
  const exceptions = new URLSearchParams({
    scope, mode: 'EXCEPTIONS',
    from: view === 'board' ? date : toDateInput(musterRange.from),
    to: view === 'board' ? date : toDateInput(musterRange.to),
  })
  if (companyId) exceptions.set('company', String(companyId))
  if (departmentId) exceptions.set('department', String(departmentId))
  if (plantId) exceptions.set('plant', String(plantId))
  if (salesGroup) exceptions.set('sales', salesGroup)
  if (search.trim()) exceptions.set('search', search.trim())
  if (view === 'board' && stateFilter && ['LATE', 'ABSENT', 'MISSED_PUNCH'].includes(stateFilter)) {
    exceptions.set('exception', stateFilter)
  }

  return (
    <div className="attendance-desk space-y-3">
      <section className="crextio-glass p-3 sm:p-4">
        <div className="attendance-toolbar flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Attendance view"
              value={view}
              onChange={(v) => {
                if (v === 'muster' && cycleDate !== date) {
                  setYm(cycleFor(fromDateInput(date)!, cycleStartDay))
                  setCycleDate(date)
                }
                setView(v)
              }}
              options={[
                { value: 'board', label: 'Day board' },
                { value: 'muster', label: 'Month muster' },
              ]}
            />
            {scope === 'TEAM' && (
              <SegmentedControl
                label="Whose attendance"
                value={reach}
                onChange={(v) => {
                  const next = new URLSearchParams(params)
                  if (v === 'DIRECT') next.set('reach', 'direct')
                  else next.delete('reach')
                  setParams(next, { replace: true, preventScrollReset: true })
                }}
                options={REACH.map(([value, label]) => ({ value, label }))}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === 'board' ? (
              <div className="inline-flex items-center gap-1 rounded-full bg-surface-2/80 p-1">
                <Button variant="ghost" size="icon-sm" className="rounded-full" disabled={date <= "2000-01-01"} aria-label="Previous day" onClick={() => moveDay(-1)}>
                  <ChevronLeft className="size-4" />
                </Button>
                <div className="relative flex items-center">
                  <Calendar className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" aria-hidden />
                  <Input
                    type="date"
                    aria-label="Day"
                    className="h-7 w-36 rounded-full border-transparent bg-card pr-2 pl-7 text-xs font-medium shadow-xs"
                    value={date}
                    min="2000-01-01" max={todayStr} onChange={(e) => changeDate(e.target.value)}
                  />
                </div>
                <Button variant="ghost" size="icon-sm" className="rounded-full" disabled={date >= todayStr} aria-label="Next day" onClick={() => moveDay(1)}>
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
                range={musterRange}
                locked={!musterQuery.isPlaceholderData && musterQuery.data?.locked}
              />
            )}
            <Button variant="ghost" size="icon-sm" aria-label="Refresh attendance" title="Refresh attendance"
              disabled={view === 'board' ? boardQuery.isFetching : musterQuery.isFetching}
              onClick={() => void (view === 'board' ? boardQuery : musterQuery).refetch()}>
              <RefreshCw className={cn('size-4', (view === 'board' ? boardQuery.isFetching : musterQuery.isFetching) && 'animate-spin')} />
            </Button>
            <ExportButton className="board-export"
              disabled={search !== deferredSearch || (
                view === 'board'
                  ? !boardQuery.data?.items.length || boardQuery.isFetching
                  : !musterQuery.data?.rows.length || musterQuery.isFetching
              )}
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

          {view === 'board' && (
            <NativeSelect aria-label="Attendance status" value={stateFilter ?? ''} onChange={e => setStateFilter(e.target.value as BoardStateFilter || undefined)}>
              <NativeSelectOption value="">All statuses</NativeSelectOption>
              {Object.entries(STATE_FILTER_META).map(([key, meta]) =>
                (date === todayStr || !['AT_WORK', 'NOT_IN'].includes(key)) && <NativeSelectOption key={key} value={key}>{meta.label}</NativeSelectOption>)}
            </NativeSelect>
          )}
          <Button className="placement-toggle" variant="secondary" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <SlidersHorizontal /> Filters {placementCount || ''}
          </Button>
          <div className="attendance-placement" data-expanded={expanded}>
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

          </div>
          {scope === 'ALL' && (
            <Link className="ml-auto rounded-full px-2 py-2 text-xs font-medium underline underline-offset-4 hover:bg-surface-2"
              to={`${to('/attendance-reports')}?${exceptions}`}>
              {exceptions.has('exception') && stateFilter ? STATE_FILTER_META[stateFilter].label + ' report' : 'Exception report'}
            </Link>
          )}
          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters} className="h-8 rounded-full text-xs">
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
          onOpen={code => setPerson({code, day: fromDateInput(date)})}
          canEdit={canEdit}
        />
      ) : (
        <Muster
          muster={musterQuery}
          range={musterRange}
          page={page}
          onPage={setPage}
          onOpen={(code, day) => setPerson({code, day})}
        />
      )}

      {person && <PersonMonth employeeCode={person.code} initialDay={person.day} initialMonth={person.day ? cycleFor(person.day, cycleStartDay) : ym} canEdit={canEdit} onClose={() => setPerson(null)} />}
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
  board: { data?: BoardData; isPlaceholderData: boolean; isPending: boolean; isFetching: boolean; error: unknown; refetch: () => Promise<unknown> }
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
  if (board.isPlaceholderData || board.isPending || !board.data) {
    return <DayBoardSkeleton label="Loading the day board" />
  }

  const data = board.data
  const s = data.summary
  const metrics: [BoardStateFilter, number][] = [
    ['MISSED_PUNCH', s.missedPunch], ['ABSENT', s.absent], ['LATE', s.late],
    data.isToday ? ['NOT_IN', s.notIn] : ['HALF_DAY', s.halfDay],
    ['LEAVE', s.leave], ['ON_DUTY', s.onDuty], ['OFF', s.off], ['CORRECTED', s.corrected],
  ]
  return (
    <div className="space-y-3">
      <section className="daily-summary" aria-label="Filter employees by status">
        <div className="daily-count">
          <button type="button" aria-pressed={stateFilter === 'IN'} onClick={() => onToggleState('IN')}>
            <span>Checked in · {data.isToday ? 'Today' : formatDate(fromDateInput(date))}</span>
            <strong>{s.in.toLocaleString('en-IN')}</strong>
            <span>of {s.total.toLocaleString('en-IN')} people</span>
          </button>
          {data.isToday && <button type="button" aria-pressed={stateFilter === 'AT_WORK'} onClick={() => onToggleState('AT_WORK')}>{s.atWork} at work now</button>}
        </div>
        <div className="daily-metrics">
          {metrics.map(([key, count]) => (
            <button type="button" key={key} aria-pressed={stateFilter === key} onClick={() => onToggleState(key)}>
              <span><i aria-hidden className={STATE_FILTER_META[key].dot} />{key === 'OFF' ? 'Off / holiday' : STATE_FILTER_META[key].label}</span>
              <strong>{count.toLocaleString('en-IN')}</strong>
            </button>
          ))}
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
            <h2 className="text-sm font-semibold text-foreground">{stateFilter ? STATE_FILTER_META[stateFilter].label : 'Employees'}</h2>
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {data.total} {data.total === 1 ? 'person' : 'people'}
            </span>
          </div>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            {canEdit ? 'Open a name to review or correct the selected day' : 'Open a name to review the selected day'}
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
                  const atWork = i.state !== 'MISSED_PUNCH' && i.state !== 'ABSENT' && data.isToday && i.planned === 'WORK' && !!i.inAt && !i.outAt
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
                            <button type="button" onClick={e => { e.stopPropagation(); onOpen(i.employeeCode) }} className="block max-w-full text-left font-medium whitespace-normal text-foreground group-hover:underline">{i.name}</button>
                            <p className="hidden truncate text-xs text-muted-foreground md:block">
                              {i.employeeCode} · {i.company}
                              {i.plant && ` · ${i.plant}`}
                              {i.department && ` · ${i.department}`}
                              {` · ${i.salesClassification}`}
                            </p>
                            <p className="text-xs whitespace-normal text-muted-foreground tabular-nums md:hidden">{mobileSummary}</p>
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
  muster: { data?: MusterData; isPlaceholderData: boolean; isPending: boolean; isFetching: boolean; error: unknown; refetch: () => Promise<unknown> }
  range: { from: Date; to: Date }
  onOpen: (code: string, date?: Date) => void
} & Paging) {
  const todayStr = toDateInput(todayDay())
  const cellTone = (code: string) => Object.values(STATUS).find((s) => s.short === code)?.cell ?? (code ? STATUS.LEAVE.cell : 'text-muted-foreground')

  if (muster.error) {
    return <CrextioErrorCard error={muster.error} onRetry={() => void muster.refetch()} title="Could not load the month muster" />
  }
  if (muster.isPlaceholderData || muster.isPending || !muster.data) {
    return (
      <section className="crextio-glass space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Month muster</h2><p className="text-xs text-muted-foreground">{formatDate(range.from)} – {formatDate(range.to)} · Select a day to review it. Scroll across for later dates.</p></div>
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
        <p className="text-xs text-muted-foreground">{formatDate(range.from)} – {formatDate(range.to)} · Select a day to review it. Scroll across for later dates.</p>
      </div>

      {data.rows.length === 0 ? (
        <EmptyState className="py-8" title="Nobody to show" hint="Nobody matches the active filters in this cycle." />
      ) : (
        <div className={cn('max-h-[68vh] overflow-auto rounded-2xl border border-border/80 bg-card/80', muster.isFetching && 'opacity-60 transition-opacity')}>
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
                      {(c.code || c.unsettled) && <button type="button"
                        aria-label={`${r.name}, ${formatDate(data.days[i])}, ${c.code || 'Not settled'}`}
                        className="min-h-8 hover:underline" onClick={() => onOpen(r.employeeCode, data.days[i])}>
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
                      </button>}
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
export function PersonMonth({ employeeCode, initialDay, initialMonth, canEdit, onClose }: { initialDay?: Date; initialMonth?: {year:number;month:number}; employeeCode: string; canEdit: boolean; onClose: () => void }) {
  const now = todayDay()
  const current = useAttendanceMonth()
  const [ym, setYm] = useState(initialMonth ?? current)
  const month = useQuery({ ...orpc.attendance.days.employeeMonth.queryOptions({ input: { employeeCode, ...ym } }) })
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
            <MonthCalendar initialDay={initialDay} data={month.data} actions={(day) => (canEdit && month.data.canCorrect && !month.data.locked && day.date <= now ? <CorrectDay key={day.date.toISOString()} employeeCode={employeeCode} day={day} onDirty={setUnsaved} /> : null)} />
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
    <label className="min-w-0 space-y-1">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <NativeSelect className="w-full [&_select]:h-9 [&_select]:rounded-xl" value={value} onChange={(e) => set(e.target.value as HalfStatus | '')}>
        <NativeSelectOption value="">As the punches</NativeSelectOption>
        {HALF_STATUSES.map((s) => (
          <NativeSelectOption key={s} value={s}>
            {STATUS[s].label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
  return (
    // a block of the dark day panel, like its shift and punches blocks (the user, 2026-12-17: the light card it was drew
    // as a muddy grey box on the dark panel). `dark` gives its dropdowns, field and buttons the dark theme's own colours.
    <div className="dark space-y-3 rounded-xl bg-hero-foreground/5 p-3 text-foreground">
      <div className="flex items-center gap-1">
        <p className="text-sm font-medium">Correct this day</p>
        <InfoTip dark label="About a correction">
          Set a half to what it should be; a half left on "As the punches" keeps following them. The correction is kept in
          the change history with your name and the reason.
        </InfoTip>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {halfSelect('First half', first, setFirst)}
        {halfSelect('Second half', second, setSecond)}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input className="h-9 min-w-48 flex-1 rounded-xl" aria-label="Reason" placeholder="Reason, e.g. card not read at exit" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button
          variant="gold"
          className="h-9 px-4"
          disabled={(!first && !second) || reason.trim().length < 3 || correct.isPending}
          // both halves as the form shows them: "as the punches" (null) clears that half's correction
          onClick={() => correct.mutate({ employeeCode, date: day.date, firstHalf: first || null, secondHalf: second || null, reason })}
        >
          {correct.isPending ? 'Saving…' : 'Save'}
        </Button>
        {day.correction && (
          <Button variant="ghost" className="h-9" disabled={remove.isPending} onClick={() => remove.mutate({ employeeCode, date: day.date })}>
            Remove correction
          </Button>
        )}
      </div>
      <FormError error={correct.error ?? remove.error} />
    </div>
  )
}
