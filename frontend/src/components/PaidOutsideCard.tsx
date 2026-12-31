import { useQuery } from '@tanstack/react-query'
import { Wallet } from 'lucide-react'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { orpc } from '@/lib/orpc'
import { monthText, OUTSIDE_STATE } from '@/lib/paid-outside'
import { ComeBackDialog, LeftOverNote, SetOutsideDialog } from './PaidOutsideDialogs'
import { InfoCard } from './ProfileCards'

// "Payroll" on an employee's Job tab (the user, 2026-12-31): paid in HRMS or outside it, from which pay month, and the
// button that changes it. Shown with "Paid outside HRMS" over the employee's whole company, never on one's own profile.
export function PaidOutsideCard({ employeeCode }: { employeeCode: string }) {
  const query = useQuery(orpc.payroll.outside.person.queryOptions({ input: { employeeCode } }))
  const [dialog, setDialog] = useState<'set' | 'back' | null>(null)
  const data = query.data
  // the one that counts now or is still to start; else the last one, only named
  const open = data?.entries.find((e) => e.state !== 'BACK')
  const last = !open ? data?.entries[0] : undefined
  if (data && !data.isIndiaPayroll) return null
  return (
    <InfoCard
      icon={Wallet}
      title="Payroll"
      aside={query.isPending ? <Skeleton className="h-6 w-28 rounded-full" /> : data && <Pill tone={open ? OUTSIDE_STATE[open.state][1] : 'positive'}>{open ? OUTSIDE_STATE[open.state][0] : 'Paid in HRMS'}</Pill>}
    >
      {query.isPending ? (
        <div role="status" aria-label="Loading how they are paid" className="flex min-h-9 items-center justify-between gap-3"><Skeleton className="h-3.5 w-52 max-w-full" /><Skeleton className="h-8 w-36 rounded-full" /></div>
      ) : data ? (
        <div className="space-y-2">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 text-sm break-words text-muted-foreground">
              {open
                ? `Outside from ${monthText(open.fromMonth)}${open.backFrom ? ` · HRMS pays again from ${monthText(open.backFrom)}` : ''} · ${open.reason}`
                : last?.backFrom
                  ? `Was outside from ${monthText(last.fromMonth)}, back from ${monthText(last.backFrom)}`
                  : 'In every pay run of the company'}
            </p>
            {data.canChange && (
              <Button variant="secondary" size="sm" onClick={() => setDialog(open ? 'back' : 'set')}>
                {open ? (open.backFrom ? 'Change return' : 'Pay in HRMS again') : 'Pay outside HRMS'}
              </Button>
            )}
          </div>
          {open && <LeftOverNote left={data.left} />}
        </div>
      ) : (
        <FormError error={query.error} />
      )}
      {data && dialog === 'set' && <SetOutsideDialog person={{ employeeCode: data.employee.employeeCode ?? employeeCode, name: data.employee.name }} payMonth={data.payMonth} onClose={() => setDialog(null)} />}
      {data && open && dialog === 'back' && <ComeBackDialog name={data.employee.name} entry={open} payMonth={data.payMonth} onClose={() => setDialog(null)} />}
    </InfoCard>
  )
}
