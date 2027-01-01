import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, CalendarCheck, RefreshCw, Send, Trash2, Undo2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { PayrollRunHeaderSkeleton } from '@/components/skeletons/payroll/PayrollRunHeaderSkeleton'
import { RunMonthCloseSkeleton } from '@/components/skeletons/payroll/RunMonthCloseSkeleton'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { formatDate, formatDateTime, formatDoneBy } from '@/lib/utils'
import { RunOverview } from './components/RunOverview'
import { RunArrears } from './components/RunArrears'
import { RunChecks } from './components/RunChecks'
import { monthPath } from './components/deposits-labels'
import { RunHeld } from './components/RunHeld'
import { RunInputs } from './components/RunInputs'
import { RunMonthClose } from './components/RunMonthClose'
import { RunPeople } from './components/RunPeople'
import { RunSettlement } from './components/RunSettlement'
import { RunCompare } from './components/RunCompare'
import { RunVariance } from './components/RunVariance'
import { PayslipsLine, RegisterButton } from './components/RunPayslips'
import { COMPUTE_LABEL, FINAL_NOTE, HELD_RUN_TABS, NOT_LOCKED_NOTE, NO_PF_NOTE, OFFCYCLE_RUN_TABS, OUTDATED_NOTE, PAY_RULE_NOTE, PAY_RULE_OFFCYCLE_NOTE, REFRESH_LABEL, RUN_FACT_LABELS, RUN_KIND, RUN_STATUS, RUN_TABS, SALARY_HIDDEN_NOTE, SEND_LABEL, SEND_NOTE, SETTLEMENT_RUN_TABS, SETTLEMENT_TITLE, monthLabel } from './components/payroll-labels'

// One pay run: its people with the salary in force on each day of the pay period (a copy, refreshed from the employee
// records while it is a draft), the month's inputs (stage 2), and "Work out pay" (stage 3): each person's paid and unpaid
// days from the locked attendance and what they earned, deductions and net (stage 4); Checks and "Send for approval"
// (stage 5: the approval service decides; approved = final, never to change); the salary register and, on a final run,
// releasing the payslips (stage 6); a leaver's final settlement is a run of its own with a Settlement tab first (stage 7).
// Payroll: View over the whole company;
// changes need Payroll: Edit over the whole company. Salary figures also need Salary: View over the whole company.
export function PayrollRunPage() {
  const { id: rawId } = useParams()
  const id = Number(rawId)
  const valid = Number.isSafeInteger(id) && id > 0
  const [params, setParams] = useSearchParams()
  const checksTab = useRef<HTMLButtonElement>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const navigate = useNavigate()
  const [sending, setSending] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const { ready, can, coversWhole } = useAccess()
  const queryClient = useQueryClient()
  const run = useQuery({ ...orpc.payroll.get.queryOptions({ input: { id } }), enabled: valid })
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
  const refresh = useMutation({
    ...orpc.payroll.people.refresh.mutationOptions(),
    onSuccess: () => {
      setRefreshing(false)
      reload()
    },
  })
  // on a refusal too: "someone worked it out in the meantime" needs the newer run on the screen
  const compute = useMutation({ ...orpc.payroll.calculation.compute.mutationOptions(), onSettled: reload })
  // stage 5: send (the pay is worked out once more first) and withdraw (through the approval service)
  const send = useMutation({ ...orpc.payroll.send.mutationOptions(), onSuccess: () => setSending(false), onSettled: reload })
  const withdraw = useMutation({ ...orpc.approvals.cancel.mutationOptions(), onSuccess: () => setWithdrawing(false), onSettled: () => { reload(); void queryClient.invalidateQueries({ queryKey: orpc.approvals.key() }) } })
  const r = run.data
  // stage 7: a settlement's tabs start with Settlement (its links ask for that tab, so its page loads it at once); a regular
  // run's People loads with the header, never after it
  const tabs = r?.kind === 'SETTLEMENT' ? SETTLEMENT_RUN_TABS : r?.kind === 'BONUS' || r?.kind === 'SUPPLEMENTARY' ? OFFCYCLE_RUN_TABS : r?.kind === 'HELD' ? HELD_RUN_TABS : RUN_TABS
  const asked = params.get('tab')
  // (while the run loads, any tab of either kind of run is taken as asked - Variance and Compare are a regular run's
  // only - so the page opens on the tab the address names, never on People first)
  const tab = asked && (r ? tabs : [...SETTLEMENT_RUN_TABS, ...RUN_TABS]).some((t) => t.value === asked) ? asked : r?.kind === 'SETTLEMENT' ? 'settlement' : 'people'
  const removed = { onSuccess: () => { void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }); navigate('/manage/payroll') } }
  const removeSettlement = useMutation({ ...orpc.payroll.settlements.remove.mutationOptions(), ...removed })
  // held salaries paid in a run of their own (2026-12-31): removed, its people are held again
  const removeHeld = useMutation({ ...orpc.payroll.held.remove.mutationOptions(), ...removed })
  const remove = r?.kind === 'HELD' ? removeHeld : removeSettlement
  const facts = r ? [`${formatDate(r.payFrom)} – ${formatDate(r.payTo)}`, formatDoneBy(r.peopleRefreshedAt, r.peopleRefreshedBy), r.computedAt ? formatDoneBy(r.computedAt, r.computedBy) : 'Not yet'] : []
  const notWorkedOut = r ? (r.peopleHeld ?? 0) + (r.peopleToWorkOutAgain ?? 0) : 0

  return (
    <div className="space-y-3">
      <Link to="/manage/payroll" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />Payroll runs
      </Link>
      {!valid && <p role="alert" className="text-sm text-negative-ink">This is not a payroll run address.</p>}
      <FormError error={run.error} />
      {valid && run.isPending && <PayrollRunHeaderSkeleton actions={ready && can('PAYROLL', 'WRITE')} />}
      {r && (
        <header className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="page-title">{r.settlement ? `${SETTLEMENT_TITLE} · ${r.settlement.employee?.name ?? '—'}` : `${monthLabel(r.payMonth)} · ${r.company.code}`}</h1>
              {(r.kind === 'BONUS' || r.kind === 'SUPPLEMENTARY' || r.kind === 'HELD') && <Pill tone="gold">{RUN_KIND[r.kind]}</Pill>}
              <Pill tone={r.status === 'FINALISED' ? 'positive' : r.status === 'IN_APPROVAL' ? 'gold' : 'neutral'}>{RUN_STATUS[r.status]}</Pill>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {r.canChange && (
                <>
                  <Button variant="gold" className="min-h-10 gap-1.5 rounded-full" disabled={((r.kind === 'REGULAR' || r.kind === 'HELD') && !r.attendanceLocked) || compute.isPending} onClick={() => compute.mutate({ runId: id, expectedComputedAt: r.computedAt })}>
                    <CalendarCheck className="size-4" aria-hidden />{compute.isPending ? 'Working out…' : COMPUTE_LABEL}
                  </Button>
                  <div className="flex max-w-full flex-wrap items-start gap-2">
                    {r.openWarnings > 0 && (
                      <Button variant="outline" className="min-h-10 rounded-full" nativeButton={false} render={<Link to="?tab=checks" />} onClick={() => requestAnimationFrame(() => {
                        checksTab.current?.focus({ preventScroll: true })
                        checksTab.current?.scrollIntoView({ block: 'start' })
                      })}>
                        Review {r.openWarnings} {r.openWarnings === 1 ? 'warning' : 'warnings'}
                      </Button>
                    )}
                    <Button variant="secondary" className="min-h-10 gap-1.5 rounded-full" disabled={!r.canSend} title={r.blockers.join(' · ') || undefined} onClick={() => setSending(true)}>
                      <Send className="size-4" aria-hidden />{SEND_LABEL}
                    </Button>
                  </div>
                  <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" onClick={() => setRefreshing(true)}>
                    <RefreshCw className="size-4" aria-hidden />{REFRESH_LABEL}
                  </Button>
                  {(r.settlement || r.kind === 'HELD') && (
                    <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" onClick={() => setRemoving(true)}>
                      <Trash2 className="size-4" aria-hidden />{r.settlement ? 'Remove settlement' : 'Remove this run'}
                    </Button>
                  )}
                </>
              )}
              {r.status === 'IN_APPROVAL' && r.approval && ready && can('PAYROLL', 'WRITE') && (
                <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" onClick={() => setWithdrawing(true)}>
                  <Undo2 className="size-4" aria-hidden />Withdraw
                </Button>
              )}
              {/* stage 6: the register - once the pay is worked out, for those who see the salaries */}
              {r.computedAt && r.classificationsVerified && !r.salaryHidden && (
                <>
                  <Button variant="secondary" className="min-h-9 rounded-full" nativeButton={false} render={<Link to={`/manage/payroll/plant-report?source=PAYROLL&runId=${id}`} />}>
                    Plant summary
                  </Button>
                  <RegisterButton runId={id} final={r.status === 'FINALISED'} />
                </>
              )}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{r.settlement ? `${monthLabel(r.payMonth)} · ${r.company.code} · ${r.company.name} · left ${formatDate(r.settlement.leavingDate)}` : r.company.name}</p>
          <p className="text-sm text-muted-foreground">Pay period <span className="ml-2 font-medium tabular-nums text-foreground">{facts[0]}</span></p>
          {r.classificationNotice && <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning-ink">{r.classificationNotice}</p>}
          <RunOverview run={r} />
          <RunHeld run={r} />
          {r.approval && (
            <p role="status" className={`rounded-xl px-3 py-2 text-xs ${r.status === 'FINALISED' ? 'bg-positive/10 text-positive-ink' : r.approval.held ? 'bg-warning/10 text-warning-ink' : 'bg-surface-2/60'}`}>
              {r.status === 'FINALISED'
                ? `${FINAL_NOTE} Approved${r.finalisedBy ? ` - last by ${r.finalisedBy.name}` : ''}${r.finalisedAt ? `, ${formatDateTime(r.finalisedAt)}` : ''}.`
                : r.status === 'IN_APPROVAL'
                  ? `Sent for approval by ${r.approval.sentBy?.name ?? '—'}, ${formatDateTime(r.approval.sentAt)}. ${r.approval.held ? `Held: ${r.approval.held}.` : r.approval.step ? `Waiting - step ${r.approval.step.stepNo} of ${r.approval.step.of}: ${r.approval.step.who}${r.approval.step.late ? ' (late)' : ''}.` : ''}`
                  : `The last approval request was ${r.approval.status === 'REJECTED' ? 'rejected' : r.approval.status === 'CANCELLED' ? 'withdrawn' : r.approval.status.toLowerCase()} - the run is a draft again.`}{' '}
              <Link to={`/manage/approvals?request=${r.approval.requestId}`} className="underline underline-offset-4">Open the approval</Link>
            </p>
          )}
          {r.classificationsVerified && r.payslips && <PayslipsLine runId={id} payslips={r.payslips} />}
          {/* stage 6 slice 2: how far its payment has got (for those with Payroll payments over the company) */}
          {r.payments && (
            <p role="status" className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs">
              <span className="font-medium">Payments: </span>
              {[`${r.payments.paid} of ${r.payments.total} paid`, r.payments.inBatch ? `${r.payments.inBatch} in a batch` : '', r.payments.toPay ? `${r.payments.toPay} to pay` : '', r.payments.held ? `${r.payments.held} held` : '', r.payments.returned ? `${r.payments.returned} returned` : ''].filter(Boolean).join(' · ')}.{' '}
              <Link to={`/manage/salary-payments?company=${r.company.id}&run=${id}`} className="underline underline-offset-4">Open salary payments</Link>
            </p>
          )}
          {/* stage 6 slice 3: what it must deposit to PF, ESIC, professional tax and LWF (Statutory deposits over the company) - not
              for a run from before the classification snapshots, which the deposits leave out */}
          {r.status === 'FINALISED' && r.classificationsVerified && ready && coversWhole('STATUTORY_DEPOSITS', 'READ', { companyId: r.company.id }) && (
            <p className="text-xs text-muted-foreground">
              <Link to={monthPath(r.company.id, r.payMonth)} className="underline underline-offset-4">Statutory deposits of this month</Link> - PF, ESIC, professional tax and LWF.
            </p>
          )}
          {r.status === 'DRAFT' && r.canChange && r.blockers.length > 0 && r.computedAt && <p className="text-xs text-muted-foreground">Before sending: {r.blockers.join(' · ')}.</p>}
          {r.daysOutdated ? <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">{OUTDATED_NOTE}</p> : (r.kind === 'REGULAR' || r.kind === 'HELD') && !r.attendanceLocked && !r.computedAt && <p className="text-xs text-muted-foreground">{NOT_LOCKED_NOTE} Attendance administrators can lock the pay period on <Link className="underline underline-offset-4" to={`/manage/team-attendance?view=all&display=muster&year=${r.payMonth.getUTCFullYear()}&month=${r.payMonth.getUTCMonth() + 1}&company=${r.company.id}`}>Team attendance — {monthLabel(r.payMonth)}</Link>.</p>}
          {notWorkedOut > 0 && (
            <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">
              Pay not worked out for {notWorkedOut} {notWorkedOut === 1 ? 'person' : 'people'}: {[r.peopleHeld ? `${r.peopleHeld} cannot be worked out (no salary, days missing…)` : '', r.peopleToWorkOutAgain ? `${r.peopleToWorkOutAgain} to work out again` : ''].filter(Boolean).join(', ')}. Choose “Pay not worked out” under Show to see who{r.kind === 'REGULAR' && r.peopleHeld ? ' - fix it, or open the person and hold their salary to go on without them' : ''}.
            </p>
          )}
          {!!r.peopleWithoutPf && <p className="text-xs text-muted-foreground">{r.peopleWithoutPf} {r.peopleWithoutPf === 1 ? 'person' : 'people'} {NO_PF_NOTE}</p>}
          <details className="rounded-2xl bg-card/60 px-4 py-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">Run details</summary>
            <div className="mt-3 space-y-3">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            {RUN_FACT_LABELS.map((label, i) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words tabular-nums">{facts[i]}</dd>
              </div>
            ))}
          </dl>
              {r.computedAt && <p className="text-xs text-muted-foreground">{r.kind === 'BONUS' || r.kind === 'SUPPLEMENTARY' ? PAY_RULE_OFFCYCLE_NOTE : PAY_RULE_NOTE}</p>}
              {r.salaryHidden && <p className="text-xs text-muted-foreground">{SALARY_HIDDEN_NOTE}</p>}
            </div>
          </details>
        </header>
      )}
      <FormError error={compute.error} />
      {valid && !run.error && (
        <Tabs value={tab} onValueChange={(value) => setParams((old) => { const next = new URLSearchParams(old); next.set('tab', String(value)); return next }, { replace: true })}>
          <TabsList aria-label="Payroll run sections" className="grid h-auto group-data-horizontal/tabs:h-auto w-full grid-cols-3 gap-1 surface-card p-1 shadow-card md:flex md:justify-start md:rounded-full">
            {(r ? tabs : tab === 'settlement' ? SETTLEMENT_RUN_TABS : RUN_TABS).map((t) => <TabsTrigger key={t.value} value={t.value} ref={t.value === 'checks' ? checksTab : undefined} className="min-h-11 scroll-mt-24 flex-none rounded-full px-3 py-2 data-active:bg-hero data-active:text-hero-foreground sm:min-h-9 sm:px-4">{t.label}</TabsTrigger>)}
          </TabsList>
          <TabsContent value="settlement" className="mt-3"><RunSettlement runId={id} /></TabsContent>
          <TabsContent value="people" className="mt-3">{r?.classificationsVerified !== false && <RunPeople runId={id} canChange={r ? r.canChange : ready && can('PAYROLL', 'WRITE')} />}</TabsContent>
          <TabsContent value="inputs" className="mt-3"><RunInputs runId={id} canChange={r ? r.canChange : ready && can('PAYROLL', 'WRITE')} inputsClosedAt={r?.inputsClosedAt} inputsClosedBy={r?.inputsClosedBy} reopenReason={r?.inputsReopenReason} /></TabsContent>
          <TabsContent value="arrears" className="mt-3">{r?.kind !== 'BONUS' && r?.kind !== 'SUPPLEMENTARY' && <RunArrears runId={id} />}</TabsContent>
          <TabsContent value="variance" className="mt-3">{r?.kind !== 'SETTLEMENT' && r?.kind !== 'HELD' && <RunVariance runId={id} computed={!!r?.computedAt} />}</TabsContent>
          {/* the cut-over: the old payroll's salary register against what this run worked out */}
          <TabsContent value="compare" className="mt-3">{r?.kind !== 'SETTLEMENT' && r?.kind !== 'HELD' && <RunCompare runId={id} computed={r ? !!r.computedAt : null} canChange={!!r?.canChange} />}</TabsContent>
          <TabsContent value="checks" className="mt-3"><RunChecks runId={id} mayChange={r ? r.canChange : ready && can('PAYROLL', 'WRITE')} /></TabsContent>
          {/* closing the company's pay month - its runs, salary payments and statutory deposits together */}
          <TabsContent value="close" className="mt-3">{r ? <RunMonthClose companyId={r.company.id} payMonth={r.payMonth} runStatus={r.status} /> : <RunMonthCloseSkeleton />}</TabsContent>
        </Tabs>
      )}
      {refreshing && r && (
        <ConfirmDialog
          title="Refresh from employee records?"
          description={`The people and their salaries are copied again from the employee records as they are now. People who no longer belong to this pay period are removed, unless they have inputs. Inputs are kept.${r.computedAt ? ' The pay worked out (days and amounts) is removed - work out pay again afterwards.' : ''}`}
          confirm={refresh.isPending ? 'Refreshing…' : 'Refresh'}
          pending={refresh.isPending}
          onConfirm={() => refresh.mutate({ runId: id, expectedRefreshedAt: r.peopleRefreshedAt }, { onError: () => setRefreshing(false) })}
          onClose={() => { if (!refresh.isPending) setRefreshing(false) }}
        />
      )}
      {refresh.error && <FormError error={refresh.error} />}
      {sending && r && (
        <ConfirmDialog
          title={r.settlement ? `Send the final settlement of ${r.settlement.employee?.name ?? 'the leaver'} for approval?` : `Send ${monthLabel(r.payMonth)} · ${r.company.code} for approval?`}
          description={SEND_NOTE}
          confirm={send.isPending ? 'Sending…' : SEND_LABEL}
          pending={send.isPending}
          onConfirm={() => send.mutate({ runId: id }, { onError: () => setSending(false) })}
          onClose={() => { if (!send.isPending) setSending(false) }}
        />
      )}
      {send.error && <FormError error={send.error} />}
      {withdrawing && r?.approval && (
        <ConfirmDialog
          title="Withdraw it from approval?"
          description="The request is cancelled and the run is a draft again - send it again when it is ready."
          confirm={withdraw.isPending ? 'Withdrawing…' : 'Withdraw'}
          pending={withdraw.isPending}
          onConfirm={() => withdraw.mutate({ id: r.approval!.requestId }, { onError: () => setWithdrawing(false) })}
          onClose={() => { if (!withdraw.isPending) setWithdrawing(false) }}
        />
      )}
      {withdraw.error && <FormError error={withdraw.error} />}
      {removing && r && (
        <ConfirmDialog
          title={r.settlement ? 'Remove this settlement?' : 'Remove this run of held salaries?'}
          description={r.kind === 'HELD' ? 'The run, its pay and the amounts typed on it are removed. Its people are held again, as before - pay them later in a new run, or with the next month.' : "The settlement, its pay and the amounts typed on it are removed. That month's regular draft takes the leaver back (work its pay out again). Make a new settlement when it is needed - for a changed leaving date, for example."}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ runId: id }, { onError: () => setRemoving(false) })}
          onClose={() => { if (!remove.isPending) setRemoving(false) }}
        />
      )}
      {remove.error && <FormError error={remove.error} />}
    </div>
  )
}
