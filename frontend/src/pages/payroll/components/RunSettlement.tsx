import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, X } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SettlementSkeleton } from '@/components/skeletons/payroll/SettlementSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, formatDoneBy, formatMoney, noticeText } from '@/lib/utils'
import {
  CLEARANCE_NOTE,
  CLEARANCE_TITLE,
  LEAVE_BALANCE_TITLE,
  NO_SALARY_DAYS_NOTE,
  SETTLEMENT_FACT_LABELS,
  SETTLEMENT_ITEM_COLUMNS,
  SETTLEMENT_ITEM_WIDTHS,
  SETTLEMENT_ITEMS_TITLE,
  SETTLEMENT_NOTE,
  SETTLEMENT_ROLE,
  SETTLEMENT_ROLE_MISSING,
  SETTLEMENT_TITLE,
  dayCount,
} from './payroll-labels'
import { RunPanel } from './RunPanel'

const inr = (amount: number | null | undefined) => (amount === null || amount === undefined ? '—' : formatMoney(amount, 'INR'))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// A final settlement's own tab (payroll stage 7, approved by the user 2026-11-29): the leaver and the facts HR types the
// leaving items from, each leaving item (typed as the run's inputs on its component - the notice recovery up to what the
// settlement pays other than gratuity, the rest owed), and the notice and clearance - sending waits for the clearance.
// Amounts need Salary View over the whole company too; changes need Payroll Edit over it while the run is a draft.
export function RunSettlement({ runId }: { runId: number }) {
  const query = useQuery(orpc.payroll.settlements.get.queryOptions({ input: { runId } }))
  const queryClient = useQueryClient()
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
  const [typing, setTyping] = useState<{ componentId: number; name: string } | null>(null)
  const [removing, setRemoving] = useState<{ id: number; name: string } | null>(null)
  const [editing, setEditing] = useState(false)
  const remove = useMutation({ ...orpc.payroll.inputs.delete.mutationOptions(), onSuccess: () => setRemoving(null), onSettled: reload })
  const s = query.data
  if (query.isPending) return <SettlementSkeleton label="Loading the settlement" />
  if (!s) return <FormError error={query.error} />
  const service = s.service ? [plural(s.service.years, 'year'), plural(s.service.months, 'month'), plural(s.service.days, 'day')].join(' ') : '—'
  const facts = [
    formatDate(s.leavingDate),
    formatDate(s.dateOfJoining),
    service,
    s.notice.period === null ? '—' : `${noticeText(s.notice.period)} (${s.notice.confirmed ? 'confirmed' : 'probation'})`,
    dayCount(s.salaryDays),
    s.seesAmounts ? inr(s.pfWagesMonthly) : '—',
  ]
  return (
    <div className="space-y-3">
      <RunPanel title={SETTLEMENT_TITLE} hint={SETTLEMENT_NOTE} sub={s.employee ? `${s.employee.name} · ${s.employee.employeeCode}` : '—'}>
        {s.leavingDateChanged && (
          <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">
            The leaving date is now {s.leavingDateNow ? formatDate(s.leavingDateNow) : 'empty'} - remove this settlement and make it again for the new date.
          </p>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 2xl:grid-cols-6">
          {SETTLEMENT_FACT_LABELS.map((label, i) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 text-base break-words tabular-nums">{facts[i]}</dd>
            </div>
          ))}
        </dl>
        {s.salaryDays === 0 && <p className="text-xs text-muted-foreground">{NO_SALARY_DAYS_NOTE}</p>}
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{LEAVE_BALANCE_TITLE}</p>
          <p className="text-sm tabular-nums">{s.leaveBalances.length ? s.leaveBalances.map((l) => `${l.code} ${dayCount(l.days)}`).join(' · ') : 'No leave balance'}</p>
        </div>
      </RunPanel>

      <RunPanel title={SETTLEMENT_ITEMS_TITLE}>
        <div>
          <Table aria-label={SETTLEMENT_ITEMS_TITLE} className="run-stack table-fixed text-[13px] sm:min-w-[640px]">
            <TableHeader>
              <TableRow>{SETTLEMENT_ITEM_COLUMNS.map((h, i) => <TableHead key={i} style={{ width: SETTLEMENT_ITEM_WIDTHS[i] }} className={cn(i > 0 && 'text-right')}>{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {s.items.map((item) => (
                <TableRow key={item.role}>
                  <TableCell className="align-top">
                    <p className="flex items-center gap-1 font-medium">
                      {SETTLEMENT_ROLE[item.role][0]}
                      <InfoTip label={`About ${SETTLEMENT_ROLE[item.role][0].toLowerCase()}`} className="-my-1.5">{SETTLEMENT_ROLE[item.role][1]}</InfoTip>
                    </p>
                    {!item.component && <p className="text-xs whitespace-normal text-warning-ink">{SETTLEMENT_ROLE_MISSING}</p>}
                  </TableCell>
                  <TableCell data-label={SETTLEMENT_ITEM_COLUMNS[1]} className="text-right align-top tabular-nums">
                    {item.inputs.length === 0 ? '—' : item.inputs.map((input) => (
                      <p key={input.id} className="flex flex-row-reverse items-center gap-1" title={input.note}>
                        <span>{inr(input.amount)}</span>
                        {s.canChange && (
                          <button type="button" className="-my-2 grid size-9 place-items-center rounded-full text-muted-foreground outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Remove ${inr(input.amount)} - ${input.note}`} onClick={() => setRemoving({ id: input.id, name: SETTLEMENT_ROLE[item.role][0] })}>
                            <X className="size-3.5" aria-hidden />
                          </button>
                        )}
                      </p>
                    ))}
                  </TableCell>
                  <TableCell data-label={SETTLEMENT_ITEM_COLUMNS[2]} className="text-right align-top tabular-nums">{item.worked === null ? '—' : inr(item.worked)}</TableCell>
                  <TableCell data-label={SETTLEMENT_ITEM_COLUMNS[3]} className="text-right align-top tabular-nums">{item.role === 'NOTICE_RECOVERY' && item.owed ? <span className="text-negative-ink">{inr(item.owed)}</span> : '—'}</TableCell>
                  <TableCell data-corner className="text-right align-top">
                    {s.canChange && item.component && s.personId && (
                      <Button size="sm" variant="secondary" className="h-9 gap-1 rounded-full px-3.5" onClick={() => setTyping({ componentId: item.component!.id, name: SETTLEMENT_ROLE[item.role][0] })}>
                        <Plus className="size-3.5" aria-hidden />Add<span className="sr-only"> the {SETTLEMENT_ROLE[item.role][0].toLowerCase()} amount</span>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {!s.seesAmounts && <p className="text-xs text-muted-foreground">The amounts need Salary View over the whole company as well.</p>}
        <FormError error={remove.error} />
      </RunPanel>

      <RunPanel
        title={CLEARANCE_TITLE}
        actions={
          s.canChange && (
            <Button size="sm" variant="secondary" className="h-9 gap-1.5 rounded-full px-4" onClick={() => setEditing(true)}>
              <Pencil className="size-3.5" aria-hidden />Edit
            </Button>
          )
        }
      >
        <p className="text-sm">Notice not served: {s.notice.daysShort ? plural(s.notice.daysShort, 'day') : 'none recorded'}</p>
        {s.clearance ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Pill tone="positive" className="py-0.5">Cleared</Pill>
            <span>{s.clearance.note}</span>
            <span className="text-xs text-muted-foreground">{formatDoneBy(s.clearance.at, s.clearance.by)}</span>
          </p>
        ) : (
          <p className="flex flex-wrap items-center gap-2 text-sm"><Pill tone="warning" className="py-0.5">Not cleared yet</Pill><span className="text-xs text-muted-foreground">{CLEARANCE_NOTE}</span></p>
        )}
      </RunPanel>

      {typing && s.personId && <ItemDialog runId={runId} personId={s.personId} item={typing} close={() => setTyping(null)} saved={() => { setTyping(null); reload() }} />}
      {editing && <ClearanceDialog settlement={s} close={() => setEditing(false)} saved={() => { setEditing(false); reload() }} />}
      {removing && (
        <ConfirmDialog
          title={`Remove this ${removing.name.toLowerCase()} amount?`}
          description="The amount typed is removed from the settlement - work out pay again afterwards."
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ runId, id: removing.id }, { onError: () => setRemoving(null) })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </div>
  )
}

// Types one leaving item's amount (an input on its component, with why)
function ItemDialog({ runId, personId, item, close, saved }: { runId: number; personId: number; item: { componentId: number; name: string }; close: () => void; saved: () => void }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const save = useMutation({ ...orpc.payroll.inputs.create.mutationOptions(), onSuccess: saved })
  const value = Number(amount)
  const valid = amount !== '' && value > 0 && /^\d+(\.\d{1,2})?$/.test(amount) && note.trim().length >= 2
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={(!!amount || !!note) && !save.isSuccess} className="sm:max-w-md">
      <DialogHeader><DialogTitle>Type the {item.name.toLowerCase()}</DialogTitle><DialogDescription>Kept on the settlement with why - work out pay again afterwards.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate({ runId, personId, salaryComponentId: item.componentId, amount: value, note: note.trim() }) }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="settlement-amount">Amount (₹)</Label><Input id="settlement-amount" className="h-9" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="settlement-note">Why</Label><Textarea id="settlement-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="How it was worked out" /></div>
        </fieldset>
        <FormError error={save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}

type Settlement = { runId: number; notice: { daysShort: number | null }; clearance: { note: string | null } | null; updatedAt: Date }

// The notice days short and the clearance with its remarks
function ClearanceDialog({ settlement, close, saved }: { settlement: Settlement; close: () => void; saved: () => void }) {
  const initial = { days: settlement.notice.daysShort ? String(settlement.notice.daysShort) : '', cleared: !!settlement.clearance, note: settlement.clearance?.note ?? '' }
  const [days, setDays] = useState(initial.days)
  const [cleared, setCleared] = useState(initial.cleared)
  const [note, setNote] = useState(initial.note)
  const save = useMutation({ ...orpc.payroll.settlements.update.mutationOptions(), onSuccess: saved })
  const daysValid = days === '' || (/^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 366)
  const valid = daysValid && (!cleared || note.trim().length > 0)
  const dirty = days !== initial.days || cleared !== initial.cleared || note !== initial.note
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={dirty && !save.isSuccess} className="sm:max-w-md">
      <DialogHeader><DialogTitle>{CLEARANCE_TITLE}</DialogTitle><DialogDescription>{CLEARANCE_NOTE}</DialogDescription></DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid && !save.isPending) save.mutate({ runId: settlement.runId, noticeDaysShort: days === '' ? null : Number(days), clearance: cleared ? { note: note.trim() } : null, expectedUpdatedAt: settlement.updatedAt })
        }}
      >
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="settlement-days-short">Notice days not served</Label><Input id="settlement-days-short" className="h-9 w-32" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} placeholder="None" /></div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={cleared} onCheckedChange={(value) => setCleared(value === true)} />Clearance done</label>
          {cleared && <div className="space-y-1.5"><Label htmlFor="settlement-clearance">What was cleared</Label><Textarea id="settlement-clearance" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Assets returned, dues checked by each department" /></div>}
        </fieldset>
        {!daysValid && <p role="alert" className="text-sm text-negative-ink">Type the days as a whole number from 1 to 366, or leave it empty.</p>}
        <FormError error={save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!valid || !dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
