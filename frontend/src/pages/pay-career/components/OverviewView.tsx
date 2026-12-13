import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { JobTimeline } from '@/components/JobTimeline'
import { SalaryCard } from '@/components/SalaryCard'
import { SalaryHistory } from '@/components/SalaryHistory'
import { EmploymentStage } from '@/components/EmploymentStage'
import { PayOverviewSkeleton } from '@/components/skeletons/pay-career/PayOverviewSkeleton'
import { orpc } from '@/lib/orpc'
import { MyJobDetails } from './MyJobDetails'
import { MyJobHero } from './MyJobHero'
import { RequestsAboutMe } from './RequestsAboutMe'

// The "Overview" of Pay & career (the user, 2026-11-21): the logged-in employee's own record - job details, the job
// timeline (changes in force), the salary in force with its breakup and the salary history; above them the changes asked
// for them that are not in force (the user, 2026-11-21 - was "record only" earlier the same day).
export function OverviewView({ employeeCode }: { employeeCode: string }) {
  // Keep disclosure local to this visit. Switching tabs or locking the device restores privacy.
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const conceal = () => { if (document.hidden) setVisible(false) }
    document.addEventListener('visibilitychange', conceal)
    return () => document.removeEventListener('visibilitychange', conceal)
  }, [])
  const profile = useQuery(orpc.employees.getByCode.queryOptions({ input: { employeeCode } }))
  const e = profile.data
  if (profile.error) return <FormError error={profile.error} />
  if (!e) return <PayOverviewSkeleton label="Loading your job and pay" />
  return (
    <div className="career-overview space-y-4">
      <MyJobHero e={e} visible={visible} toggle={() => setVisible(!visible)} />
      <RequestsAboutMe visible={visible} />
      <div className="career-pair items-start">
        <div className="min-w-0 space-y-4">
          {visible && e.salary && <SalaryCard s={e.salary} tiles={false} />}
          <MyJobDetails e={e} />
        </div>
        <div className="min-w-0 space-y-4">
          {e.salary && <EmploymentStage employeeCode={e.employeeCode} salary={e.salary} hidePay={!visible} kind={{ joiningType: e.joiningType, employmentType: e.employmentType, workforceCategory: e.workforceCategory }} />}
          <JobTimeline employee={e} canSeeChanges={false} />
          {visible && e.salary && <SalaryHistory employeeCode={e.employeeCode} />}
        </div>
      </div>
    </div>
  )
}
