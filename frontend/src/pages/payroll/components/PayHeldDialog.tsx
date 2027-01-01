import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { orpc } from '@/lib/orpc'
import { ChoiceCards } from './ChoiceCards'
import { type HeldItem, isReleased, mayPay } from './held'
import { addMonths } from './payroll-month'
import { monthLabel } from './payroll-labels'

// Pays a salary that was held back whole (the user, 2026-12-31): now, in a run of its own of the same month - with whoever
// else of that month is picked - or with the next month, by releasing them in its draft. `items`: everyone waiting (those
// of the same month are offered along).
export function PayHeldDialog({ item, items, close }: { item: HeldItem; items: HeldItem[]; close: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const next = item.nextDraft
  const released = isReleased(item)
  const [how, setHow] = useState<'NOW' | 'NEXT'>('NOW')
  const others = items.filter((i) => i.runId === item.runId && i.personId !== item.personId && mayPay(i))
  const [along, setAlong] = useState<number[]>([])
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
  const create = useMutation({ ...orpc.payroll.held.create.mutationOptions(), onSuccess: ({ id }) => { reload(); navigate(`/manage/payroll/${id}`) } })
  const release = useMutation({ ...orpc.payroll.people.releaseHold.mutationOptions(), onSuccess: (_, input) => { reload(); navigate(`/manage/payroll/${input.runId}`) } })
  const pending = create.isPending || release.isPending
  const month = monthLabel(item.payMonth)
  const nextMonth = monthLabel(next?.payMonth ?? addMonths(item.payMonth, 1))
  const people = 1 + along.length
  return (
    <FormDialog onOpenChange={close} dirty={along.length > 0 && !create.isSuccess} busy={pending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="pr-6">Pay {item.name || item.employeeCode} for {month}</DialogTitle>
        <DialogDescription>
          Held: {item.reason}
        </DialogDescription>
      </DialogHeader>
      <ChoiceCards
        name="pay-how"
        label="When to pay it"
        value={how}
        onChange={setHow}
        options={[
          { value: 'NOW', title: 'Now, in a run of its own', text: `A small ${month} run with only the people you pick - worked out, approved and paid like any run, with its own payslip.` },
          {
            value: 'NEXT',
            title: `With ${nextMonth}`,
            text: released ? `Already released: the ${nextMonth} run pays ${month} too.` : next ? `Released in the ${nextMonth} run - it pays ${month} too, on the same payslip.` : `The next monthly run is not created yet. They will be held in it too - release them there, and it pays ${month} too.`,
            disabled: released || !next,
          },
        ]}
      />
      {how === 'NOW' && others.length > 0 && (
        <fieldset className="min-w-0 space-y-1">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">Also held in {month} - pay them in the same run?</legend>
          <ul className="max-h-48 overflow-y-auto">
            {others.map((o) => (
              <li key={o.personId}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2 text-sm hover:bg-surface-2/40">
                  <Checkbox checked={along.includes(o.personId)} onCheckedChange={(on) => setAlong((ids) => (on ? [...ids, o.personId] : ids.filter((i) => i !== o.personId)))} />
                  <span className="min-w-0 truncate">
                    {o.name || o.employeeCode} <span className="text-xs text-muted-foreground">{o.employeeCode} · {o.reason}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <FormError error={create.error ?? release.error} />
      <DialogFooter>
        <DialogCancel />
        <Button variant="gold" disabled={pending} onClick={() => (how === 'NOW' ? create.mutate({ runId: item.runId, personIds: [item.personId, ...along] }) : next && release.mutate({ runId: next.runId, personId: next.personId }))}>
          {pending ? 'Saving…' : how === 'NOW' ? `Create the run (${people} ${people === 1 ? 'person' : 'people'})` : `Release in ${nextMonth}`}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
