import { BriefcaseBusiness, FileText, Landmark, Calculator, Sigma, ReceiptText } from 'lucide-react'
import { AccessDenied } from '@/components/RouteGuards'
import { Link, useSearchParams } from 'react-router'
import { ChangeListSkeleton } from '@/components/skeletons/pay-career/ChangeListSkeleton'
import { PayOverviewSkeleton } from '@/components/skeletons/pay-career/PayOverviewSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { cn } from '@/lib/utils'
import { ChangeRegisterView } from './components/ChangeRegisterView'
import { MyDepositsView } from './components/MyDepositsView'
import { MyPayslipsView } from './components/MyPayslipsView'
import { MyTaxView } from './components/MyTaxView'
import { OverviewView } from './components/OverviewView'
import { RaiseChangeView } from './components/RaiseChangeView'
import { TaxCalculatorView } from './components/TaxCalculatorView'

// Pay & career (/pay-career - the user, 2026-11-21; was "Job changes", then "Jobs & salary"): a sidebar of sections - more come later (payslips,
// tax statements, loans, reimbursements...). The first is everyone's; every other one follows its access area:
// - Overview: the employee's own job, salary, and the changes asked for them
// - Payslips (?view=payslips, self-service only - payroll stage 6): one's own payslips once HR releases them
// - Statutory deposits (?view=deposits, self-service only - payroll stage 6 slice 3): whether one's own PF, ESIC,
//   professional tax and LWF deductions reached the scheme, month by month once the payslips are released
// - Income tax (?view=tax, self-service only - payroll stage 7, the tax year): one's regime for the tax year, a summary
//   of what one declares (the declaration itself is the IT declaration page, /ess/it-declaration - 2026-12-22), and how
//   the monthly tax is worked out
// - Tax calculator (?view=tax-calculator, self-service only - the user 2026-12-21): a what-if - a CTC, a salary structure
//   and claims, worked out for both regimes by the pay run's own tax rule; opens with one's own figures, nothing is saved
// - Raise a change (?view=raise): "Request job changes" or "Request salary changes" - ask for others, follow what they asked
// - Change register (?view=register): Employees: View - every change of the employees inside their data access
// Two portals (2026-11-25): /ess/pay-career is the Overview alone (no role, so the others never show); /manage/pay-career
// the role's sections without one's own Overview (none of them: back to the role portal's home).
// On a phone the sidebar becomes a row of pills above the section. Compact (the user, 2026-11-21: "so much gap"): a one-line
// title, a narrow sidebar with tight items.
export function PayCareerPage() {
  const { me, ready, can } = useAccess()
  const { portal } = usePortal()
  const [params, setParams] = useSearchParams()
  const sections = [
    { key: 'mine', icon: BriefcaseBusiness, label: 'Overview', show: portal === 'ess' },
    // one's own payslips (payroll stage 6) - self-service only
    { key: 'payslips', icon: FileText, label: 'Payslips', show: portal === 'ess' },
    // whether one's own deductions were deposited (payroll stage 6 slice 3) - self-service only
    { key: 'deposits', icon: Landmark, label: 'Statutory deposits', show: portal === 'ess' },
    // one's tax regime, declaration and tax sheet (payroll stage 7, the tax year) - self-service only
    { key: 'tax', icon: Calculator, label: 'Income tax', show: portal === 'ess' },
    // a what-if of the tax at any CTC (the user, 2026-12-21) - self-service only
    { key: 'tax-calculator', icon: Sigma, label: 'Tax calculator', show: portal === 'ess' },
    { key: 'raise', label: 'Raise a change', show: can('JOB_CHANGE_REQUEST', 'WRITE') || can('SALARY_CHANGE_REQUEST', 'WRITE') },
    { key: 'register', label: 'Change register', show: can('EMPLOYEES') },
  ].filter((s) => s.show)
  // the names of before (others / all / requests) still open the right section
  const OLD: Record<string, string> = { others: 'register', all: 'register', requests: 'raise' }
  const asked = OLD[params.get('view') ?? ''] ?? params.get('view')
  // (until accounts.me answers - a hard refresh - the asked section is kept, so the page does not open Overview first)
  const view = sections.find((s) => s.key === asked)?.key ?? (!ready && (asked === 'raise' || asked === 'register') ? asked : (sections[0]?.key ?? 'mine'))
  // a new section starts without the other's filters
  const go = (key: string) => setParams(key === 'mine' ? {} : { view: key }, { replace: true })
  if (portal === 'manage' && ready && !sections.length) return <AccessDenied />

  return (
    <div className="space-y-3">
      <h1 className="page-title">Pay &amp; career</h1>
      <div className={portal === 'ess' ? 'career-layout' : 'grid items-start gap-3 lg:grid-cols-[11.5rem_minmax(0,1fr)]'}>
        <nav aria-label="Pay & career" className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:sticky lg:top-4 lg:flex-col lg:gap-0.5 lg:rounded-2xl lg:bg-card lg:p-1.5 lg:shadow-card">
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-current={view === s.key ? 'page' : undefined}
              onClick={() => go(s.key)}
              className={cn(
                'shrink-0 rounded-full px-3 py-1.5 text-left text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 lg:rounded-lg lg:px-2.5',
                view === s.key
                  ? 'bg-hero font-medium text-hero-foreground lg:bg-gold-soft lg:text-foreground'
                  : 'bg-card text-muted-foreground shadow-card hover:text-foreground lg:bg-transparent lg:shadow-none lg:hover:bg-surface-2',
              )}
            >
              {s.icon && <s.icon aria-hidden className="mr-2 inline size-4" />}{s.label}
            </button>
          ))}
          {/* the IT declaration is a page of its own (the user, 2026-12-22) - listed here with the tax sections */}
          {portal === 'ess' && (
            <Link to="/ess/it-declaration" className="shrink-0 rounded-full bg-card px-3 py-1.5 text-sm whitespace-nowrap text-muted-foreground shadow-card transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 lg:rounded-lg lg:bg-transparent lg:px-2.5 lg:shadow-none lg:hover:bg-surface-2">
              <ReceiptText aria-hidden className="mr-2 inline size-4" />IT declaration
            </Link>
          )}
          {/* the other sections follow the access - bars until accounts.me answers */}
          {!ready &&
            ['w-24', 'w-28'].map((width) => (
              <span key={width} className="flex h-8 shrink-0 items-center rounded-full bg-card px-3 shadow-card lg:rounded-lg lg:bg-transparent lg:px-2.5 lg:shadow-none">
                <Skeleton className={`h-3.5 rounded-full ${width}`} />
              </span>
            ))}
        </nav>
        <section key={view} className="ess-reveal min-w-0">
          {view === 'raise' ? (
            <RaiseChangeView />
          ) : view === 'payslips' ? (
            <MyPayslipsView />
          ) : view === 'deposits' ? (
            <MyDepositsView />
          ) : view === 'tax' ? (
            <MyTaxView />
          ) : view === 'tax-calculator' ? (
            <TaxCalculatorView />
          ) : view === 'register' ? (
            <ChangeRegisterView />
          ) : portal === 'manage' ? (
            // the role portal before accounts.me answers: its sections are lists of changes
            <ChangeListSkeleton label="Loading the changes" />
          ) : me ? (
            <OverviewView key={me.employeeCode} employeeCode={me.employeeCode} />
          ) : (
            <PayOverviewSkeleton label="Loading your job and pay" />
          )}
        </section>
      </div>
    </div>
  )
}
