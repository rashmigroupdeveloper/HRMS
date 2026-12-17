import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { AttendanceRequestsSkeleton } from '@/components/skeletons/attendance/AttendanceRequestsSkeleton'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { REQUEST_KIND, REQUEST_STATUS, requestWhen, type Regularization } from './labels'

// One's own regularization / on-duty requests with where each stands, on My attendance: withdraw one still waiting,
// correct one sent back. (My regularizations, /ess/regularizations, has a fuller list of its own - 2026-12-16.)
// `title`: the section heading; `action`: anything beside it.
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
                  {REQUEST_KIND[r.kind]} · {requestWhen(r)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.reason}
                  {returned && <span className="text-warning-ink"> · sent back for correction</span>}
                  {!returned && r.status === 'PENDING' && r.approval?.step && ` · step ${r.approval.step.stepNo} of ${r.approval.step.of}: with ${r.approval.step.approver?.name ?? r.approval.step.who}`}
                  {!returned && r.status === 'PENDING' && r.approval?.held && <span className="text-warning-ink"> · held: {r.approval.held}</span>}
                  {r.cc.length > 0 && ` · CC: ${r.cc.map((c) => c.name).join(', ')}`}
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
