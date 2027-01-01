import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, Calculator, CircleAlert } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { Pill } from '@/components/Pill'
import { RunHeadlineSkeleton, RunPaySkeleton, RunStepsSkeleton, RunTitleSkeleton } from '@/components/skeletons/payroll/PayrollRunSkeleton'
import { RunMonthCloseSkeleton } from '@/components/skeletons/payroll/RunMonthCloseSkeleton'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { RunArrears } from './components/RunArrears'
import { RunChecks } from './components/RunChecks'
import { RunCompare } from './components/RunCompare'
import { RunHeadline } from './components/RunHeadline'
import { RunHeld } from './components/RunHeld'
import { RunHeldList } from './components/RunHeldList'
import { RunInputs } from './components/RunInputs'
import { RunMonthClose } from './components/RunMonthClose'
import { RunNotes } from './components/RunNotes'
import { RunPanel } from './components/RunPanel'
import { RunPay } from './components/RunPay'
import { RunPeople } from './components/RunPeople'
import { RunSettlement } from './components/RunSettlement'
import { RunSteps } from './components/RunSteps'
import { RunTools } from './components/RunTools'
import { RunVariance } from './components/RunVariance'
import { COMPUTE_LABEL, FINAL_NOTE, HELD_RUN_TABS, OFFCYCLE_RUN_TABS, RUN_KIND, RUN_TABS, SEND_LABEL, SEND_NOTE, SETTLEMENT_RUN_TABS, SETTLEMENT_TITLE, monthLabel, runNeed } from './components/payroll-labels'
import { count } from './components/payroll-month'
import { flagOf, otherBlockers, planOf } from './components/run-steps'
import './components/payroll-desk.css'

// One pay run: its people with the salary in force on each day of the pay period (a copy, refreshed from the employee
// records while it is a draft), the month's inputs (stage 2), and "Work out pay" (stage 3): each person's paid and unpaid
// days from the locked attendance and what they earned, deductions and net (stage 4); Checks and "Send for approval"
// (stage 5: the approval service decides; approved = final, never to change); the salary register and, on a final run,
// releasing the payslips (stage 6); a leaver's final settlement is a run of its own with a Settlement tab first (stage 7).
// Payroll: View over the whole company;
// changes need Payroll: Edit over the whole company. Salary figures also need Salary: View over the whole company.
// Redesigned 2027-01-02 as the Payroll page is (the user, Crextio as the reference): the run's people as a strip with its
// figures; on the left its steps on the one charcoal card - the next one lit, with the page's one gold button - whoever is
// held, and what is good to know; on the right its pay and the tabs. Everything else it offers is in "Run tools".
export function PayrollRunPage() {
  const { id: rawId } = useParams()
  const id = Number(rawId)
  const valid = Number.isSafeInteger(id) && id > 0
  const [params, setParams] = useSearchParams()
  const tabsRow = useRef<HTMLDivElement>(null)
  const side = useTallSticky()
  const [refreshing, setRefreshing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const navigate = useNavigate()
  const [sending, setSending] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const { ready, can, coversWhole, coversGroup } = useAccess()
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
  const removed = { onSuccess: () => { void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }); navigate('/manage/payroll') } }
  const removeSettlement = useMutation({ ...orpc.payroll.settlements.remove.mutationOptions(), ...removed })
  // held salaries paid in a run of their own (2026-12-31): removed, its people are held again
  const removeHeld = useMutation({ ...orpc.payroll.held.remove.mutationOptions(), ...removed })
  const r = run.data
  const remove = r?.kind === 'HELD' ? removeHeld : removeSettlement

  // stage 7: a settlement's tabs start with Settlement (its links ask for that tab, so its page loads it at once); a regular
  // run's People loads with the header, never after it
  const asked = params.get('tab')
  // (while the run loads, any tab of either kind of run is taken as asked - Variance and Compare are a regular run's
  // only - so the page opens on the tab the address names, never on People first)
  const tabs = r ? (r.kind === 'SETTLEMENT' ? SETTLEMENT_RUN_TABS : r.kind === 'BONUS' || r.kind === 'SUPPLEMENTARY' ? OFFCYCLE_RUN_TABS : r.kind === 'HELD' ? HELD_RUN_TABS : RUN_TABS) : asked === 'settlement' ? SETTLEMENT_RUN_TABS : RUN_TABS
  const tab = asked && (r ? tabs : [...SETTLEMENT_RUN_TABS, ...RUN_TABS]).some((t) => t.value === asked) ? asked : r?.kind === 'SETTLEMENT' ? 'settlement' : 'people'
  const change = (values: Record<string, string | null>) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      for (const [key, value] of Object.entries(values)) if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })
  // a step, a figure or a note opened a tab: once its address is the page's, bring the tabs up when they are not on the
  // screen and move the focus to the tab now open
  const { key } = useLocation()
  const revealing = useRef(false)
  const reveal = () => { revealing.current = true }
  useEffect(() => {
    if (!revealing.current) return
    revealing.current = false
    const frame = requestAnimationFrame(() => {
      const row = tabsRow.current
      if (!row) return
      const { top } = row.getBoundingClientRect()
      if (top < 80 || top > window.innerHeight / 2) row.scrollIntoView({ block: 'start' })
      row.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [key])

  const edits = r ? r.canChange : ready && can('PAYROLL', 'WRITE')
  const money = !ready || can('SALARY')
  const pays = ready && (r ? !!r.payments || coversWhole('PAYROLL_PAYMENTS', 'READ', { companyId: r.company.id }) : can('PAYROLL_PAYMENTS'))
  const plan = r && planOf(r, { pays, seesLock: ready && coversGroup('PAYROLL_MONTH_LOCK', 'READ') })
  const work = () => r && compute.mutate({ runId: id, expectedComputedAt: r.computedAt })
  const counts: Record<string, number | undefined> = { inputs: r?.inputs, checks: r?.openWarnings }
  const notices = r ? [r.classificationNotice, r.settlement?.leavingDateChanged ? 'The leaving date changed after this settlement was made - remove the settlement (Run tools) and make it again.' : null, ...otherBlockers(r).filter((b) => !r.settlement?.leavingDateChanged || !b.startsWith('The leaving date changed')).map((b) => `Before sending: ${b}.`)].filter((n): n is string => !!n) : []
  const kind = r && r.kind !== 'REGULAR' && r.kind !== 'SETTLEMENT' ? RUN_KIND[r.kind] : null
  const need = r && (plan?.waits ? ({ label: plan.waits, tone: 'warning' } as const) : runNeed({ ...r, payslipsReleasedAt: r.payslips?.releasedAt ?? null }))

  // what the run pays, on the tab it opens on - a settlement's own, else People
  const pay = r ? <RunPay run={r} /> : <RunPaySkeleton money={money} />

  return (
    <div className="home-dashboard payroll-desk space-y-4">
      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/manage/payroll" aria-label="Back to payroll runs" title="Back to payroll runs" className="grid size-10 shrink-0 place-items-center rounded-full bg-card shadow-card transition-colors outline-none hover:bg-hero hover:text-hero-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft className="size-4" aria-hidden />
            </Link>
            {r && need ? (
              <div className="min-w-0">
                <h1 data-long={(r.settlement?.employee?.name.length ?? 0) > 28 || undefined} className="payroll-title flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  {r.settlement ? SETTLEMENT_TITLE : monthLabel(r.payMonth)}
                  <span className="text-muted-foreground">{r.settlement ? (r.settlement.employee?.name ?? '—') : r.company.code}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-base tracking-normal">
                    {kind && <Pill tone="neutral">{kind}</Pill>}
                    <Pill tone={need.tone}>{need.label}</Pill>
                    {r.status === 'FINALISED' && <InfoTip label="About a final run">{FINAL_NOTE}</InfoTip>}
                  </span>
                </h1>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {r.settlement ? `${monthLabel(r.payMonth)} · ${r.company.name} · left ${formatDate(r.settlement.leavingDate)}` : `${r.company.name} · pays ${formatDate(r.payFrom)} – ${formatDate(r.payTo)}`}
                </p>
              </div>
            ) : (
              valid && run.isPending && <RunTitleSkeleton />
            )}
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {r?.canChange && !plan?.litPay && (
              <Button variant="secondary" className="h-10 rounded-full bg-card px-4 shadow-card hover:bg-surface-2" disabled={!plan?.locked || compute.isPending} title={plan?.locked ? undefined : 'The attendance month is not locked yet'} onClick={work}>
                <Calculator aria-hidden />
                {compute.isPending ? 'Working out…' : COMPUTE_LABEL}
              </Button>
            )}
            {r && (
              <RunTools
                run={r}
                onRefresh={() => setRefreshing(true)}
                onWithdraw={r.status === 'IN_APPROVAL' && r.approval && ready && can('PAYROLL', 'WRITE') ? () => setWithdrawing(true) : undefined}
                onRemove={r.canChange && (r.settlement || r.kind === 'HELD') ? () => setRemoving(true) : undefined}
              />
            )}
          </div>
        </div>
        {r ? <RunHeadline run={r} onReveal={reveal} /> : valid && run.isPending && tab !== 'settlement' && <RunHeadlineSkeleton />}
      </header>
      {!valid && <p role="alert" className="text-sm text-negative-ink">This is not a payroll run address.</p>}
      <FormError error={run.error ?? compute.error ?? refresh.error ?? send.error ?? withdraw.error ?? remove.error} />
      {valid && !run.error && (
        // two columns from a laptop, the left one staying in view beside a long list; one column below, what is good to know last
        <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[21rem_minmax(0,1fr)] xl:items-start">
          <div ref={side} className="contents xl:sticky xl:flex xl:flex-col xl:gap-4">
            {r && plan ? <RunSteps run={r} plan={plan} computing={compute.isPending} onCompute={work} onSend={() => setSending(true)} onReveal={reveal} className="order-2 xl:order-none" /> : <RunStepsSkeleton kind={tab === 'settlement' ? 'SETTLEMENT' : 'REGULAR'} pays={pays} className="order-2 xl:order-none" />}
            {r && <RunHeld run={r} onReveal={reveal} className="order-3 xl:order-none" />}
            {r && <RunNotes run={r} onReveal={reveal} className="order-5 xl:order-none" />}
          </div>
          <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
            {notices.length > 0 && (
              <div role="status" className="order-1 space-y-1 rounded-[1.25rem] bg-warning/12 px-4 py-3 text-sm text-warning-ink xl:order-none">
                {notices.map((n) => (
                  <p key={n} className="flex items-start gap-2">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {n}
                      {n.includes('refresh the run') && r?.canChange && <> <button type="button" className="font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setRefreshing(true)}>Refresh now</button></>}
                    </span>
                  </p>
                ))}
              </div>
            )}
            <Tabs value={tab} onValueChange={(value) => change({ tab: String(value), show: null, held: null })} className="order-4 min-w-0 gap-0 xl:order-none">
              <div ref={tabsRow} className="scroll-mt-24">
                <PillTabsList aria-label="Payroll run sections">
                  {tabs.map((t) => (
                    <PillTabsTrigger key={t.value} value={t.value} className="gap-1.5">
                      {t.label}
                      <Count n={counts[t.value]} of={t.value} />
                    </PillTabsTrigger>
                  ))}
                </PillTabsList>
              </div>
              <div className="run-tabs mt-3">
                <TabsContent value="settlement" className="space-y-3">{pay}<RunSettlement runId={id} /></TabsContent>
                <TabsContent value="people" className="space-y-3">{pay}{r?.classificationsVerified === false ? <RunPanel label="People of the run">{flagOf(params.get('show')) === 'MANUAL_HOLD' ? <RunHeldList run={r} /> : <EmptyState className="py-6" title="Nobody is listed" hint={r.status === 'DRAFT' ? 'Work out pay again to list the people with their pay.' : 'This run was approved before its pay lines were classified.'} />}</RunPanel> : <RunPeople runId={id} run={r} canChange={edits} flag={flagOf(params.get('show'))} onFlag={(show) => change({ tab: 'people', show: show || null, held: null })} money={r ? !r.salaryHidden : money} />}</TabsContent>
                <TabsContent value="inputs"><RunInputs runId={id} canChange={edits} inputsClosedAt={r?.inputsClosedAt} inputsClosedBy={r?.inputsClosedBy} reopenReason={r?.inputsReopenReason} /></TabsContent>
                <TabsContent value="arrears">{r?.kind !== 'BONUS' && r?.kind !== 'SUPPLEMENTARY' && <RunArrears runId={id} />}</TabsContent>
                <TabsContent value="variance">{r?.kind !== 'SETTLEMENT' && r?.kind !== 'HELD' && <RunVariance runId={id} computed={!!r?.computedAt} />}</TabsContent>
                {/* the cut-over: the old payroll's salary register against what this run worked out */}
                <TabsContent value="compare">{r?.kind !== 'SETTLEMENT' && r?.kind !== 'HELD' && <RunCompare runId={id} computed={r ? !!r.computedAt : null} canChange={!!r?.canChange} />}</TabsContent>
                <TabsContent value="checks"><RunChecks runId={id} mayChange={edits} /></TabsContent>
                {/* closing the company's pay month - its runs, salary payments and statutory deposits together */}
                <TabsContent value="close">{r ? <RunMonthClose companyId={r.company.id} payMonth={r.payMonth} runStatus={r.status} /> : <RunMonthCloseSkeleton />}</TabsContent>
              </div>
            </Tabs>
          </div>
        </div>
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
    </div>
  )
}

// a tab's count, on the open tab and the others alike
function Count({ n, of }: { n: number | undefined; of: string }): ReactNode {
  if (!n) return null
  return (
    <span aria-label={of === 'checks' ? `${count(n)} to acknowledge` : count(n)} className="grid min-w-5 place-items-center rounded-full bg-current/15 px-1.5 text-xs leading-5 font-medium tabular-nums">
      {count(n)}
    </span>
  )
}

// A column beside a longer one stays in view: it sticks below the top bar when it fits the screen, else once its end is
// reached - so it never has a part that cannot be seen
function useTallSticky() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const place = () => { el.style.top = `${Math.min(96, window.innerHeight - el.offsetHeight - 24)}px` }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [])
  return ref
}
