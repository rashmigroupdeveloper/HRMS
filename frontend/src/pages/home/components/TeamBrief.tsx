import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, Inbox, Users, Palmtree } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { orpc } from '@/lib/orpc'
import { todayDay } from '@/lib/utils'
import { Coverage, LeaveOutlook } from './RoleWorkspaces'
import { RoleBrief, type Focus } from './RoleBrief'

export function TeamBrief({ department, direct, directory=false }: { department:boolean, direct:boolean, directory?:boolean }) {
  const date = todayDay()
  const dept = useQuery({...orpc.attendance.days.board.queryOptions({input:{scope:'DEPARTMENT',date,page:1,pageSize:1}}),enabled:department,refetchInterval:120000})
  const team = useQuery({...orpc.attendance.days.board.queryOptions({input:{scope:'TEAM',date,page:1,pageSize:1}}),enabled:direct,refetchInterval:120000})
  const waiting = useQuery(orpc.approvals.listToDecide.queryOptions())
  const groups: Focus[] = []
  const approvals='/ess/approvals'
  const attendance='/ess/team-attendance'
  for (const isDepartment of [false,true]) {
    if (isDepartment ? !department : !direct) continue
    const s = (isDepartment ? dept : team).data?.summary
    const to=attendance+(isDepartment?'?view=department':'?view=team')
    const title = isDepartment ? 'My department' : 'Full team'
    groups.push({
      title, label:'At work now', value:s?.atWork, action:'View attendance', to, rows:[],
      panel:<><Coverage title={title} summary={s} to={to} loading={(isDepartment ? dept : team).isPending}
        approvals={waiting.data?.length} overdue={waiting.data?.filter(row=>row.step?.late).length}/>
        <LeaveOutlook department={isDepartment} date={date}/></>,
    })
  }
  return <>
    <RoleBrief groups={groups} tools={[
      ...(department && !directory ? [{title:'Department directory',icon:Users,to:'/ess/my-department',text:''}] : []),
      {title:'Review approvals',icon:Inbox,to:approvals,text:''},
      {title:'Team leave',icon:Palmtree,to:'/ess/team-leave',text:''},
      {title:'Team attendance',icon:CalendarCheck,to:attendance,text:''},
    ]}/>
    <FormError error={dept.error ?? team.error ?? waiting.error}/>
  </>
}
