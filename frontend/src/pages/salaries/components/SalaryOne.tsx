import { useQuery } from '@tanstack/react-query'
import { UserRound, Wallet } from 'lucide-react'
import { useState } from 'react'
import { ColleagueCard } from '@/components/ColleagueCard'
import { EmploymentStage } from '@/components/EmploymentStage'
import { FormError } from '@/components/FormError'
import { Chip, EmptyNote, InfoCard } from '@/components/ProfileCards'
import { SalaryCard } from '@/components/SalaryCard'
import { SalaryHistory } from '@/components/SalaryHistory'
import { SearchableSelect } from '@/components/SearchableSelect'
import { ColleagueCardSkeleton } from '@/components/skeletons/common/ColleagueCardSkeleton'
import { SalaryCardSkeleton } from '@/components/skeletons/common/SalaryCardSkeleton'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'

// The Salaries page's "One employee" view (the user, 2026-12-19 - the default). Left: the search (the employees one's
// Salary · Details access covers, by their legal placement) and the person's card as every employee sees it on People
// (employees.directory - work details, reporting manager, joining day, birthday, blood group; nothing private). Right:
// their salary as the profile's Salary tab shows it - the CTC tiles and monthly breakup, the employment stage with its
// planned pay, the history. One's own first (or "No salary saved yet"). `employeeCode` empty = one's own.
export function SalaryOne({ employeeCode, onEmployee, enabled = true }: { employeeCode: string; onEmployee: (code: string) => void; enabled?: boolean }) {
  const [query, setQuery] = useState('')
  const one = useQuery({ ...orpc.employees.salaries.get.queryOptions({ input: employeeCode ? { employeeCode } : {} }), enabled })
  const e = one.data
  const text = query.trim()
  const found = useQuery({
    ...orpc.employees.salaries.list.queryOptions({ input: { search: text, status: 'ALL', pageSize: 20 } }),
    enabled: enabled && text.length >= 2,
  })
  const options = (found.data?.items ?? []).map((p) => ({ value: p.employeeCode, label: `${p.name} · ${p.employeeCode}` }))
  // the public card (the directory every employee may read) - found by the exact code
  const card = useQuery({ ...orpc.employees.directory.queryOptions({ input: { search: e?.employeeCode ?? '', pageSize: 5 } }), enabled: !!e })
  const colleague = card.data?.items.find((c) => c.employeeCode === e?.employeeCode)

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(20rem,30%)_minmax(0,1fr)]">
      <aside className="space-y-3 lg:sticky lg:top-24">
        <div className="surface-card space-y-2 p-3 shadow-card">
          <SearchableSelect
            className="h-10 w-full rounded-full"
            value=""
            onChange={(code) => {
              if (!code) return
              setQuery('')
              onEmployee(code)
            }}
            onQuery={setQuery}
            options={options}
            placeholder="Find an employee - name or code"
          />
          {e && (
            <div className="flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
              {e.self ? <Chip tone="gold">Your salary</Chip> : <span className="truncate">Showing {e.name}</span>}
              {e.status !== 'ACTIVE' && <Chip tone="warning">{e.status === 'ON_NOTICE' ? 'On notice' : 'Left'}</Chip>}
              {employeeCode && (
                <Button variant="secondary" size="sm" className="ml-auto rounded-full" onClick={() => onEmployee('')}>
                  <UserRound /> My salary
                </Button>
              )}
            </div>
          )}
        </div>
        {colleague ? (
          <ColleagueCard c={colleague} onPick={onEmployee} />
        ) : e && !card.isPending ? (
          // not in the directory (e.g. someone who has left): who they are, from the salary's own answer
          <article className="surface-card p-4 shadow-card">
            <h2 className="truncate text-lg font-medium">{e.name}</h2>
            <p className="text-sm text-muted-foreground">
              {[e.designation, e.employeeCode].filter(Boolean).join(' · ')}
            </p>
            <p className="mt-2 text-sm">
              {e.company.code} · {e.plant.name}
              {e.department && ` · ${e.department}`}
            </p>
          </article>
        ) : (
          !one.error && <ColleagueCardSkeleton chart={false} label="Loading the employee" />
        )}
      </aside>

      <div className="min-w-0 space-y-4">
        <FormError error={one.error} />
        {one.isPending && <SalaryCardSkeleton />}
        {e &&
          (e.salary ? (
            <>
              <SalaryCard s={e.salary} wageRule={!e.self} />
              <EmploymentStage employeeCode={e.employeeCode} salary={e.salary} kind={e.kind} />
              <SalaryHistory employeeCode={e.employeeCode} />
            </>
          ) : (
            <InfoCard icon={Wallet} title="Salary">
              <EmptyNote>No salary saved yet.</EmptyNote>
            </InfoCard>
          ))}
      </div>
    </div>
  )
}
