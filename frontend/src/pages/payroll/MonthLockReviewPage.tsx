import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Lock, LockOpen, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link, useParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { ReasonDialog } from '@/components/ReasonDialog'
import { LockReadinessSkeleton, MonthSessionsSkeleton, ReviewTableSkeleton } from '@/components/skeletons/payroll/LockReviewSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage } from '@/lib/utils'
import { cycleRange } from '@/pages/attendance/components/labels'
import { LockMonthDialog } from './components/LockMonthDialog'
import { LockReadiness, MonthSessions, ReviewKey, ReviewTable } from './components/LockReview'
import { LockReviewFilters, type MoreFilters } from './components/LockReviewFilters'
import { MONTH_MARK, type MonthMark, REVIEW_HINT, REVIEW_TABLE_TITLE, reviewState } from './components/payroll-labels'

type ReviewInput = Parameters<typeof client.attendance.locks.review>[0]
const PAGE_SIZE = 50
const NO_MORE: MoreFilters = { costCenter: '', misCompany: '', misPlant: '', misDepartment: '', workLocation: '', designation: '', grade: '', employmentType: '', workforce: '', sales: '' }
// a chosen id as the API's one-item list
const ids = (value: string) => (value ? [Number(value)] : undefined)
// fixed widths on a laptop, so the row does not jump when long plant / department names arrive
const SELECT = 'w-[calc(50%-0.25rem)] sm:w-auto lg:w-40 [&_select]:h-9 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card [&_select]:text-xs [&_select]:shadow-xs'

// "2026-12" -> December 2026's attendance month, or null
function monthOf(param: string | undefined) {
  const match = /^(\d{4})-(\d{2})$/.exec(param ?? '')
  const year = Number(match?.[1]), month = Number(match?.[2])
  return match && year >= 2000 && year <= 2100 && month >= 1 && month <= 12 ? { year, month } : null
}

// The month's review before locking (`/manage/payroll/lock/<yyyy-mm>`, the user 2026-12-18 - "locking a month is very
// easy and very little data is shown"): the month's state and what is still open (dark card), its sessions by status and
// how many people have each mark (choosing one lists only them), then everyone's month with every filter - one row a
// person, each day's two sessions side by side. Lock is the page's last step (its dialog reads the checks afresh); a
// locked month opens again with a reason. Payroll month lock over every company sees everyone here - attendance only
// (the user chose it: no Attendance View needed).
export function MonthLockReviewPage() {
  const ym = monthOf(useParams().month)
  const { ready, coversGroup } = useAccess()
  const sees = ready && coversGroup('PAYROLL_MONTH_LOCK', 'READ')
  const canLock = ready && coversGroup('PAYROLL_MONTH_LOCK')
  const queryClient = useQueryClient()
  const name = ym ? new Date(Date.UTC(ym.year, ym.month - 1, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : ''

  const [search, setSearch] = useState('')
  const typed = useDeferredValue(search)
  const [companyId, setCompanyId] = useState<number>()
  const [plantId, setPlantId] = useState<number>()
  const [departmentId, setDepartmentId] = useState<number>()
  const [onlyWith, setOnlyWith] = useState<MonthMark>()
  // the extra filters, behind the Filters button (the user, 2026-12-18: the filters on one line)
  const [more, setMore] = useState(NO_MORE)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreCount = Object.values(more).filter(Boolean).length
  const filter = {
    search: typed.trim() || undefined,
    companyIds: companyId ? [companyId] : undefined,
    plantIds: plantId ? [plantId] : undefined,
    departmentIds: departmentId ? [departmentId] : undefined,
    onlyWith,
    costCenterIds: ids(more.costCenter),
    misCompanyIds: ids(more.misCompany),
    misPlantIds: ids(more.misPlant),
    misDepartmentIds: ids(more.misDepartment),
    workLocationIds: ids(more.workLocation),
    designationIds: ids(more.designation),
    gradeIds: ids(more.grade),
    employmentTypes: more.employmentType ? [more.employmentType as NonNullable<ReviewInput['employmentTypes']>[number]] : undefined,
    workforceCategories: more.workforce ? [more.workforce as NonNullable<ReviewInput['workforceCategories']>[number]] : undefined,
    salesGroup: (more.sales || undefined) as ReviewInput['salesGroup'],
  }
  // the page goes back to the first when a filter changes
  const key = JSON.stringify(filter)
  const [paging, setPaging] = useState({ key, page: 1 })
  const page = paging.key === key ? paging.page : 1
  const filtered = Object.values(filter).some(Boolean) || search !== ''
  const reset = () => (setSearch(''), setCompanyId(undefined), setPlantId(undefined), setDepartmentId(undefined), setOnlyWith(undefined), setMore(NO_MORE))

  const month = ym ?? { year: 2000, month: 1 }
  const checklist = useQuery({ ...orpc.attendance.locks.checklist.queryOptions({ input: { ...month, withSummary: true } }), enabled: sees && !!ym })
  const review = useQuery({ ...orpc.attendance.locks.review.queryOptions({ input: { ...month, ...filter, page, pageSize: PAGE_SIZE } }), enabled: sees && !!ym, placeholderData: keepPreviousData })
  // the month's days for the table's skeleton, from the attendance month's start day
  const startDay = useQuery(orpc.attendance.overview.queryOptions()).data?.cycleStartDay
  const range = ym && startDay ? cycleRange(ym.year, ym.month, startDay) : null
  const days = range ? Array.from({ length: Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000) + 1 }, (_, i) => new Date(range.from.getTime() + i * 86_400_000)) : null

  const [locking, setLocking] = useState(false)
  const [opening, setOpening] = useState(false)
  // a lock changes attendance and what payroll may work out
  const refresh = () => void Promise.all([queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }), queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })])
  const unlock = useMutation(orpc.attendance.locks.unlock.mutationOptions({ onSuccess: () => (refresh(), setOpening(false)) }))
  const c = checklist.data
  const options = review.data?.options
  const plants = options?.plants.filter((p) => !companyId || p.companyId === companyId) ?? []

  if (!ym) {
    return (
      <div className="home-dashboard space-y-4">
        <BackLink />
        <EmptyState title="No such attendance month" hint="Open a month from Payroll › Attendance lock." />
      </div>
    )
  }
  return (
    <div className="home-dashboard space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <BackLink />
          <h1 className="page-title flex items-center gap-2">
            {name} attendance
            <InfoTip label="About this review">{REVIEW_HINT}</InfoTip>
          </h1>
        </div>
        {sees && (
          <div className="flex flex-wrap items-center gap-2">
            <ExportButton disabled={!review.data || review.isFetching || search !== typed} load={() => client.attendance.locks.exportReview({ ...ym, ...filter })} />
            {canLock && c?.locked && (
              <Button variant="secondary" className="h-10 rounded-full bg-card px-4 shadow-card hover:bg-surface-2" onClick={() => setOpening(true)}>
                <LockOpen aria-hidden /> Open again
              </Button>
            )}
            {/* the page's one gold: the step it leads to - off until the month may be locked (the card says why) */}
            {canLock && !c?.locked && (
              <Button variant="gold" className="h-10 rounded-full px-4" disabled={!c || !reviewState(c).ready} onClick={() => setLocking(true)}>
                <Lock aria-hidden /> Lock {name}
              </Button>
            )}
          </div>
        )}
      </header>
      {ready && !sees && <p className="text-sm text-muted-foreground">One lock covers every company - it needs Payroll month lock for all companies.</p>}
      <FormError error={checklist.error ?? unlock.error} />
      {(sees || !ready) && (
        <div className="grid gap-4 lg:grid-cols-12">
          {c?.summary ? <LockReadiness checklist={c} summary={c.summary} className="lg:col-span-5" /> : !checklist.error && <LockReadinessSkeleton className="lg:col-span-5" />}
          {c?.summary ? <MonthSessions summary={c.summary} onlyWith={onlyWith} onOnlyWith={setOnlyWith} className="lg:col-span-7" /> : !checklist.error && <MonthSessionsSkeleton className="lg:col-span-7" />}
        </div>
      )}
      {(sees || !ready) && (
        // no heading of its own (the user, 2026-12-18: the page's title says it) - the filters, then the table
        <section aria-label={REVIEW_TABLE_TITLE} className="home-panel min-w-0 overflow-hidden p-0">
          <div className="space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64 lg:w-56">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label="Name or employee code" className="h-9 rounded-full border-transparent bg-card pr-8 pl-8 text-xs shadow-xs" placeholder="Search name or code…" value={search} onChange={(e) => setSearch(e.target.value)} />
                {search && (
                  <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground">
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <NativeSelect className={SELECT} aria-label="Company" value={companyId ? String(companyId) : ''} onChange={(e) => { const next = e.target.value ? Number(e.target.value) : undefined; setCompanyId(next); if (plantId && next && options?.plants.find((p) => p.id === plantId)?.companyId !== next) setPlantId(undefined) }}>
                <NativeSelectOption value="">Every company</NativeSelectOption>
                {options?.companies.map((o) => <NativeSelectOption key={o.id} value={String(o.id)}>{o.name}</NativeSelectOption>)}
              </NativeSelect>
              <NativeSelect className={SELECT} aria-label="Plant" value={plantId ? String(plantId) : ''} onChange={(e) => setPlantId(e.target.value ? Number(e.target.value) : undefined)}>
                <NativeSelectOption value="">Every plant</NativeSelectOption>
                {plants.map((o) => <NativeSelectOption key={o.id} value={String(o.id)}>{o.name}</NativeSelectOption>)}
              </NativeSelect>
              <NativeSelect className={SELECT} aria-label="Department" value={departmentId ? String(departmentId) : ''} onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : undefined)}>
                <NativeSelectOption value="">Every department</NativeSelectOption>
                {options?.departments.map((o) => <NativeSelectOption key={o.id} value={String(o.id)}>{o.name}</NativeSelectOption>)}
              </NativeSelect>
              <NativeSelect className={SELECT} aria-label="Only people with" value={onlyWith ?? ''} onChange={(e) => setOnlyWith((e.target.value || undefined) as MonthMark | undefined)}>
                <NativeSelectOption value="">Anyone</NativeSelectOption>
                {Object.entries(MONTH_MARK).map(([value, label]) => <NativeSelectOption key={value} value={value}>With: {label}</NativeSelectOption>)}
              </NativeSelect>
              <Button type="button" variant="secondary" className="h-9 rounded-full bg-card px-3.5 text-xs shadow-xs hover:bg-surface-2" aria-expanded={moreOpen} aria-controls="lock-review-more" onClick={() => setMoreOpen((open) => !open)}>
                <SlidersHorizontal aria-hidden /> Filters
                {moreCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-hero text-xs text-hero-foreground tabular-nums">{moreCount}</span>}
              </Button>
              {filtered && (
                <Button type="button" variant="ghost" size="sm" onClick={reset} className="h-9 rounded-full text-xs">
                  <RotateCcw className="size-3.5" aria-hidden /> Clear filters
                </Button>
              )}
              {review.data && (
                <p className="ml-auto text-sm whitespace-nowrap text-muted-foreground tabular-nums" aria-live="polite">
                  {review.data.total.toLocaleString('en-IN')} {review.data.total === 1 ? 'person' : 'people'}
                  {filtered && ' match'}
                </p>
              )}
            </div>
            {moreOpen && <LockReviewFilters value={more} onChange={setMore} />}
            <FormError error={review.error} />
          </div>
          {/* filtering keeps the rows there, dimmed, until the new ones come */}
          {review.data ? (
            review.data.rows.length ? (
              <ReviewTable review={review.data} fetching={review.isFetching} />
            ) : (
              <EmptyState className="border-t border-border/60 py-8" title="Nobody to show" hint={filtered ? 'Nobody matches these filters in this month.' : 'Nobody was employed in this month.'} />
            )
          ) : (
            !review.error && <ReviewTableSkeleton days={days} label={`Loading ${name}`} />
          )}
          <div className={cn('flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5')}>
            <ReviewKey />
            {review.data && <Pager page={page} pages={Math.ceil(review.data.total / PAGE_SIZE)} onPage={(p) => setPaging({ key, page: p })} />}
          </div>
        </section>
      )}
      {locking && c && <LockMonthDialog month={{ ...ym, name, from: c.from, to: c.to }} onClose={() => setLocking(false)} onLocked={refresh} />}
      {opening && (
        <ReasonDialog
          title={`Open ${name} again?`}
          description="Its days can change again (punches, corrections, roster days) until it is locked again. The reason is kept."
          label="Why"
          confirm="Open again"
          required
          pending={unlock.isPending}
          error={unlock.error ? errorMessage(unlock.error) : null}
          onConfirm={(reason) => unlock.mutate({ ...ym, reason: reason ?? '' })}
          onClose={() => setOpening(false)}
        />
      )}
    </div>
  )
}

function BackLink() {
  return (
    <Link to="/manage/payroll?tab=lock" className="inline-flex min-h-9 items-center gap-1.5 rounded-full text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      <ArrowLeft className="size-4" aria-hidden /> Attendance lock
    </Link>
  )
}
