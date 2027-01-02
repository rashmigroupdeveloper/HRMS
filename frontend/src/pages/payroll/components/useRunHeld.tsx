import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { orpc } from '@/lib/orpc'
import { type HeldItem, type HeldPerson, mayPay } from './held'
import { PayHeldDialog } from './PayHeldDialog'
import type { RunView } from './run-steps'

const BUTTON = 'inline-flex h-9 shrink-0 items-center rounded-full bg-surface-2 px-4 text-xs font-medium outline-none transition-colors hover:bg-hero hover:text-hero-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

// What may be done about the people HR holds back in a run, for its card and for the full list on the People tab alike: in a
// draft Release - one by its button, several picked in the full list at once (the user, 2027-01-02); in an approved month Pay,
// for a whole salary nobody has paid yet. Never one's own.
export function useRunHeld(run: RunView) {
  const queryClient = useQueryClient()
  const [paying, setPaying] = useState<HeldItem | null>(null)
  const release = useMutation({ ...orpc.payroll.people.releaseHold.mutationOptions(), onSettled: () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }) })
  // who may be paid now, with the next month's draft they are in
  const waiting = useQuery({ ...orpc.payroll.held.list.queryOptions({ input: { companyId: run.company.id } }), enabled: run.status === 'FINALISED' && run.heldPeople.some((p) => p.what === 'SALARY') })
  const items = waiting.data?.items.filter((i) => i.runId === run.id) ?? []
  const mayRelease = (person: HeldPerson) => run.canChange && !person.own
  return {
    mayRelease,
    // all of them or none
    release: (people: HeldPerson[], done?: () => void) => release.mutate({ runId: run.id, personIds: people.map((p) => p.personId) }, { onSuccess: done }),
    releasing: release.isPending,
    forget: release.reset,
    error: release.error ?? waiting.error,
    dialog: paying && <PayHeldDialog item={paying} items={items} close={() => setPaying(null)} />,
    button: (person: HeldPerson) => {
      const who = person.name || person.employeeCode
      const item = items.find((i) => i.personId === person.personId)
      if (mayRelease(person)) return <button type="button" aria-label={`Release ${who}`} className={BUTTON} disabled={release.isPending} onClick={() => release.mutate({ runId: run.id, personIds: [person.personId] })}>Release</button>
      if (run.canChange) return <span className="inline-block max-w-24 text-xs whitespace-normal text-muted-foreground">Yours - a colleague releases it</span>
      return item && mayPay(item) ? <button type="button" aria-label={`Pay ${who}`} className={BUTTON} onClick={() => setPaying(item)}>Pay</button> : null
    },
  }
}
