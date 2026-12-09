import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { PairsSkeleton } from '@/components/skeletons/common/PairsSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { usePortal } from '@/hooks/usePortal'
import { type client, orpc } from '@/lib/orpc'
import { errorMessage, formatDate, formatMoney, todayDay, toDateInput } from '@/lib/utils'
import { LEDGER_TITLE, METHOD, MODE, MONTH, RECOVERY_KIND, SCHEDULE_TITLE, STATUS } from '../loan-labels'

type Loan = Awaited<ReturnType<typeof client.loans.get>>
type Action = 'disburse' | 'pause' | 'prepay' | 'writeOff' | 'cancel'
const inr = (amount: number) => formatMoney(amount, 'INR')
const FACTS = ['Kind', 'Amount', 'Instalment', 'First instalment', 'Paid out', 'Repaid', 'Interest paid', 'Still owed', 'Why'] as const

// One loan: its terms, where it stands, the ledger and what is still to come - and, for someone with Payroll Edit over the
// employee's whole company (never the borrower), what HR does with it: how it is paid out, the pay-out outside payroll, a
// paused month, an early payment, cancelling, writing off.
export function LoanDrawer({ id, close }: { id: number; close: () => void }) {
  const query = useQuery(orpc.loans.get.queryOptions({ input: { id } }))
  const queryClient = useQueryClient()
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.loans.key() })
  const [action, setAction] = useState<Action | null>(null)
  const { to } = usePortal()
  const mode = useMutation({ ...orpc.loans.setMode.mutationOptions(), onSettled: reload })
  const unpause = useMutation({ ...orpc.loans.unpause.mutationOptions(), onSettled: reload })
  // a loan brought over by mistake: cancelled and kept as a record, while nothing has been recovered on it here
  const [takingBack, setTakingBack] = useState(false)
  const takeBack = useMutation({ ...orpc.loans.takeBack.mutationOptions(), onSuccess: () => { setTakingBack(false); reload() } })
  const l = query.data
  const facts = l
    ? [
        `${l.type.name} · ${METHOD[l.type.method]}${l.interestRatePercent ? ` · ${l.interestRatePercent}% a year` : ''}`,
        inr(l.amount),
        `${inr(l.instalment)} × ${l.instalments}`,
        MONTH.format(l.firstRecoveryMonth),
        l.disbursedOn ? `${formatDate(l.disbursedOn)} · ${l.disbursementReference ?? ''}` : l.disbursedInRun ? `With the pay run of ${MONTH.format(l.disbursedInRun.payMonth)}${l.disbursedInRun.approved ? '' : ' (not approved yet)'}` : l.status === 'APPROVED' ? `Not yet - ${MODE[l.disbursalMode]}` : '—',
        inr(l.repaid),
        inr(l.interestPaid),
        inr(l.outstanding),
        l.reason,
      ]
    : []
  return (
    <FormDrawer onClose={close} title={l ? `${l.employee?.name ?? ''} · ${l.employee?.employeeCode ?? ''}` : 'Loan'} description={l ? `${l.company.code} · asked ${formatDate(l.askedOn)}${l.askedBy ? ` by ${l.askedBy.name}` : ''}` : undefined} width={520}>
      <FormError error={query.error ?? mode.error ?? unpause.error} />
      {query.isPending ? (
        <PairsSkeleton labels={[...FACTS]} label="Loading the loan" />
      ) : l && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={STATUS[l.status][1]}>{STATUS[l.status][0]}</Pill>
            {l.approval && l.status === 'REQUESTED' && <span className="text-xs text-muted-foreground">{l.approval.held ? `Held: ${l.approval.held}` : l.approval.step ? `Step ${l.approval.step.stepNo} of ${l.approval.step.of}: ${l.approval.step.who}` : ''}</span>}
            {l.approval && <Link to={`${to('/approvals')}?request=${l.approval.requestId}`} className="text-xs underline underline-offset-4">Open the approval</Link>}
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
            {FACTS.map((label, i) => (
              <div key={label} className={label === 'Kind' || label === 'Why' || label === 'Paid out' ? 'col-span-2 min-w-0' : 'min-w-0'}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words tabular-nums">{facts[i]}</dd>
              </div>
            ))}
          </dl>
          {l.canManage && (l.status === 'APPROVED' || l.status === 'ACTIVE') && (
            <div className="flex flex-wrap gap-2">
              {l.status === 'APPROVED' && (
                <>
                  <Button size="sm" variant="secondary" className="rounded-full" disabled={mode.isPending} onClick={() => mode.mutate({ id, disbursalMode: l.disbursalMode === 'WITH_SALARY' ? 'OUTSIDE_PAYROLL' : 'WITH_SALARY' })}>
                    {l.disbursalMode === 'WITH_SALARY' ? 'Pay outside payroll instead' : 'Pay with salary instead'}
                  </Button>
                  {l.disbursalMode === 'OUTSIDE_PAYROLL' && <Button size="sm" variant="gold" className="rounded-full" onClick={() => setAction('disburse')}>Record it paid out</Button>}
                  <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setAction('cancel')}>Cancel the loan</Button>
                </>
              )}
              <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setAction('pause')}>Pause a month</Button>
              {l.status === 'ACTIVE' && (
                <>
                  <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setAction('prepay')}>Record a payment</Button>
                  {!l.writeOff && <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setAction('writeOff')}>Ask to write off</Button>}
                  {!!l.sourceReference && l.recoveries.every((r) => r.kind === 'OPENING') && <Button size="sm" variant="secondary" className="rounded-full" onClick={() => { takeBack.reset(); setTakingBack(true) }}>Take back the loan</Button>}
                </>
              )}
            </div>
          )}
          {l.writeOff && l.status === 'ACTIVE' && (
            <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">
              A write-off of what is owed is waiting for approval: {l.writeOff.reason}.{' '}
              <Link to={`${to('/approvals')}?request=${l.writeOff.requestId}`} className="underline underline-offset-4">Open the approval</Link>
            </p>
          )}
          {l.pauses.length > 0 && (
            <section className="space-y-1">
              <h3 className="text-xs text-muted-foreground">Paused months</h3>
              {l.pauses.map((p) => (
                <p key={p.payMonth.getTime()} className="flex flex-wrap items-center gap-2">
                  <span className="tabular-nums">{MONTH.format(p.payMonth)}</span><span className="text-xs text-muted-foreground">{p.reason}{p.by ? ` · ${p.by.name}` : ''}</span>
                  {l.canManage && <button type="button" className="text-xs underline underline-offset-4" disabled={unpause.isPending} onClick={() => unpause.mutate({ id, payMonth: p.payMonth })}>Take back</button>}
                </p>
              ))}
            </section>
          )}
          <section className="space-y-1">
            <h3 className="text-xs text-muted-foreground">{LEDGER_TITLE}</h3>
            {l.recoveries.length === 0 ? <p className="text-muted-foreground">Nothing yet.</p> : l.recoveries.map((r) => (
              <p key={r.id} className="flex flex-wrap justify-between gap-x-3 tabular-nums">
                <span>{RECOVERY_KIND[r.kind]} <span className="text-xs text-muted-foreground">{r.payMonth ? MONTH.format(r.payMonth) : r.recoveredOn ? formatDate(r.recoveredOn) : ''}{r.reference ? ` · ${r.reference}` : ''}{r.note ? ` · ${r.note}` : ''}</span></span>
                <span>{inr(r.principal)}{r.interest ? ` + ${inr(r.interest)} interest` : ''}</span>
              </p>
            ))}
          </section>
          {l.schedule.length > 0 && (
            <section className="space-y-1">
              <h3 className="text-xs text-muted-foreground">{SCHEDULE_TITLE}</h3>
              <div className="max-h-56 overflow-y-auto pr-1">
                {l.schedule.map((s) => (
                  <p key={s.payMonth.getTime()} className="flex justify-between gap-3 tabular-nums">
                    <span>{MONTH.format(s.payMonth)}</span>
                    <span>{inr(s.principal)}{s.interest ? ` + ${inr(s.interest)}` : ''} <span className="text-xs text-muted-foreground">· owed after {inr(s.balance)}</span></span>
                  </p>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      {action && l && <ActionDialog loan={l} action={action} close={() => setAction(null)} saved={() => { setAction(null); reload() }} />}
      {takingBack && l && (
        <ReasonDialog
          title="Take back this loan?"
          description="For a loan brought over by mistake. It is cancelled and kept as a record; nothing was recovered on it here."
          label="Why it is taken back"
          confirm="Take back"
          required
          pending={takeBack.isPending}
          error={takeBack.error ? errorMessage(takeBack.error) : null}
          onConfirm={(reason) => takeBack.mutate({ id, reason: reason ?? '' })}
          onClose={() => { if (!takeBack.isPending) setTakingBack(false) }}
        />
      )}
    </FormDrawer>
  )
}

const TITLES: Record<Action, [string, string]> = {
  disburse: ['Record the loan paid out', 'The day finance paid it and the bank reference. Instalments start from its first recovery month after this.'],
  pause: ['Pause a month', 'No instalment is taken in that pay month; the loan ends a month later.'],
  prepay: ['Record a payment', 'Money the employee paid back outside payroll - at most what is still owed.'],
  writeOff: ['Ask to write off what is owed', 'It goes for approval (the "Loan write-off" chain). Once approved, what is still owed then is given up and the loan closed. Say why.'],
  cancel: ['Cancel the loan', 'The approved loan will not be paid out.'],
}

// One small form per action on a loan
function ActionDialog({ loan, action, close, saved }: { loan: Loan; action: Action; close: () => void; saved: () => void }) {
  const today = toDateInput(todayDay())
  const [day, setDay] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [amount, setAmount] = useState('')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const options = { onSuccess: saved }
  const disburse = useMutation({ ...orpc.loans.disburse.mutationOptions(), ...options })
  const pause = useMutation({ ...orpc.loans.pause.mutationOptions(), ...options })
  const prepay = useMutation({ ...orpc.loans.prepay.mutationOptions(), ...options })
  const writeOff = useMutation({ ...orpc.loans.writeOff.mutationOptions(), ...options })
  const cancel = useMutation({ ...orpc.loans.cancel.mutationOptions(), ...options })
  const running = { disburse, pause, prepay, writeOff, cancel }[action]
  const date = new Date(`${day}T00:00:00Z`)
  const amountValid = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 && Number(amount) <= loan.outstanding
  const valid = action === 'cancel' || (action === 'disburse' ? !!day && text.trim().length >= 2 : action === 'pause' ? /^\d{4}-\d{2}$/.test(month) && text.trim().length >= 2 : action === 'prepay' ? amountValid && !!day && text.trim().length >= 2 : text.trim().length >= 2)
  const submit = () => {
    if (action === 'disburse') disburse.mutate({ id: loan.id, disbursedOn: date, reference: text.trim() })
    else if (action === 'pause') pause.mutate({ id: loan.id, payMonth: new Date(`${month}-01T00:00:00Z`), reason: text.trim() })
    else if (action === 'prepay') prepay.mutate({ id: loan.id, amount: Number(amount), recoveredOn: date, reference: text.trim(), ...(note.trim() && { note: note.trim() }) })
    else if (action === 'writeOff') writeOff.mutate({ id: loan.id, note: text.trim() })
    else cancel.mutate({ id: loan.id })
  }
  return (
    <FormDialog onOpenChange={() => { if (!running.isPending) close() }} dirty={!!(amount || text || note) && !running.isSuccess} className="sm:max-w-md">
      <DialogHeader><DialogTitle>{TITLES[action][0]}</DialogTitle><DialogDescription>{TITLES[action][1]}</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !running.isPending) submit() }}>
        <fieldset disabled={running.isPending} className="space-y-4">
          {action === 'prepay' && <div className="space-y-1.5"><Label htmlFor="loan-act-amount">Amount (₹) - owed {formatMoney(loan.outstanding, 'INR')}</Label><Input id="loan-act-amount" className="h-9" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>}
          {(action === 'disburse' || action === 'prepay') && <div className="space-y-1.5"><Label htmlFor="loan-act-day">{action === 'disburse' ? 'Paid out on' : 'Paid on'}</Label><Input id="loan-act-day" className="h-9 w-44" type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} /></div>}
          {action === 'pause' && <div className="space-y-1.5"><Label htmlFor="loan-act-month">Pay month</Label><Input id="loan-act-month" className="h-9 w-44" type="month" min={today.slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></div>}
          {action !== 'cancel' && <div className="space-y-1.5"><Label htmlFor="loan-act-text">{action === 'disburse' ? 'Bank reference' : action === 'prepay' ? 'Receipt or bank reference' : 'Why'}</Label><Input id="loan-act-text" className="h-9" value={text} onChange={(e) => setText(e.target.value)} /></div>}
          {action === 'prepay' && <div className="space-y-1.5"><Label htmlFor="loan-act-note">Note (optional)</Label><Textarea id="loan-act-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>}
        </fieldset>
        <FormError error={running.error} />
        <DialogFooter><DialogCancel disabled={running.isPending} /><Button type="submit" disabled={!valid || running.isPending}>{running.isPending ? 'Saving…' : 'Confirm'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
