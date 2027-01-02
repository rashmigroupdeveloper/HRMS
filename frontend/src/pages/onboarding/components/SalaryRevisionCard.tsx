import { useQuery } from '@tanstack/react-query'
import { ChevronRight, HandCoins } from 'lucide-react'
import { useState } from 'react'
import { ApprovalStatusPill } from '@/components/ApprovalTrail'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { ApprovalDrawer } from '@/pages/approvals/components/ApprovalDrawer'
import type { Candidate } from './labels'
import { DetailCard } from './DetailCard'
import { SalaryRevisionDrawer } from './SalaryRevisionDrawer'

// The candidate's salary revisions (the user, 2027-01-02) on the Offer tab: once the CEO has approved the offer, HR asks
// for new pay here - before or after the Letter of Intent goes out. A row opens the request: its amounts, its steps and
// Withdraw. Hidden while there is nothing to show (the offer is not approved yet: its pay is changed with Edit).
export function SalaryRevisionCard({ candidate }: { candidate: Candidate }) {
  const list = useQuery(orpc.candidates.salaryRevisions.list.queryOptions({ input: { candidateId: candidate.id } }))
  const [asking, setAsking] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const view = list.data
  if (list.error) return <FormError error={list.error} />
  if (!view || (!view.items.length && !view.route)) return null
  return (
    <DetailCard
      title="Salary revision"
      icon={HandCoins}
      aside={view.route && <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>Ask for revision</Button>}
    >
      {view.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">The pay of this offer is approved. To change it, ask for a revision - the same four approvers decide.</p>
      ) : (
        <ul className="divide-y divide-dashed divide-border/80">
          {view.items.map((r) => (
            <li key={r.requestId}>
              <button type="button" onClick={() => setOpen(r.requestId)} className="flex min-h-12 w-full items-center gap-3 rounded-xl py-2 text-left outline-none hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.reason}</span>
                  <span className="block text-xs text-muted-foreground">Asked by {r.raisedBy?.name ?? 'System'}, {formatDate(r.raisedAt)}{r.closedAt && ` · closed ${formatDate(r.closedAt)}`}{r.decisionNote && ` · ${r.decisionNote}`}</span>
                </span>
                <ApprovalStatusPill status={r.status} />
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {asking && view.route && <SalaryRevisionDrawer candidate={candidate} route={view.route} letterAgain={view.letterAgain} closesJoiningForm={view.closesJoiningForm} onClose={() => setAsking(false)} />}
      {open !== null && <ApprovalDrawer id={open} onClose={() => setOpen(null)} />}
    </DetailCard>
  )
}
