import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { TravelBudgetSkeleton } from '@/components/skeletons/travel-budgets/TravelBudgetSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { client, orpc } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'

const tabs = ['Pending Action', 'Approved', 'Sent Back', 'Expired', 'Rejected'] as const

export function BudgetApprovalsPage() {
  const { to } = usePortal()
  const { can } = useAccess()
  const [tab, setTab] = useState<(typeof tabs)[number]>('Pending Action')
  const [page, setPage] = useState(1)
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const [order, setOrder] = useState<'Newest' | 'Oldest'>('Newest')
  const invalid = !!from && !!through && through < from
  const input = { tab, from: from || undefined, through: through || undefined, page, order }
  const query = useQuery({ ...orpc.travelBudgets.approvalQueue.queryOptions({ input }), enabled: !invalid })
  return <div className="crextio-page space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="page-title text-3xl!">Budget approvals</h1>
      <div className="flex flex-wrap gap-2">
        {can('APPROVAL_CHAINS') && <Button variant="secondary" nativeButton={false} render={<Link to="/manage/approval-chains#travel-budget" />}>Approval rules</Button>}
        <ExportButton title="Export this tab in the EMS Budget Approvals Excel format"
          disabled={invalid || !query.data?.total || query.isFetching}
          load={() => client.travelBudgets.exportApprovals(input)} />
      </div>
    </header>
    <section className="surface-card overflow-hidden">
      <div className="flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-xs font-medium">Queue<NativeSelect aria-label="Queue" value={tab} onChange={event => { setTab(event.target.value as typeof tab); setPage(1) }}>
          {tabs.map(label => <NativeSelectOption key={label} value={label}>{label}</NativeSelectOption>)}
        </NativeSelect></label>
        <label className="grid gap-1 text-xs font-medium">Submitted from<Input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(1) }} /></label>
        <label className="grid gap-1 text-xs font-medium">Submitted through<Input type="date" value={through} onChange={event => { setThrough(event.target.value); setPage(1) }} /></label>
        <label className="grid gap-1 text-xs font-medium">Sort<NativeSelect aria-label="Sort" value={order} onChange={event => { setOrder(event.target.value as typeof order); setPage(1) }}>
          <NativeSelectOption value="Newest">Newest first</NativeSelectOption><NativeSelectOption value="Oldest">Oldest first</NativeSelectOption>
        </NativeSelect></label>
        {query.data && <span className="ml-auto text-xs text-muted-foreground">{query.data.total} budgets</span>}
      </div>
      <FormError error={query.error} />
      {invalid ? <p className="px-4 pb-4 text-sm text-negative-ink" role="alert">Choose an end date on or after the start date.</p>
        : query.isPending ? <TravelBudgetSkeleton label="Loading budget approvals" />
        : query.data?.rows.length ? <div className="divide-y border-t">
          {query.data.rows.map(row => <Link className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3 hover:bg-surface-2 sm:grid-cols-[1.5fr_1fr_1fr_auto]" key={row.id} to={to(`/approvals?request=${row.approvalRequestId}`)}>
            <span className="min-w-0"><span className="block truncate text-sm font-medium">{row.requester}</span><span className="block truncate text-xs text-muted-foreground">{row.reference} · {row.company}</span></span>
            <span className="hidden text-sm sm:block">{row.route}</span>
            <span className="text-right text-sm tabular-nums">{formatMoney(row.total, row.currency)}<span className="block text-xs text-muted-foreground">{row.workflowStatus}</span></span>
            <ArrowUpRight className="hidden size-4 sm:block" aria-hidden />
          </Link>)}
        </div> : query.data && <EmptyState title="No budgets in this queue" />}
      {query.data && query.data.total > 50 && <div className="flex justify-between border-t p-3">
        <Button variant="ghost" disabled={page <= 1} onClick={() => setPage(n => n - 1)}>Previous</Button>
        <Button variant="ghost" disabled={page * 50 >= query.data.total} onClick={() => setPage(n => n + 1)}>Next</Button>
      </div>}
    </section>
  </div>
}
