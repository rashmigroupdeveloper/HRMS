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
import { addMonths, count } from './payroll-month'
import { monthLabel } from './payroll-labels'
import { SearchPill } from './RunPanel'
import { isNamed } from './usePaged'

// Pays a salary that was held back whole (the user, 2026-12-31): now, in a run of its own of the same month - with whoever
// else of that month is picked - or with the next month, by releasing them in its draft, several at once too (2027-01-02).
// `items`: everyone waiting (those of the same month are offered along - found by name, or all of them at once: there may be
// a hundred; with the next month only those still held in the same draft).
export function PayHeldDialog({ item, items, close }: { item: HeldItem; items: HeldItem[]; close: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const next = item.nextDraft
  const released = isReleased(item)
  const [how, setHow] = useState<'NOW' | 'NEXT'>('NOW')
  const others = items.filter((i) => i.runId === item.runId && i.personId !== item.personId && mayPay(i) && (how === 'NOW' || (!!next && i.nextDraft?.runId === next.runId && i.nextDraft.held)))
  const [along, setAlong] = useState<number[]>([])
  const [search, setSearch] = useState('')
  const found = others.filter((o) => isNamed(o, search))
  const picked = others.filter((o) => along.includes(o.personId))
  const allFound = found.length > 0 && found.every((o) => along.includes(o.personId))
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
  const create = useMutation({ ...orpc.payroll.held.create.mutationOptions(), onSuccess: ({ id }) => navigate(`/manage/payroll/${id}`), onSettled: reload })
  const release = useMutation({ ...orpc.payroll.people.releaseHold.mutationOptions(), onSuccess: (_, input) => navigate(`/manage/payroll/${input.runId}`), onSettled: reload })
  const saved = create.isSuccess || release.isSuccess
  const pending = create.isPending || release.isPending
  const month = monthLabel(item.payMonth)
  const nextMonth = monthLabel(next?.payMonth ?? addMonths(item.payMonth, 1))
  const people = 1 + picked.length
  const who = `${people} ${people === 1 ? 'person' : 'people'}`
  return (
    <FormDialog onOpenChange={close} dirty={picked.length > 0 && !saved} busy={pending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="pr-6 leading-snug">Pay {item.name || item.employeeCode} for {month}</DialogTitle>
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
      {others.length > 0 && (
        <fieldset className="min-w-0 space-y-1">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">Also held in {month} - {how === 'NOW' ? 'pay them in the same run?' : 'release them too?'}</legend>
          {others.length > 6 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <SearchPill className="sm:w-52" value={search} onChange={setSearch} />
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5 px-2 text-sm">
                <Checkbox disabled={!found.length} checked={allFound} onCheckedChange={(on) => setAlong((ids) => (on ? [...new Set([...ids, ...found.map((o) => o.personId)])] : ids.filter((id) => !found.some((o) => o.personId === id))))} />
                {search.trim() ? `All ${count(found.length)} found` : `All ${count(others.length)}`}
              </label>
            </div>
          )}
          <ul className="max-h-52 overflow-y-auto overscroll-contain">
            {!found.length && <li className="px-2 py-3 text-sm text-muted-foreground">Nobody matches.</li>}
            {found.map((o) => (
              <li key={o.personId}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2 text-sm hover:bg-surface-2/40">
                  <Checkbox checked={along.includes(o.personId)} onCheckedChange={(on) => setAlong((ids) => (on ? [...ids, o.personId] : ids.filter((i) => i !== o.personId)))} />
                  <span className="min-w-0 flex-1 py-1">
                    <span className="flex items-baseline gap-2"><span className="truncate">{o.name || o.employeeCode}</span><span className="shrink-0 text-xs text-muted-foreground">{o.employeeCode}</span></span>
                    <span className="block truncate text-xs text-muted-foreground">{o.reason}</span>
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
        <Button variant="gold" disabled={pending} onClick={() => (how === 'NOW' ? create.mutate({ runId: item.runId, personIds: [item.personId, ...picked.map((o) => o.personId)] }) : next && release.mutate({ runId: next.runId, personIds: [next.personId, ...picked.map((o) => o.nextDraft!.personId)] }))}>
          {pending ? 'Saving…' : how === 'NOW' ? `Create the run (${who})` : `Release in ${nextMonth}${picked.length ? ` (${who})` : ''}`}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
