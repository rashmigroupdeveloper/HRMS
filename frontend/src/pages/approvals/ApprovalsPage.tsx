import { RecruitmentInbox } from './components/RecruitmentInbox'
import { useRecruitmentInbox } from '@/hooks/useRecruitmentApproval'
import { DelegationPanel } from './components/DelegationPanel'
import { KindTabs } from './components/KindTabs'
import { type OverrideFilter, OverrideQueue } from './components/OverrideQueue'
import { TeamRequests } from './components/TeamRequests'
import { ExportButton } from '@/components/ExportButton'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BriefcaseBusiness, CircleCheck, CircleX, X } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { RequestsSkeleton } from '@/components/skeletons/approvals/RequestsSkeleton'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { client, orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { ApprovalDrawer } from './components/ApprovalDrawer'
import { type ApprovalRow, type ListMode, REQUEST_KINDS } from './components/request-kinds'
import { type Decided, RequestList } from './components/RequestList'

// Approvals (/approvals - the user, 2026-11-20; redesigned 2026-11-22): everything waiting for the logged-in employee's
// decision, of every kind (job changes, salary revisions, shift changes, leave and its cancelling, regularization and on
// duty, comp off), what they approved or rejected before (Decided by me), the requests they raised, and - for those who can repair approval routing (Approval chains: Edit) -
// the requests held because nobody can decide them. Each list has a tab per kind (?kind=LEAVE), with its count.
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
    ...orpc.approvals.listAllPending.queryOptions({ input: { feature: undefined, filter: 'ALL', search: undefined, page: 1 } }),
    enabled: canOverride,
  })
  const tabs: [string, string, number | undefined][] = [
    ['waiting', 'Waiting for me', toDecide.data?.filter(r=>r.feature!=='HIRING'||r.switchToSelfService||!!r.switchTo.length).length],
    ['hiring', 'Hiring approvals', hiring.data?.length],
    ...(canOverride ? ([['override', 'All pending', allPending.data?.counts.all]] as [string, string, number | undefined][]) : []),
    ['decided', 'Decided by me', undefined],
    ['mine', 'My requests', undefined],
    ['team', 'Team requests', undefined],
    ...(portal === 'ess' || can('APPROVAL_CHAINS') ? [['delegations', 'Delegation', undefined] as [string, string, undefined]] : []),
    ...(canRepair ? ([['held', 'Held', held.data?.length]] as [string, string, number | undefined][]) : []),
  ]
  const asked = params.get('tab')
  const tab = (asked === 'delegations' || asked === 'override') && !ready ? asked : tabs.some(([value]) => value === asked) ? asked! : 'waiting'
  const kind = params.get('kind')
  const filterParam = params.get('filter')
  const filter: OverrideFilter = filterParam === 'LATE' || filterParam === 'HELD' ? filterParam : 'ALL'
  const page = Math.max(1, Number(params.get('page')) || 1)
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
  const late = toDecide.data?.filter((r) => r.step?.late).length ?? 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Approvals</h1>
          {tab !== 'team' && tab !== 'delegations' && tab !== 'hiring' && <p className="mt-1 max-w-2xl text-sm text-muted-foreground max-sm:hidden">
            Each request goes through its approval chain one step at a time, and applies on its day once the last step approves it.
          </p>}
        </div>
        {(portal === 'ess' || can('APPROVAL_CHAINS')) && tab !== 'delegations' && <Button variant="secondary" className="rounded-full" onClick={() => go({tab:'delegations',kind:null})}>Approval delegation</Button>}
        {tab !== 'team' && tab !== 'delegations' && tab !== 'hiring' && <ExportButton load={() => client.approvals.export({ mode: tab as 'waiting' | 'decided' | 'mine' | 'held' | 'override', feature: REQUEST_KINDS.some((k) => k.feature === kind) ? kind! : undefined })} />}
        {tab === 'waiting' && late > 0 && (
          <p className="rounded-full bg-destructive/10 px-3 py-1.5 text-sm font-medium text-negative-ink">
            {late} {late === 1 ? 'request is' : 'requests are'} past the time limit
          </p>
        )}
      </div>
      <Tabs value={tab} onValueChange={(value) => go({ tab: String(value) })}>
        <PillTabsList>
          {tabs.map(([value, label, count]) => (
            <PillTabsTrigger key={value} value={value}>
              {label} {count !== undefined && count > 0 && <span className="text-xs opacity-70">{count}</span>}
            </PillTabsTrigger>
          ))}
        </PillTabsList>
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
        <TabsContent value="delegations" className="mt-4"><DelegationPanel/></TabsContent>
        <TabsContent value="waiting" className="mt-4">
          {!!hiring.data?.length && <button type="button" onClick={() => go({tab:'hiring',kind:null})} className="mb-3 flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border/50 bg-card px-3 text-left shadow-card hover:bg-surface-2">
            <BriefcaseBusiness className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 text-sm font-medium">{hiring.data.length} hiring {hiring.data.length === 1 ? 'request' : 'requests'} waiting for you</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden />
          </button>}
          <FormError error={toDecide.error} />
          <Requests
            rows={toDecide.data?.filter(r=>r.feature!=='HIRING'||r.switchToSelfService||!!r.switchTo.length)}
            loading={toDecide.isPending}
            mode="decide"
            kind={kind}
            onKind={(k) => go({ kind: k })}
            empty="Nothing waits for your decision."
            onOpen={setOpen}
            onDecided={setDecided}
          />
        </TabsContent>
        <TabsContent value="hiring" className="mt-3"><RecruitmentInbox /></TabsContent>
        {(canOverride || (asked === 'override' && !ready)) && (
          <TabsContent value="override" className="mt-4">
            {canOverride ? (
              <OverrideQueue
                kind={kind}
                filter={filter}
                page={page}
                onKind={(k) => go({ kind: k, page: 1 })}
                onFilter={(f) => go({ filter: f, page: 1 })}
                onPage={(p) => go({ page: p })}
                onOpen={setOpen}
                onDecided={setDecided}
              />
            ) : (
              <RequestsSkeleton mode="override" label="Loading pending approvals" />
            )}
          </TabsContent>
        )}
        <TabsContent value="decided" className="mt-4">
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
        </TabsContent>
        <TabsContent value="mine" className="mt-4">
          <FormError error={mine.error} />
          <Requests rows={mine.data} loading={mine.isPending} mode="mine" kind={kind} onKind={(k) => go({ kind: k })} empty="You have not raised a request." onOpen={setOpen} />
        </TabsContent>
        <TabsContent value="team" className="mt-4"><TeamRequests /></TabsContent>
        {canRepair && (
          <TabsContent value="held" className="mt-4">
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
          </TabsContent>
        )}
      </Tabs>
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
  onOpen,
  onDecided,
}: {
  rows: ApprovalRow[] | undefined
  loading: boolean
  mode: ListMode
  kind: string | null
  onKind: (kind: string | null) => void
  empty: string
  onOpen: (id: number) => void
  onDecided?: (d: Decided) => void
}) {
  const counts = new Map<string, number>()
  for (const r of rows ?? []) counts.set(r.feature, (counts.get(r.feature) ?? 0) + 1)
  const chosen = kind && REQUEST_KINDS.some((k) => k.feature === kind) ? kind : null
  const shown = chosen ? (rows ?? []).filter((r) => r.feature === chosen) : rows
  return (
    <div className="space-y-3">
      <KindTabs counts={counts} total={rows?.length} chosen={chosen} onKind={onKind} />
      {loading ? (
        <RequestsSkeleton mode={mode} label="Loading requests" />
      ) : !shown?.length ? (
        <EmptyState title={chosen ? `No ${REQUEST_KINDS.find((k) => k.feature === chosen)!.tab.toLowerCase()} requests here.` : empty} />
      ) : (
        <RequestList rows={shown} mode={mode} onOpen={onOpen} onDecided={onDecided} />
      )}
    </div>
  )
}
