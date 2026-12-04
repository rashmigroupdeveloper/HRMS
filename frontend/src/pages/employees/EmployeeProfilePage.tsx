import { AccessDenied } from '@/components/RouteGuards'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import { useAccess } from '@/hooks/useAccess'
import { EmployeeProfile } from './components/EmployeeProfile'

// HR's view of an employee's profile (/employees/:code). One's own code goes to /me (the employee's own profile) -
// checked first, so an old link to one's own code works without access; any other code needs Employees: View.
export function EmployeeProfilePage() {
  const { employeeCode = '' } = useParams()
  const { me, ready, can } = useAccess()
  const { search } = useLocation()
  if (me && me.employeeCode === employeeCode.toUpperCase()) return <Navigate to={`/ess/me${search}`} replace />
  // (until accounts.me answers the profile shows its skeleton - its own query is refused without access anyway)
  if (ready && !can('EMPLOYEES')) return <AccessDenied />
  return <div className="space-y-4">{new URLSearchParams(search).get('created') === '1' && <p role="status" className="flex flex-wrap items-center gap-2 rounded-2xl bg-positive/10 px-4 py-3 text-sm">Employee created. A login is a separate step.{can('ACCESS', 'WRITE') ? <Link className="underline underline-offset-4" to={`/manage/access?tab=people&newLogin=${encodeURIComponent(employeeCode)}`}>Give this employee a login</Link> : ' Ask your access administrator to give them a login.'}</p>}<EmployeeProfile key={employeeCode} employeeCode={employeeCode} self={false} /></div>
}
