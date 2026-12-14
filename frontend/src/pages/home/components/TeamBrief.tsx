import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, Inbox, Users, Palmtree } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { orpc } from '@/lib/orpc'
import { todayDay } from '@/lib/utils'
import { RoleBrief, type Focus } from './RoleBrief'

export function TeamBrief({ department, direct, directory=false }: { department:boolean, direct:boolean, directory?:boolean }) {
  const date = todayDay()
  const dept = useQuery({...orpc.attendance.days.board.queryOptions({input:{scope:'DEPARTMENT',date,page:1,pageSize:1}}),enabled:department,refetchInterval:120000})
  const team = useQuery({...orpc.attendance.days.board.queryOptions({input:{scope:'DIRECT',date}}),enabled:direct,refetchInterval:120000})
  const waiting = useQuery(orpc.approvals.listToDecide.queryOptions())
  const groups: Focus[] = []
  const approvals='/ess/approvals'
  const attendance='/ess/team-attendance'
  for (const isDepartment of [true,false]) {
    if (isDepartment ? !department : !direct) continue
    const s = (isDepartment ? dept : team).data?.summary
    const to=attendance+(isDepartment?'?view=department':'?view=team')
    groups.push({
      title:isDepartment?'My department':'Direct reports',
      label:'At work now'+(s?' out of '+s.total:''),
      value:s?.atWork,action:'View attendance',to,
      note:'Coverage today',rows:[
        ['On leave',s?.leave,to+'&state=LEAVE'],
        ['On duty',s?.onDuty,to+'&state=ON_DUTY'],
        ['Absent',s?.absent,to+'&state=ABSENT'],
        ['My pending approvals',waiting.data?.length,approvals],
      ],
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
