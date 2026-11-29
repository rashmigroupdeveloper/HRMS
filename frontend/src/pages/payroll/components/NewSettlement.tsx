import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { SearchableSelect } from '@/components/SearchableSelect'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { NEW_SETTLEMENT_LABEL } from './payroll-labels'

// Makes a leaver's final settlement (payroll stage 7): the leavers of the companies the user runs payroll for in full, whose
// leaving is not settled yet. It goes into the pay month of the leaving date (or the next one when that month's regular run
// was already sent with them); that month's regular draft leaves them out.
export function NewSettlement({ close, created }: { close: () => void; created: (id: number) => void }) {
  const [employee, setEmployee] = useState('')
  const leavers = useQuery(orpc.payroll.settlements.leavers.queryOptions({ input: {} }))
  const queryClient = useQueryClient()
  const save = useMutation({ ...orpc.payroll.settlements.create.mutationOptions(), onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }); created(result.id) } })
  const items = leavers.data?.items ?? []
  const chosen = items.find((l) => String(l.employeeId) === employee)
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={!!employee && !save.isSuccess} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{NEW_SETTLEMENT_LABEL}</DialogTitle>
        <DialogDescription>A leaver’s final settlement: their salary up to the leaving date and the leaving items, approved like a pay run. Record the leaving date on the employee first.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (chosen && !save.isPending) save.mutate({ employeeId: chosen.employeeId }) }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="settlement-leaver">Leaver</Label>
            <SearchableSelect
              id="settlement-leaver"
              className="h-9 w-full"
              value={employee}
              onChange={setEmployee}
              options={items.map((l) => ({ value: String(l.employeeId), label: `${l.name} · ${l.employeeCode} · ${l.company.code} · left ${formatDate(l.dateOfLeaving)}` }))}
              disabled={leavers.isPending || save.isPending}
              placeholder={leavers.isPending ? 'Loading…' : 'Choose a leaver'}
            />
          </div>
          {chosen && <p className="text-sm text-muted-foreground">{chosen.company.name} · leaving date {formatDate(chosen.dateOfLeaving)}</p>}
        </fieldset>
        {leavers.data && !items.length && <p className="text-sm text-muted-foreground">Nobody to settle: no leaving date recorded since the first pay run of your companies, or every leaving is settled already.</p>}
        <FormError error={leavers.error ?? save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!chosen || save.isPending}>{save.isPending ? 'Making…' : 'Make the settlement'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
