import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { EmployeePicker } from '@/components/EmployeePicker'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { formatMoney, todayDay, toDateInput } from '@/lib/utils'
import { METHOD } from '../loan-labels'

const inr = (amount: number) => formatMoney(amount, 'INR')

// Asks for a loan or advance: one's own (Employee self-service) or, with `forEmployee`, HR for an employee (role portal).
// The instalment, the interest and whether the type's limits allow it are worked out by the server as the terms are typed.
export function LoanApplyDialog({ forEmployee, close, saved }: { forEmployee: boolean; close: () => void; saved: () => void }) {
  const [employeeCode, setEmployeeCode] = useState('')
  const [typeId, setTypeId] = useState('')
  const [amount, setAmount] = useState('')
  const [instalments, setInstalments] = useState('')
  const [firstMonth, setFirstMonth] = useState(toDateInput(todayDay()).slice(0, 7))
  const [reason, setReason] = useState('')
  const types = useQuery(orpc.loans.types.queryOptions({ input: {} }))
  const queryClient = useQueryClient()
  const terms = { loanTypeId: Number(typeId), amount: Number(amount), instalments: Number(instalments), ...(forEmployee && { employeeCode }) }
  const termsValid = !!typeId && /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 && /^\d+$/.test(instalments) && Number(instalments) >= 1 && Number(instalments) <= 360 && (!forEmployee || !!employeeCode)
  const preview = useQuery({ ...orpc.loans.preview.queryOptions({ input: terms }), enabled: termsValid })
  const save = useMutation({ ...orpc.loans.apply.mutationOptions(), onSuccess: () => { void queryClient.invalidateQueries({ queryKey: orpc.loans.key() }); saved() } })
  const monthValid = /^\d{4}-(0[1-9]|1[0-2])$/.test(firstMonth)
  const valid = termsValid && monthValid && reason.trim().length >= 2 && preview.data?.eligible === true
  const dirty = !!(employeeCode || typeId || amount || instalments || reason)
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={dirty && !save.isSuccess} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{forEmployee ? 'Loan for an employee' : 'Ask for a loan or advance'}</DialogTitle>
        <DialogDescription>It goes for approval; once approved it is paid out with salary or by bank transfer, and the instalments are taken from pay.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate({ ...terms, firstRecoveryMonth: new Date(`${firstMonth}-01T00:00:00Z`), reason: reason.trim() }) }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          {forEmployee && <div className="space-y-1.5"><Label htmlFor="loan-employee">Employee</Label><EmployeePicker id="loan-employee" value={employeeCode} onChange={(e) => setEmployeeCode(e?.employeeCode ?? '')} /></div>}
          <div className="space-y-1.5">
            <Label htmlFor="loan-type">Kind</Label>
            <NativeSelect id="loan-type" className="w-full [&_select]:h-9" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              <NativeSelectOption value="">{types.isPending ? 'Loading…' : 'Choose'}</NativeSelectOption>
              {types.data?.map((t) => <NativeSelectOption key={t.id} value={String(t.id)}>{t.name}{t.interestRatePercent ? ` · ${t.interestRatePercent}% a year` : ''}</NativeSelectOption>)}
            </NativeSelect>
            {typeId && types.data && <p className="text-xs text-muted-foreground">{METHOD[types.data.find((t) => String(t.id) === typeId)!.method]}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="loan-amount">Amount (₹)</Label><Input id="loan-amount" className="h-9" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="loan-instalments">Instalments (months)</Label><Input id="loan-instalments" className="h-9" inputMode="numeric" value={instalments} onChange={(e) => setInstalments(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="loan-first-month">First instalment from</Label><Input id="loan-first-month" className="h-9 w-44" type="month" value={firstMonth} onChange={(e) => setFirstMonth(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="loan-reason">Why</Label><Textarea id="loan-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        </fieldset>
        {termsValid && preview.data && (
          <div className={`rounded-xl px-3 py-2 text-sm ${preview.data.eligible ? 'bg-surface-2/60' : 'bg-warning/10 text-warning-ink'}`} role="status">
            <p className="tabular-nums">{inr(preview.data.instalment)} a month for {preview.data.months} {preview.data.months === 1 ? 'month' : 'months'}{preview.data.totalInterest ? ` · interest ${inr(preview.data.totalInterest)} in all` : ''}{preview.data.lastInstalment !== preview.data.instalment ? ` · the last one ${inr(preview.data.lastInstalment)}` : ''}</p>
            {!preview.data.eligible && <ul className="mt-1 list-disc pl-4 text-xs">{preview.data.refusals.map((r) => <li key={r}>{r}</li>)}</ul>}
          </div>
        )}
        <FormError error={types.error ?? preview.error ?? save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Sending…' : 'Send for approval'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
