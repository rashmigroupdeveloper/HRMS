import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { EmployeePicker } from '@/components/EmployeePicker'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { type client, orpc } from '@/lib/orpc'
import { toDateInput } from '@/lib/utils'
import { type LeftOver, leftText, monthText, OUTSIDE_STATE } from '@/lib/paid-outside'

// The dialogs of "Paid outside HRMS" (the user, 2026-12-31) - used by its page and by the card on the employee's profile

type Entry = Awaited<ReturnType<typeof client.payroll.outside.person>>['entries'][number]

const monthOf = (text: string) => (/^\d{4}-\d{2}$/.test(text) ? new Date(`${text}-01T00:00:00Z`) : undefined)
const monthInput = (date: Date) => toDateInput(date).slice(0, 7)
const nextMonth = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))

// (a draft pay run may have changed with it, and an exit's settlement line)
function useDone(onClose: () => void) {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
    void queryClient.invalidateQueries({ queryKey: orpc.separations.key() })
    onClose()
  }
}

// What HRMS will not deduct or pay any more: HR settles it outside
export function LeftOverNote({ left, className = '' }: { left: LeftOver[]; className?: string }) {
  if (!left.length) return null
  return (
    <p className={`rounded-2xl bg-warning/15 px-3 py-2 text-sm text-warning-ink ${className}`}>
      Still open in HRMS: {leftText(left)}. Settle it outside - no pay run will.
    </p>
  )
}

// Puts someone outside from a pay month: pick the person (or the profile's own), the month and why
export function SetOutsideDialog({ person, payMonth, onClose }: { person?: { employeeCode: string; name: string }; payMonth: Date; onClose: () => void }) {
  const [code, setCode] = useState(person?.employeeCode ?? '')
  const [from, setFrom] = useState(monthInput(payMonth))
  const [reason, setReason] = useState('')
  const done = useDone(onClose)
  const now = useQuery({ ...orpc.payroll.outside.person.queryOptions({ input: { employeeCode: code } }), enabled: !!code })
  const save = useMutation(orpc.payroll.outside.set.mutationOptions({ onSuccess: done }))
  const fromMonth = monthOf(from)
  const open = now.data?.entries.find((e) => e.state !== 'BACK')
  const dirty = (!person && !!code) || !!reason.trim() || from !== monthInput(payMonth)
  return (
    <FormDialog dirty={dirty && !save.isSuccess} busy={save.isPending} className="rounded-3xl sm:max-w-md" onOpenChange={(next) => !next && onClose()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          {person ? `Pay ${person.name} outside HRMS` : 'Add someone paid outside HRMS'}
          <InfoTip label="What changes when someone is paid outside HRMS">
            <p>Attendance, leave, approvals, letters and everything else go on as before. Only payroll stops: no pay run, payslip, payment or final settlement here from that month.</p>
            <p className="mt-2">HRMS no longer works out PF, ESIC, professional tax or TDS for them. Whoever runs their payroll must deposit those.</p>
            <p className="mt-2">Months already sent for approval or approved do not change. A draft run is updated at once, and its pay must be worked out again.</p>
          </InfoTip>
        </DialogTitle>
      </DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (code && fromMonth && !save.isPending) save.mutate({ employeeCode: code, fromMonth, reason: reason.trim() }) }}>
        {!person && (
          <div className="space-y-1">
            <Label htmlFor="outside-person" className="text-xs text-muted-foreground">Employee *</Label>
            <EmployeePicker id="outside-person" value={code} onChange={(picked) => setCode(picked?.employeeCode ?? '')} />
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="outside-from" className="text-xs text-muted-foreground">First pay month paid outside *</Label>
          <Input id="outside-from" type="month" required min="2000-01" max="2100-12" className="h-9 rounded-xl" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="outside-reason" className="text-xs text-muted-foreground">Reason *</Label>
          <Textarea id="outside-reason" className="rounded-xl" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Paid by the parent company" />
        </div>
        {open && <p className="text-sm text-warning-ink">{OUTSIDE_STATE[open.state][0]} already, from {monthText(open.fromMonth)}.</p>}
        <LeftOverNote left={now.data?.left ?? []} />
        <FormError error={now.error ?? save.error} />
        <DialogFooter>
          <DialogCancel disabled={save.isPending} />
          <Button type="submit" variant="gold" disabled={!code || !fromMonth || reason.trim().length < 3 || !!now.error || save.isPending}>{save.isPending ? 'Saving…' : 'Pay outside HRMS'}</Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}

// Brings them back from a later pay month, or takes a planned return back
export function ComeBackDialog({ name, entry, payMonth, onClose }: { name: string; entry: Entry; payMonth: Date; onClose: () => void }) {
  // the pay month running now, or the first one after they went outside
  const first = nextMonth(entry.fromMonth)
  const start = monthInput(entry.backFrom ?? (first > payMonth ? first : payMonth))
  const [back, setBack] = useState(start)
  const done = useDone(onClose)
  const save = useMutation(orpc.payroll.outside.comeBack.mutationOptions({ onSuccess: done }))
  const backFrom = monthOf(back)
  const send = (month: Date | null) => save.mutate({ id: entry.id, backFrom: month, expectedUpdatedAt: entry.updatedAt })
  return (
    <FormDialog dirty={back !== start && !save.isSuccess} busy={save.isPending} className="rounded-3xl sm:max-w-md" onOpenChange={(next) => !next && onClose()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          Pay {name} in HRMS again
          <InfoTip label="What happens when HRMS pays them again">
            <p>They are in the pay run of the month you choose and every later one. The months outside are never paid here.</p>
            <p className="mt-2">If they come back during a tax year, enter what was paid and deducted outside as opening tax figures, so TDS is worked out on the whole year. Check their salary is up to date too.</p>
          </InfoTip>
        </DialogTitle>
        <DialogDescription>Outside from {monthText(entry.fromMonth)}</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (backFrom && !save.isPending) send(backFrom) }}>
        <div className="space-y-1">
          <Label htmlFor="outside-back" className="text-xs text-muted-foreground">First pay month paid by HRMS *</Label>
          <Input id="outside-back" type="month" required min={monthInput(first)} max="2100-12" className="h-9 rounded-xl" value={back} onChange={(e) => setBack(e.target.value)} />
        </div>
        <FormError error={save.error} />
        <DialogFooter>
          <DialogCancel disabled={save.isPending} />
          {entry.backFrom && <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => send(null)}>Keep outside</Button>}
          <Button type="submit" variant="gold" disabled={!backFrom || (!!entry.backFrom && back === start) || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}

// Removes an entry made by mistake: as if they had never been outside
export function RemoveOutsideDialog({ name, entry, onClose }: { name: string; entry: Entry; onClose: () => void }) {
  const done = useDone(onClose)
  const remove = useMutation(orpc.payroll.outside.remove.mutationOptions({ onSuccess: done }))
  return (
    <FormDialog busy={remove.isPending} className="rounded-3xl sm:max-w-md" onOpenChange={(next) => !next && onClose()}>
      <DialogHeader>
        <DialogTitle>Remove this entry?</DialogTitle>
        <DialogDescription>{name} will be in the pay runs from {monthText(entry.fromMonth)} as if never outside. Use it only for a mistake.</DialogDescription>
      </DialogHeader>
      <FormError error={remove.error} />
      <DialogFooter>
        <DialogCancel disabled={remove.isPending} />
        <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: entry.id, expectedUpdatedAt: entry.updatedAt })}>{remove.isPending ? 'Removing…' : 'Remove'}</Button>
      </DialogFooter>
    </FormDialog>
  )
}
