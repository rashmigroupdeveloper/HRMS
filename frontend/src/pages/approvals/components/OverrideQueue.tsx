import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { usePortal } from '@/hooks/usePortal'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { RequestsSkeleton } from '@/components/skeletons/approvals/RequestsSkeleton'
import { Input } from '@/components/ui/input'
import { useSettled } from '@/hooks/useSettled'
import { type client, orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { RequestTypeFilter } from './RequestTypeFilter'
import { OverrideDialog } from './OverrideDialog'
import { type ApprovalFeature, REQUEST_KINDS, subjectOf } from './request-kinds'
import { type Decided, RequestList } from './RequestList'

export type OverrideFilter = 'ALL' | 'LATE' | 'HELD'

// All pending approvals across the company for active Super Admin / Master Control: filters by urgency (All / Late /
// Held), request kind, and search, and lets them override a step or the whole request with an audit reason.
export function OverrideQueue({
  kind,
  filter,
  page,
  onKind,
  onFilter,
  onPage,
  onOpen,
  onDecided,
}: {
  kind: string | null
  filter: OverrideFilter
  page: number
  onKind: (kind: string | null) => void
  onFilter: (filter: OverrideFilter) => void
  onPage: (page: number) => void
  onOpen: (id: number) => void
  onDecided: (d: Decided) => void
}) {
  const navigate = useNavigate()
  const { to } = usePortal()
  const [search, setSearch] = useState('')
  const settledSearch = useSettled(search.trim(), 250)
  const [target, setTarget] = useState<Awaited<ReturnType<typeof client.approvals.listAllPending>>['items'][number] | null>(null)

  const chosen = kind && REQUEST_KINDS.some((k) => k.feature === kind) ? (kind as ApprovalFeature) : null
  const query = useQuery(
    orpc.approvals.listAllPending.queryOptions({
      input: {
        feature: chosen ?? undefined,
        filter,
        search: settledSearch || undefined,
        page,
      },
    }),
  )

  const counts = query.data?.counts
  const featureCounts = new Map<string, number>()
  let filteredTotal = 0
  if (counts?.byFeature) {
    for (const [f, n] of Object.entries(counts.byFeature)) {
      if (typeof n === 'number' && n > 0) {
        featureCounts.set(f, n)
        filteredTotal += n
      }
    }
  }

  const filterChip = (active: boolean) =>
    cn(
      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors sm:h-8',
      active ? 'bg-hero text-hero-foreground' : 'bg-card text-muted-foreground shadow-card hover:text-foreground',
    )

  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="tablist" aria-label="Pending urgency filter" className="flex items-center gap-1.5">
            {([
              ['ALL', 'All', counts?.all],
              ['LATE', 'Late', counts?.late],
              ['HELD', 'Held', counts?.held],
            ] as const).map(([value, label, n]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                className={filterChip(filter === value)}
                onClick={() => onFilter(value)}
              >
                {label}
                {n !== undefined && n > 0 && <span className="tabular-nums opacity-70">{n}</span>}
              </button>
            ))}
          </div>
          <InfoTip label="How overrides work">
            Override approves or rejects the current open step (or held step) or completes the full remaining chain at once with a recorded reason.
          </InfoTip>
        </div>

        <div className="relative w-full sm:w-64">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              if (page !== 1) onPage(1)
            }}
            placeholder="Search employee, #id, summary…"
            aria-label="Search pending approvals"
            className="h-9 rounded-full pr-8 pl-9 text-sm"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearch('')
                if (page !== 1) onPage(1)
              }}
              className="absolute top-1/2 right-2.5 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <RequestTypeFilter counts={featureCounts} total={counts ? filteredTotal : undefined} chosen={chosen} onKind={onKind} />

      <FormError error={query.error} />

      {query.isPending ? (
        <RequestsSkeleton mode="override" label="Loading pending approvals" />
      ) : !query.data?.items.length ? (
        <EmptyState
          title={
            settledSearch || chosen || filter !== 'ALL'
              ? 'No pending approvals match these filters.'
              : 'Nothing is pending across the company right now.'
          }
        />
      ) : (
        <>
          {/* a hiring review opens on its own screen with every detail (2026-12-19) */}
          <RequestList rows={query.data.items} mode="override" onOpen={(id) => query.data.items.find((r) => r.id === id)?.feature === 'HIRING' ? navigate(to(`/approvals/hiring/${id}`)) : onOpen(id)} onOverride={setTarget} />
          <Pager page={query.data.page} pages={pages} onPage={onPage} />
        </>
      )}

      {target && (
        <OverrideDialog
          target={{
            id: target.id,
            isOwn: Boolean(target.isOwn),
            expectedStepId: target.expectedStepId,
            label: target.label,
            subjectName: subjectOf(target).name,
            summary: target.summary,
            step: target.step ? { stepNo: target.step.stepNo, totalSteps: target.step.of, who: target.step.who } : null,
            heldReason: target.held?.reason ?? null,
            feature: target.feature,
          }}
          onClose={() => setTarget(null)}
          onOverridden={({ approve }) => {
            onDecided({ name: subjectOf(target).name, label: target.label, approved: approve, override: true })
            setTarget(null)
          }}
        />
      )}
    </div>
  )
}
