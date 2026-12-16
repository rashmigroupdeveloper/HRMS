import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { AttendanceRequestsSkeleton } from '@/components/skeletons/attendance/AttendanceRequestsSkeleton'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { REQUEST_STATUS, type Regularization } from './labels'

// One's own regularization / on-duty requests with where each stands: withdraw one still waiting, correct one sent back.
// The same list on My attendance and on its own page, Regularization & on duty (/ess/regularizations - the user,
// 2026-12-16). `title`: the section heading; `action`: a button beside it (the page's "Regularize / on duty").
export function RegularizationRequests({ title, action, onCorrect }: { title: React.ReactNode; action?: React.ReactNode; onCorrect: (r: Regularization) => void }) {
  const queryClient = useQueryClient()
  const regularizations = useQuery(orpc.attendance.regularizations.mine.queryOptions())
  const withdraw = useMutation(orpc.attendance.regularizations.cancel.mutationOptions({ onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }) }))
  return (
    <section className="space-y-2 surface-card p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-light tracking-tight">{title}</h2>
        {action}
      </div>
      <FormError error={regularizations.error} />
      {regularizations.isError && <Button variant="secondary" size="sm" onClick={() => void regularizations.refetch()}>Retry attendance requests</Button>}
      {regularizations.isPending && <AttendanceRequestsSkeleton label="Loading regularization and on-duty requests" />}
      {regularizations.data?.length === 0 && <p className="py-1 text-sm text-muted-foreground">No regularization or on-duty requests yet.</p>}
      <FormError error={withdraw.error} />
      <ul className="divide-y">
        {regularizations.data?.map((r) => {
          const returned = r.status === 'PENDING' && r.approval?.status === 'SENT_BACK'
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium">
                  {r.kind === 'ON_DUTY' ? 'On duty' : 'Missed punch'} · {requestDays(r)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.reason}
                  {returned && <span className="text-warning-ink"> · sent back for correction</span>}
                  {!returned && r.status === 'PENDING' && r.approval?.step && ` · step ${r.approval.step.stepNo} of ${r.approval.step.of}: with ${r.approval.step.approver?.name ?? r.approval.step.who}`}
                  {!returned && r.status === 'PENDING' && r.approval?.held && <span className="text-warning-ink"> · held: {r.approval.held}</span>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Pill tone={REQUEST_STATUS[r.status].tone}>{returned ? 'Needs correction' : REQUEST_STATUS[r.status].label}</Pill>
                {returned && (
                  <Button variant="secondary" size="sm" onClick={() => onCorrect(r)}>
                    Correct &amp; resubmit
                  </Button>
                )}
                {r.status === 'PENDING' && (
                  <Button variant="ghost" size="sm" disabled={withdraw.isPending} onClick={() => withdraw.mutate({ id: r.id })}>
                    Withdraw
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// "12 Nov 2026 (first half)" / "12 Nov – 14 Nov 2026"
function requestDays(r: Pick<Regularization, 'fromDate' | 'toDate' | 'portion'>) {
  const half = r.portion === 'FIRST_HALF' ? ' (first half)' : r.portion === 'SECOND_HALF' ? ' (second half)' : ''
  return r.fromDate.getTime() === r.toDate.getTime() ? `${formatDate(r.fromDate)}${half}` : `${formatDate(r.fromDate)} – ${formatDate(r.toDate)}`
}
