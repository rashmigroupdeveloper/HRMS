import type { QueryClient } from '@tanstack/react-query'
import { BriefcaseBusiness, CalendarDays, CalendarPlus, Clock3, Fingerprint, Landmark, Users, Wallet, type LucideIcon } from 'lucide-react'
import { type client, orpc } from '@/lib/orpc'

// The Approvals page's request type filter and the look of each kind of request (the user, 2026-11-22: "add tabs for different
// approvals") - one per approval feature, in the order HR meets them. Shared with the page's skeleton.

// a request of any of the page's lists - "Decided by me" adds the viewer's own decision; "Waiting for me" where to switch
// to for deciding it (2026-12-09): Employee self-service for one's named step, or the roles for a role step
type WaitingRow = Awaited<ReturnType<typeof client.approvals.listToDecide>>[number]
export type ApprovalRow = Omit<WaitingRow, 'switchTo' | 'switchToSelfService'> & {
  switchTo?: WaitingRow['switchTo']
  switchToSelfService?: boolean
  isOwn?: boolean
  canOverride?: boolean
  late?: boolean
  decision?: Awaited<ReturnType<typeof client.approvals.listDecided>>[number]['decision']
}
export type ApprovalFeature = ApprovalRow['feature']
// which tab a list is on: decide (Waiting for me - with Approve / Reject), decided (Decided by me), mine (Raised by me), held, override (Master Override)
export type ListMode = 'decide' | 'decided' | 'mine' | 'held' | 'override'

// Who a request is about: candidate for hiring, employee otherwise, or company for a pay run
export const subjectOf = (r: { candidate?: { name: string } | null; employee: { employeeCode: string; name: string } | null; company: { code: string; name: string } | null }) =>
  r.candidate ? { employeeCode: 'Candidate', name: r.candidate.name } : r.employee ?? { employeeCode: r.company?.code ?? '', name: r.company?.name ?? '' }

// A candidate's hiring review - decided in its own inbox, with its documents and LOI. A candidate's salary revision
// (2027-01-02) is a Hiring request too, but is opened and decided in the drawer like any other.
export const isHiringReview = (r: { feature: ApprovalFeature; kinds: (ApprovalRow['kinds'][number] | { kind: ApprovalRow['kinds'][number] })[] }) =>
  r.feature === 'HIRING' && r.kinds.every((k) => (typeof k === 'string' ? k : k.kind) === 'HIRING')

// the grid of a request row (RequestList) - its skeleton draws the same
export const ROW_GRID = 'lg:grid-cols-[minmax(0,16.5rem)_minmax(0,1fr)_minmax(0,13rem)_7.5rem_auto]'

export const REQUEST_KINDS: { feature: ApprovalFeature; tab: string; icon: LucideIcon; tint: string }[] = [
  { feature: 'HIRING', tab: 'Hiring / LOI', icon: BriefcaseBusiness, tint: 'bg-gold-soft text-foreground' },
  { feature: 'PROBATION_REVIEW', tab: 'Probation', icon: BriefcaseBusiness, tint: 'bg-surface-2 text-foreground' },
  { feature: 'OVERTIME', tab: 'Overtime', icon: Clock3, tint: 'bg-surface-2 text-foreground' },
  { feature: 'LEAVE_ENCASHMENT', tab: 'Encashment', icon: Wallet, tint: 'bg-surface-2 text-foreground' },
  { feature: 'TRAVEL_BUDGET', tab: 'Travel budgets', icon: BriefcaseBusiness, tint: 'bg-surface-2 text-foreground' },
  { feature: 'LOANS', tab: 'Loans', icon: Wallet, tint: 'bg-gold-soft text-foreground' },
  { feature: 'LEAVE', tab: 'Leave', icon: CalendarDays, tint: 'bg-positive/15 text-positive-ink' },
  { feature: 'REGULARIZATION', tab: 'Regularization & OD', icon: Fingerprint, tint: 'bg-info/15 text-info-ink' },
  { feature: 'COMP_OFF', tab: 'Comp off', icon: CalendarPlus, tint: 'bg-gold-soft text-foreground' },
  { feature: 'SHIFT_CHANGE', tab: 'Shift change', icon: Clock3, tint: 'bg-warning/15 text-warning-ink' },
  { feature: 'JOB_CHANGE', tab: 'Job & salary', icon: BriefcaseBusiness, tint: 'bg-surface-2 text-foreground' },
  // a company's pay run (payroll stage 5) - about the company, not an employee
  { feature: 'EXIT_CLEARANCE', tab: 'Clearance', icon: BriefcaseBusiness, tint: 'bg-surface-2 text-foreground' },
  { feature: 'SEPARATION', tab: 'Exit approvals', icon: BriefcaseBusiness, tint: 'bg-surface-2 text-foreground' },
  { feature: 'FAMILY_NOMINEE_CHANGE', tab: 'Family & nominees', icon: Users, tint: 'bg-info/15 text-info-ink' },
  { feature: 'PAYROLL', tab: 'Pay runs', icon: Landmark, tint: 'bg-hero text-hero-foreground' },
]

export const kindOf = (feature: ApprovalFeature) => REQUEST_KINDS.find((k) => k.feature === feature) ?? REQUEST_KINDS[0]

// A decision changes the feature's own records too - every list that shows them loads again
export function refreshAfterDecision(queryClient: QueryClient) {
  for (const key of [orpc.approvals.key(), orpc.candidates.key(), orpc.jobChanges.key(), orpc.leave.key(), orpc.attendance.key(), orpc.employees.key(), orpc.payroll.key(), orpc.separations.key(), orpc.assets.key(), orpc.probationReviews.key(), orpc.overtime.key(), orpc.loans.key(), orpc.travelBudgets.key()]) {
    void queryClient.invalidateQueries({ queryKey: key })
  }
}

// Change the real rows and the skeleton together; all headings remain real text while values load.
export const TEAM_REPORT_COLUMNS = ['Employee', 'Request', 'Dates', 'Employee message', 'Status & remarks']
export const TEAM_REPORT_WIDTHS = ['17%', '14%', '14%', '29%', '26%']
