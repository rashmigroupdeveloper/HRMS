import { RecruitmentInbox } from './components/RecruitmentInbox'
import { useRecruitmentInbox } from '@/hooks/useRecruitmentApproval'
import { DelegationPanel } from './components/DelegationPanel'
import { RequestTypeFilter } from './components/RequestTypeFilter'
import { type OverrideFilter, OverrideQueue } from './components/OverrideQueue'
import { TeamRequests } from './components/TeamRequests'
import { ExportButton } from '@/components/ExportButton'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BriefcaseBusiness, CircleCheck, CircleX, Search, X } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { RequestsSkeleton } from '@/components/skeletons/approvals/RequestsSkeleton'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { client, orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { ApprovalDrawer } from './components/ApprovalDrawer'
import { type ApprovalRow, isHiringReview, type ListMode, REQUEST_KINDS, subjectOf } from './components/request-kinds'
import { type Decided, RequestList } from './components/RequestList'

// Approvals (/approvals - the user, 2026-11-20; redesigned 2026-11-22): everything waiting for the logged-in employee's
// decision, of every kind (job changes, salary revisions, shift changes, leave and its cancelling, regularization and on
// duty, comp off), what they approved or rejected before (Decided by me), the requests they raised, and - for those who can repair approval routing (Approval chains: Edit) -
// the requests held because nobody can decide them. Each list has a request type filter (?kind=LEAVE), with its count.
// The same in both portals (the user, 2026-12-09 - replaces the split of 2026-11-25): the steps named to them (manager,
// HOD) decided in Employee self-service; the steps of any role they hold, decided with that role active (a row offers the switch); all
// the requests they raised, their own and for others. Held and the company delegation register follow the active role.

export function ApprovalsPage() {
  const { me, can, ready } = useAccess()
  const { portal } = usePortal()
  const [params, setParams] = useSearchParams()
  // a link can open one request (a pay run's page: ?request=<id>)
  const [open, setOpen] = useState<number | null>(() => Number(params.get('request')) || null)
  const [decided, setDecided] = useState<Decided | null>(null)
  const canRepair = can('APPROVAL_CHAINS', 'WRITE')
  const canOverride = Boolean(me?.isSuperAdmin || me?.canMasterControl)
  const hiring = useRecruitmentInbox()
  const toDecide = useQuery(orpc.approvals.listToDecide.queryOptions())
  const decidedList = useQuery(orpc.approvals.listDecided.queryOptions())
  const mine = useQuery(orpc.approvals.listMine.queryOptions())
  const held = useQuery({ ...orpc.approvals.listHeld.queryOptions(), enabled: canRepair })
  const allPending = useQuery({
    ...orpc.approvals.listAllPending.queryOptions({ input: { filter: 'ALL', page: 1, pageSize: 1 } }),
    enabled: canOverride,
    refetchOnWindowFocus: 'always',
    refetchInterval: 30_000,
  })
  // Hiring decisions have a dedicated inbox. Keep requests that require a workspace switch here.
  const waiting = toDecide.data?.filter(r => !isHiringReview(r) || r.switchToSelfService || r.switchTo.length)
  const tabs: [string, string, number | undefined][] = [
    ['waiting', 'Waiting for me', waiting?.length],
    ['hiring', 'Hiring approvals', hiring.data?.length],
    ...(canOverride ? ([['override', 'Master Override', allPending.data?.counts.all]] as [string, string, number | undefined][]) : []),
    ['decided', 'Decided by me', portal === 'ess' ? decidedList.data?.length : undefined],
    ['mine', 'My requests', portal === 'ess' ? mine.data?.length : undefined],
    ['team', 'Team requests', undefined],
    ...(portal === 'ess' || can('APPROVAL_CHAINS') ? [['delegations', 'Delegation', undefined] as [string, string, undefined]] : []),
    ...(canRepair ? ([['held', 'Held', held.data?.length]] as [string, string, number | undefined][]) : []),
  ]
  const asked = params.get('tab')
  const tab = tabs.find(([value]) => value === asked)?.[0] ?? 'waiting'
  const primary = ['waiting', 'hiring', 'mine', 'decided']
  const additional = tabs.filter(([value]) => !primary.includes(value) && value !== 'override')
  const changeQueue = (next: string) => setParams(next === 'waiting' ? {} : { tab: next }, { replace: true })
  const kind = params.get('kind')
  const filterParam = params.get('filter')
  const filter: OverrideFilter = filterParam === 'LATE' || filterParam === 'HELD' ? filterParam : 'ALL'
  const requestedPage = Number(params.get('page'))
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100_000 ? requestedPage : 1
  const go = (next: { tab?: string; kind?: string | null; filter?: OverrideFilter | null; page?: number | null }) => {
    const t = next.tab ?? tab
    const k = next.kind === undefined ? kind : next.kind
    const f = t === 'override' ? (next.filter === undefined ? filter : next.filter ?? 'ALL') : 'ALL'
    const p = t === 'override' ? (next.page === undefined ? page : next.page ?? 1) : 1
    const nextParams = new URLSearchParams(params)
    if (t !== 'waiting') nextParams.set('tab', t); else nextParams.delete('tab')
    if (k) nextParams.set('kind', k); else nextParams.delete('kind')
    if (f !== 'ALL') nextParams.set('filter', f); else nextParams.delete('filter')
    if (p > 1) nextParams.set('page', String(p)); else nextParams.delete('page')
    setParams(nextParams, { replace: true })
  }
  const late = waiting?.filter(r => r.step?.late).length ?? 0
  const options = (items: typeof tabs) => items.map(([value, label, count]) => (
    <NativeSelectOption key={value} value={value}>{label}{count ? ' · ' + count : ''}</NativeSelectOption>
  ))
  const loadingAccess = !ready && ['held', 'override', 'delegations'].includes(asked ?? '')
  if (loadingAccess) return <div className="space-y-4">
    <h1 className="page-title">Approvals</h1>
    <RequestsSkeleton mode={asked === 'override' ? 'override' : 'held'} label="Loading approvals" />
  </div>

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h1 className="page-title">Approvals</h1>
          <InfoTip label="About approvals" className="size-9">
            Waiting for me shows requests you can review. Hiring has its own queue.
            Use My requests to track what you submitted. Master Override covers pending requests across the group.
            Export includes the selected request type across the queue,
            regardless of search or urgency.
          </InfoTip>
        </div>
        {tab !== 'team' && tab !== 'delegations' && tab !== 'hiring' && <ExportButton title="Export the queue for this request type, including all search and urgency results" load={() => client.approvals.export({ mode: tab as 'waiting' | 'decided' | 'mine' | 'held' | 'override', feature: REQUEST_KINDS.some((k) => k.feature === kind) ? kind! : undefined })} />}
      </header>
      <nav aria-label="Approval queues" className="flex items-center gap-2">
        <NativeSelect aria-label="Approval queue" value={tab === 'override' ? '' : tab} onChange={e => changeQueue(e.target.value)}
          className="w-full rounded-full bg-card font-medium shadow-card lg:hidden [&_select]:h-11 [&_select]:rounded-full [&_select]:border-0 [&_select]:pl-4">
          <NativeSelectOption disabled value="">Other queues</NativeSelectOption>
          {options(tabs.filter(([value]) => value !== 'override'))}
        </NativeSelect>
        <div className="ess-queues hidden items-center gap-1 rounded-full bg-card p-1 shadow-card lg:flex">
          {tabs.filter(([value]) => primary.includes(value)).map(([value, label, count]) => (
            <button key={value} type="button" aria-current={tab === value ? 'page' : undefined}
              onClick={() => changeQueue(value)}
              className={cn('flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring',
                tab === value ? 'bg-hero text-hero-foreground' : 'text-muted-foreground hover:bg-surface-2')}>
              {label}
              {(portal === 'ess' ? count !== undefined : !!count) && <span className={cn('rounded-full px-2 py-0.5 text-xs tabular-nums', tab === value ? 'bg-gold text-gold-foreground' : 'bg-surface-2 text-foreground')}>{count}</span>}
            </button>
          ))}
        </div>
        {canOverride && (
          <button type="button" aria-current={tab === 'override' ? 'page' : undefined}
            onClick={() => { if (tab !== 'override') changeQueue('override') }}
            className={cn('inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-medium shadow-card focus-visible:ring-2 focus-visible:ring-ring lg:h-9 lg:px-4',
              tab === 'override' ? 'bg-hero text-hero-foreground' : 'bg-card text-foreground')}>
            Master Override
            {allPending.data && <span className={cn('rounded-full px-2 py-0.5 text-xs tabular-nums', tab === 'override' ? 'bg-gold text-gold-foreground' : 'bg-surface-2')}>{allPending.data.counts.all}</span>}
          </button>
        )}
        <NativeSelect aria-label="More approval queues" value={primary.includes(tab) || tab === 'override' ? '' : tab}
          onChange={e => changeQueue(e.target.value)}
          className={cn('hidden rounded-full shadow-card lg:block [&_select]:h-10 [&_select]:rounded-full [&_select]:border-0 [&_select]:pl-4',
            primary.includes(tab) || tab === 'override' ? 'bg-card' : 'bg-hero text-hero-foreground')}>
          <NativeSelectOption disabled value="">More views</NativeSelectOption>
          {options(additional)}
        </NativeSelect>
      </nav>
      <div key={tab} className="space-y-3">
        {decided && (
          <div
            role="status"
            className={cn(
              'mt-4 flex items-center gap-2 rounded-2xl px-4 py-2 text-sm',
              decided.approved ? 'bg-positive/12 text-positive-ink' : 'bg-destructive/10 text-negative-ink',
            )}
          >
            {decided.approved ? <CircleCheck className="size-4 shrink-0" /> : <CircleX className="size-4 shrink-0" />}
            <span className="min-w-0 flex-1">
              {decided.override
                ? `${decided.approved ? 'Approved' : 'Rejected'} (override)`
                : decided.approved
                  ? 'Approved'
                  : 'Rejected'}: {decided.name} · {decided.label}
            </span>
            <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={() => setDecided(null)}>
              <X />
            </Button>
          </div>
        )}
        {tab === 'delegations' && <section><DelegationPanel/></section>}
        {tab === 'waiting' && <section>
          {!!hiring.data?.length && <button type="button" onClick={() => changeQueue('hiring')} className="mb-3 flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border/50 bg-card px-3 text-left shadow-card hover:bg-surface-2">
            <BriefcaseBusiness className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 text-sm font-medium">{hiring.data.length} hiring {hiring.data.length === 1 ? 'request' : 'requests'} waiting for you</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden />
          </button>}
          <FormError error={toDecide.error ?? hiring.error} />
          <Requests
            rows={waiting}
            loading={toDecide.isPending}
            mode="decide"
            kind={kind}
            onKind={(k) => go({ kind: k })}
            empty={hiring.data?.length ? 'No other requests waiting for you.' : 'No requests waiting for you.'}
            late={late}
            onOpen={setOpen}
            onDecided={setDecided}
          />
        </section>}
        {tab === 'hiring' && <section><RecruitmentInbox /></section>}
        {canOverride && tab === 'override' && (
              <OverrideQueue
                kind={kind}
                filter={filter}
                page={page}
                showOnboardingLink={can('ONBOARDING')}
                onKind={(k) => go({ kind: k, page: 1 })}
                onFilter={(f) => go({ filter: f, page: 1 })}
                onPage={(p) => go({ page: p })}
                onOpen={setOpen}
                onDecided={setDecided}
              />
        )}
        {tab === 'decided' && <section>
          <FormError error={decidedList.error} />
          <Requests
            rows={decidedList.data}
            loading={decidedList.isPending}
            mode="decided"
            kind={kind}
            onKind={(k) => go({ kind: k })}
            empty="You have not approved or rejected a request yet."
            onOpen={setOpen}
          />
        </section>}
        {tab === 'mine' && <section>
          <FormError error={mine.error} />
          <Requests rows={mine.data} loading={mine.isPending} mode="mine" kind={kind} onKind={(k) => go({ kind: k })} empty="You have not raised a request." onOpen={setOpen} />
        </section>}
        {tab === 'team' && <section><TeamRequests /></section>}
        {canRepair && tab === 'held' && (
          <section>
            <FormError error={held.error} />
            <Requests
              rows={held.data}
              loading={held.isPending}
              mode="held"
              kind={kind}
              onKind={(k) => go({ kind: k })}
              empty="No request is held - every one has someone to decide it."
              onOpen={setOpen}
            />
          </section>
        )}
      </div>
      {open !== null && <ApprovalDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Requests({
  rows,
  loading,
  mode,
  kind,
  onKind,
  empty,
  late,
  onOpen,
  onDecided,
}: {
  rows: ApprovalRow[] | undefined
  loading: boolean
  mode: ListMode
  kind: string | null
  onKind: (kind: string | null) => void
  empty: string
  late?: number
  onOpen: (id: number) => void
  onDecided?: (d: Decided) => void
}) {
  const counts = new Map<string, number>()
  for (const r of rows ?? []) counts.set(r.feature, (counts.get(r.feature) ?? 0) + 1)
  const chosen = kind && REQUEST_KINDS.some((k) => k.feature === kind) ? kind : null
  const [search, setSearch] = useState('')
  const [lateOnly, setLateOnly] = useState(false)
  const query = search.trim().toLowerCase()
  const shown = rows?.filter(r => {
    if (chosen && r.feature !== chosen) return false
    if (lateOnly && !r.step?.late) return false
    if (!query) return true
    const subject = subjectOf(r)
    return [subject.name, subject.employeeCode, r.summary, r.label, '#' + r.id].join(' ').toLowerCase().includes(query)
  })
  const filtered = chosen || query || lateOnly
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <RequestTypeFilter counts={counts} total={rows?.length} chosen={chosen} onKind={onKind} />
        <label className="relative min-w-0 flex-1 basis-52 sm:max-w-sm">
          <Search aria-hidden className="absolute top-3 left-3 size-4 text-muted-foreground" />
          <Input type="search" className="h-10 rounded-full bg-card pl-9" aria-label="Search requests"
            placeholder="Name, code, #ID or summary" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
        {(!!late || lateOnly) && <button type="button" aria-pressed={lateOnly} onClick={() => setLateOnly(!lateOnly)}
          className={cn('min-h-9 rounded-full px-3 text-sm font-medium', lateOnly ? 'bg-hero text-hero-foreground' : 'bg-destructive/10 text-negative-ink')}>
          Overdue · {late}
        </button>}
        {filtered && <>
          <span role="status" className="text-xs text-muted-foreground tabular-nums">{rows && shown?.length + ' of ' + rows.length}</span>
          <Button variant="ghost" size="sm" className="min-h-9" onClick={() => { setSearch(''); setLateOnly(false); onKind(null) }}>
            <X aria-hidden />Clear filters
          </Button>
        </>}
      </div>
      {loading ? (
        <RequestsSkeleton mode={mode} label="Loading requests" />
      ) : !shown ? null : !shown.length ? (
        <EmptyState title={filtered ? 'No requests match these filters.' : empty} />
      ) : (
        <RequestList rows={shown} mode={mode} onOpen={onOpen} onDecided={onDecided} />
      )}
    </div>
  )
}
