import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { MyLoansSkeleton } from '@/components/skeletons/loans/MyLoansSkeleton'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'
import { LoanApplyDialog } from './components/LoanApplyDialog'
import { LoanDrawer } from './components/LoanDrawer'
import { LOANS_TITLE, MONTH, MY_LOAN_FACTS, MY_LOANS_NOTE, STATUS } from './loan-labels'

const inr = (amount: number) => formatMoney(amount, 'INR')

// One's own loans and advances (Employee self-service, payroll stage 7): what is owed on each, and asking for a new one
export function MyLoansPage() {
  const loans = useQuery(orpc.loans.mine.queryOptions())
  const [asking, setAsking] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <div className="flex min-h-12 flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <h1 className="text-[28px] font-light tracking-[-0.03em] sm:text-[40px]">{LOANS_TITLE}</h1>
        <Button variant="gold" className="min-h-10 rounded-full" onClick={() => setAsking(true)}><Plus aria-hidden />Ask for a loan</Button>
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">{MY_LOANS_NOTE}</p>
      </header>
      <FormError error={loans.error} />
      {loans.isPending ? (
        <MyLoansSkeleton label="Loading your loans" />
      ) : loans.data && (loans.data.length === 0 ? (
        <EmptyState title="No loans or advances" hint="Ask for one with the button above - it goes for approval." />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {loans.data.map((l) => {
            const facts = [inr(l.amount), `${inr(l.instalment)} × ${l.instalments}`, inr(l.repaid), inr(l.outstanding)]
            return (
              <section key={l.id} className="space-y-3 rounded-2xl bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-medium">{l.type.name}</h2><Pill tone={STATUS[l.status][1]}>{STATUS[l.status][0]}</Pill></div>
                <p className="text-xs text-muted-foreground">First instalment {MONTH.format(l.firstRecoveryMonth)}{l.interestRatePercent ? ` · ${l.interestRatePercent}% a year` : ''} · {l.reason}</p>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                  {MY_LOAN_FACTS.map((label, i) => (
                    <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="tabular-nums">{facts[i]}</dd></div>
                  ))}
                </dl>
                <Button size="sm" variant="secondary" className="h-8 rounded-full" onClick={() => setOpen(l.id)}>See the details</Button>
              </section>
            )
          })}
        </div>
      ))}
      {asking && <LoanApplyDialog forEmployee={false} close={() => setAsking(false)} saved={() => setAsking(false)} />}
      {open !== null && <LoanDrawer id={open} close={() => setOpen(null)} />}
    </div>
  )
}
