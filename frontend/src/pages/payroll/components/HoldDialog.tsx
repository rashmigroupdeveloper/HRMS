import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { ChoiceCards } from './ChoiceCards'
import { HOLD_HINT, HOLD_WHAT } from './payroll-labels'

type What = keyof typeof HOLD_WHAT

// Holds someone's salary in a draft run while the rest of the company goes on (the user, 2026-12-31 - HR picks each time):
// only the payment, or the whole salary. `whole`: the whole salary may be held here (the monthly run only); `workedOut`:
// false when their pay cannot be worked out - then only holding it whole lets the run go on.
export function HoldDialog({ runId, person, whole, workedOut, close }: { runId: number; person: { id: number; name: string }; whole: boolean; workedOut: boolean; close: () => void }) {
  const queryClient = useQueryClient()
  const [what, setWhat] = useState<What>(whole && !workedOut ? 'SALARY' : 'PAYMENT')
  const [reason, setReason] = useState('')
  const hold = useMutation({
    ...orpc.payroll.people.hold.mutationOptions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
      close()
    },
  })
  const text = reason.trim()
  return (
    <FormDialog onOpenChange={close} dirty={!!text && !hold.isSuccess} busy={hold.isPending} className="rounded-3xl sm:max-w-md">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (text.length >= 3) hold.mutate({ runId, personId: person.id, what, reason: text }) }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1 pr-6">
            Hold the salary of {person.name}?
            <InfoTip label="About holding a salary">{HOLD_HINT}</InfoTip>
          </DialogTitle>
          <DialogDescription>Everyone else in this run goes on. They stay held until you release them.</DialogDescription>
        </DialogHeader>
        <ChoiceCards
          name="hold-what"
          label="What to hold"
          value={what}
          onChange={setWhat}
          options={[
            { value: 'PAYMENT', title: HOLD_WHAT.PAYMENT[0], text: whole && !workedOut ? 'Not possible: their pay cannot be worked out yet.' : HOLD_WHAT.PAYMENT[1], disabled: whole && !workedOut },
            { value: 'SALARY', title: HOLD_WHAT.SALARY[0], text: whole ? HOLD_WHAT.SALARY[1] : 'Only in the monthly run - here, remove their amounts instead.', disabled: !whole },
          ]}
        />
        <div className="space-y-1">
          <Label htmlFor="hold-reason">Reason</Label>
          <Textarea id="hold-reason" className="rounded-xl" rows={2} maxLength={300} placeholder="e.g. Documents missing" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <FormError error={hold.error} />
        <DialogFooter>
          <DialogCancel />
          <Button type="submit" variant="gold" disabled={hold.isPending || text.length < 3}>
            {hold.isPending ? 'Saving…' : 'Hold salary'}
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
