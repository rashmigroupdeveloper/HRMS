import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
// the loan kinds without interest (the backend refuses the others - loans.service.ts INTEREST_METHODS)
const NO_INTEREST = new Set(['NO_INTEREST', 'SALARY_ADVANCE', 'TRAVEL_ADVANCE'])
// next month, as a month input wants it ("2026-12")
const nextMonth = () => {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`
}

// Recovering a month listed as overpaid, as instalments through payroll (the user, 2026-12-09): a loan of a no-interest
// type with nothing paid out, asked for through the approval service (its own chain, "Overpayment recovery" on Approval
// rules) and running from its last approval. The amount is at most what is listed; the server checks it all again.
export function RecoverOverpaidDialog({ runId, note, onClose }: { runId: number; note: { employee: { employeeCode: string | null; name: string }; forRunId: number; forMonth: Date; amount: number }; onClose: () => void }) {
  const queryClient = useQueryClient()
  const types = useQuery(orpc.loans.types.queryOptions({ input: {} }))
  const usable = (types.data ?? []).filter((t) => NO_INTEREST.has(t.method) && !t.taxableBenefit)
  const [typeId, setTypeId] = useState('')
  const [amount, setAmount] = useState(String(note.amount))
  const [instalment, setInstalment] = useState('')
  const [first, setFirst] = useState(nextMonth())
  const [reason, setReason] = useState('')
  const recover = useMutation({
    ...orpc.payroll.arrears.recover.mutationOptions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
      void queryClient.invalidateQueries({ queryKey: orpc.loans.key() })
      onClose()
    },
  })
  const money = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? Number(amount) : null
  const each = /^\d+$/.test(instalment.trim()) ? Number(instalment) : null
  const [y, m] = first.split('-').map(Number)
  const ready = !!typeId && money !== null && money > 0 && money <= note.amount && each !== null && each > 0 && each <= money && !!y && !!m && reason.trim().length >= 2
  const dirty = !!typeId || amount !== String(note.amount) || !!instalment || !!reason.trim()
  const months = money && each ? Math.ceil(money / each) : null

  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Recover the overpaid {MONTH.format(note.forMonth)}</DialogTitle>
        <DialogDescription>
          {note.employee.name} · {note.employee.employeeCode} - overpaid {formatMoney(note.amount, 'INR')}. Taken from pay month by month, like a loan without interest. It goes for approval first; nothing is deducted until it is approved.
        </DialogDescription>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && note.employee.employeeCode) recover.mutate({ runId, employeeCode: note.employee.employeeCode, forRunId: note.forRunId, loanTypeId: Number(typeId), amount: money!, instalment: each!, firstRecoveryMonth: new Date(Date.UTC(y!, m! - 1, 1)), reason: reason.trim() })
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="ro-type">Loan type</Label>
          <NativeSelect id="ro-type" className="w-full [&_select]:h-10" value={typeId} onChange={(e) => setTypeId(e.target.value)} disabled={recover.isPending || types.isPending}>
            <NativeSelectOption value="">{types.isPending ? 'Loading…' : 'Choose a type without interest'}</NativeSelectOption>
            {usable.map((t) => <NativeSelectOption key={t.id} value={String(t.id)}>{t.name}</NativeSelectOption>)}
          </NativeSelect>
          {types.data && !usable.length && <p className="text-xs text-warning-ink">No loan type without interest and without a taxable benefit yet - add one on Loans › Loan types (e.g. "Overpayment recovery").</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ro-amount">Amount to recover (₹)</Label>
            <Input id="ro-amount" inputMode="decimal" className="h-10 tabular-nums" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={recover.isPending} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ro-each">Each month (₹)</Label>
            <Input id="ro-each" inputMode="numeric" className="h-10 tabular-nums" value={instalment} onChange={(e) => setInstalment(e.target.value)} disabled={recover.isPending} />
          </div>
        </div>
        {money !== null && money > note.amount && <p className="text-xs text-negative-ink">At most the overpaid {formatMoney(note.amount, 'INR')}.</p>}
        <div className="space-y-1.5">
          <Label htmlFor="ro-first">First month it is taken</Label>
          <Input id="ro-first" type="month" className="h-10" value={first} onChange={(e) => setFirst(e.target.value)} disabled={recover.isPending} />
          {months !== null && <p className="text-xs text-muted-foreground">About {months} {months === 1 ? 'month' : 'months'}. A month with less room under half of the wages takes less - the rest stays owed.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ro-reason">Why</Label>
          <Textarea id="ro-reason" className="rounded-xl" value={reason} onChange={(e) => setReason(e.target.value)} disabled={recover.isPending} placeholder="e.g. Salary lowered back-dated from October" />
        </div>
        <FormError error={recover.error} />
        <DialogFooter>
          <DialogCancel disabled={recover.isPending} />
          <Button type="submit" variant="gold" disabled={!ready || recover.isPending}>{recover.isPending ? 'Sending…' : 'Send for approval'}</Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
