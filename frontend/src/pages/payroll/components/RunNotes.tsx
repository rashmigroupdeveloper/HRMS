import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/InfoTip'
import { useAccess } from '@/hooks/useAccess'
import { cn, formatDoneBy } from '@/lib/utils'
import { monthPath } from './deposits-labels'
import { ListDialog } from './ListDialog'
import { GOOD_TO_KNOW, NO_PF_NOTE } from './payroll-labels'
import { plural } from './payroll-month'
import { Initials, RowLink } from './RunPanel'
import type { RunView } from './run-steps'

// What is worth a look in a run and stops nothing (2027-01-02): people without a salary or PF, who is paid outside HRMS and
// so not in it (by name, in a dialog - nobody is missed unnoticed), its statutory deposits once it is final, and when its people were
// copied from the employee records.
export function RunNotes({ run, onReveal, className }: { run: RunView; onReveal: () => void; className?: string }) {
  const { can, coversWhole } = useAccess()
  const outside = run.paidOutside
  const [naming, setNaming] = useState(false)
  const go = (to: string, text: ReactNode, tip?: ReactNode) => (
    <li className="flex min-h-10 items-center gap-1 px-2 text-sm">
      <RowLink to={to} onClick={to.startsWith('?') ? onReveal : undefined}>{text}</RowLink>
      {tip && <InfoTip label="About people without PF">{tip}</InfoTip>}
    </li>
  )
  return (
    <section aria-labelledby="notes-title" className={cn('home-panel min-w-0 px-3 py-4', className)}>
      <h2 id="notes-title" className="px-2 text-lg font-medium tracking-tight">
        {GOOD_TO_KNOW}
      </h2>
      <ul className="mt-1">
        {run.peopleWithoutSalary > 0 && go('?tab=people&show=NO_SALARY', `${plural(run.peopleWithoutSalary, 'person has', 'people have')} days without a salary`)}
        {!!run.peopleWithoutPf && go('?tab=people&show=NO_PF', `${plural(run.peopleWithoutPf, 'person', 'people')} without PF`, `${plural(run.peopleWithoutPf, 'person', 'people')} ${NO_PF_NOTE}`)}
        {run.status === 'FINALISED' && run.classificationsVerified && coversWhole('STATUTORY_DEPOSITS', 'READ', { companyId: run.company.id }) && go(monthPath(run.company.id, run.payMonth), 'Statutory deposits of this month')}
        {outside.length > 0 && (
          <li className="flex min-h-10 items-center px-2 text-sm">
            <RowLink onClick={() => setNaming(true)}>{plural(outside.length, 'person', 'people')} paid outside HRMS, not in this run</RowLink>
          </li>
        )}
        <li className="px-2 pt-1.5 text-xs text-muted-foreground tabular-nums">{run.peopleRefreshedAt ? `People copied from the employee records ${formatDoneBy(run.peopleRefreshedAt, run.peopleRefreshedBy)}` : 'People not copied from the employee records yet'}</li>
      </ul>
      {naming && (
        <ListDialog
          title={`Paid outside HRMS, not in this run (${outside.length})`}
          items={outside}
          keyOf={(p) => p.employeeCode}
          row={(p) => <span className="flex items-center gap-3 py-2"><Initials name={p.name || p.employeeCode} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{p.name || p.employeeCode}</span><span className="block text-xs text-muted-foreground">{p.employeeCode}</span></span></span>}
          foot={can('PAYROLL_OUTSIDE') && <Link to="/manage/payroll/outside" className="flex min-h-9 w-fit items-center text-sm underline underline-offset-4">Open Paid outside HRMS</Link>}
          close={() => setNaming(false)}
        />
      )}
    </section>
  )
}
