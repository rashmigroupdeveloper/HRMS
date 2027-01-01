import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { type client, orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { type HeldItem, mayPay } from './held'
import { PayHeldDialog } from './PayHeldDialog'
import { HELD_HINT, HOLD_WHAT, monthLabel } from './payroll-labels'
import { count, plural } from './payroll-month'

type Run = Awaited<ReturnType<typeof client.payroll.get>>
type Held = Run['heldPeople'][number]
const FEW = 5

// what became of a whole salary held back in an approved month, and the run that has it
function outcome({ month }: Held) {
  if (!month) return null
  const by = month.paidBy
  const done = by?.status === 'FINALISED'
  if (month.state === 'OUTSIDE') return { words: 'Paid outside HRMS', runId: null }
  if (!by) return { words: 'Still to pay', runId: null }
  const where = month.state === 'APART' ? 'in a run of its own' : month.state === 'SETTLED' ? 'with the final settlement' : `with ${monthLabel(by.payMonth)}`
  return { words: `${done ? 'Paid' : 'Being paid'} ${where}`, runId: by.id }
}

// Who HR holds back in this run, by name, so nobody is missed (the user, 2026-12-31): what is held, why, and - in a draft -
// Release; in an approved month what became of each whole salary, and "Pay" for one still waiting.
export function RunHeld({ run }: { run: Run }) {
  const queryClient = useQueryClient()
  const [all, setAll] = useState(false)
  const [paying, setPaying] = useState<HeldItem | null>(null)
  const release = useMutation({ ...orpc.payroll.people.releaseHold.mutationOptions(), onSettled: () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }) })
  const people = run.heldPeople
  const final = run.status === 'FINALISED'
  // who may be paid now, with the next month's draft they are in
  const waiting = useQuery({ ...orpc.payroll.held.list.queryOptions({ input: { companyId: run.company.id } }), enabled: final && people.some((p) => p.what === 'SALARY') })
  const items = waiting.data?.items.filter((i) => i.runId === run.id) ?? []
  if (!people.length) return null
  const whole = people.filter((p) => p.what === 'SALARY').length
  const payments = people.length - whole
  return (
    <section aria-label="Held salaries" className="surface-card min-w-0 p-4">
      <h2 className="flex items-center gap-1 text-base font-medium">
        {[whole ? `${plural(whole, 'salary', 'salaries')} held back` : '', payments ? `${plural(payments, 'payment', 'payments')} held` : ''].filter(Boolean).join(' · ')}
        <InfoTip label="About held salaries">{HELD_HINT}</InfoTip>
      </h2>
      <ul className="mt-1 divide-y divide-border/60">
        {(all ? people : people.slice(0, FEW)).map((p) => {
          const month = outcome(p)
          const item = items.find((i) => i.personId === p.personId)
          return (
            <li key={p.personId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 flex-1 basis-64">
                <span className="block text-sm font-medium">
                  {p.name || p.employeeCode} <span className="text-xs font-normal text-muted-foreground">{p.employeeCode}</span>
                </span>
                <span className="block text-xs break-words text-muted-foreground">
                  {p.reason}
                  {p.by ? ` · ${p.by.name}` : ''}
                  {p.at ? `, ${formatDate(p.at)}` : ''}
                </span>
              </span>
              {month?.runId ? (
                <Link to={`/manage/payroll/${month.runId}`} className="text-xs underline underline-offset-4">{month.words}</Link>
              ) : (
                <Pill tone={month && month.words !== 'Still to pay' ? 'neutral' : 'warning'}>{month?.words ?? HOLD_WHAT[p.what][0]}</Pill>
              )}
              {run.canChange && !p.own && (
                <Button size="sm" variant="secondary" className="min-h-9 rounded-full px-4" disabled={release.isPending} onClick={() => release.mutate({ runId: run.id, personId: p.personId })}>
                  Release
                </Button>
              )}
              {final && p.what === 'PAYMENT' && <Link to={`/manage/salary-payments?company=${run.company.id}&run=${run.id}`} className="text-xs underline underline-offset-4">Release on Salary payments</Link>}
              {item && mayPay(item) && (
                <Button size="sm" variant="secondary" className="min-h-9 rounded-full px-4" onClick={() => setPaying(item)}>
                  Pay
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {people.length > FEW && (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="flex min-h-9 items-center rounded-full text-xs text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {all ? 'Show fewer' : `Show all ${count(people.length)}`}
        </button>
      )}
      <FormError error={release.error ?? waiting.error} />
      {paying && <PayHeldDialog item={paying} items={items} close={() => setPaying(null)} />}
    </section>
  )
}
