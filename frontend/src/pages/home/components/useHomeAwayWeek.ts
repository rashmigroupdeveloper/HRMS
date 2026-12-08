import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePortal } from '@/hooks/usePortal'
import { orpc } from '@/lib/orpc'
import { todayDay } from '@/lib/utils'
import { weekOf } from './home-labels'

type Scope = 'DIRECT' | 'TEAM' | 'DEPARTMENT' | 'ALL'
const VIEW: Record<Scope, string> = { DIRECT: 'team', TEAM: 'team', DEPARTMENT: 'department', ALL: 'all' }

// One scoped reader drives both the tile and the home layout's empty-state decision.
export function useHomeAwayWeek({ directReports, enabled = true }: { directReports?: number; enabled?: boolean } = {}) {
  const { to, portal } = usePortal()
  const direct = directReports !== undefined
  const overview = useQuery({ ...orpc.leave.overview.queryOptions(), enabled: enabled && !direct })
  const o = overview.data
  const scopes = direct ? (directReports ? ([['DIRECT', 'My direct reports']] as [Scope, string][]) : []) : o ? ([...(o.teamSize ? [['TEAM', 'My team']] : []), ...(o.departmentSize ? [['DEPARTMENT', 'My department']] : []), ...(o.canSeeAll ? [['ALL', 'Within my access']] : [])] as [Scope, string][]) : []
  const [selected, setSelected] = useState<Scope | null>(null)
  // self-service opens on one's team, the role portal on the role's access
  const scope = scopes.find(([value]) => value === selected)?.[0] ?? (portal === 'manage' ? scopes.at(-1) : scopes[0])?.[0]
  const today = todayDay()
  const week = weekOf(today)
  const leave = useQuery({ ...orpc.leave.applications.list.queryOptions({ input: { scope: scope ?? 'TEAM', from: week[0]!, to: week[6]! } }), enabled: enabled && !!scope })
  // per person: each weekday approved / waiting (approved wins when two applications meet on a day)
  const people = new Map<string, { name: string; days: ('APPROVED' | 'PENDING' | null)[] }>()
  for (const a of leave.data ?? []) {
    const row = people.get(a.employee.employeeCode) ?? { name: a.employee.name, days: Array<'APPROVED' | 'PENDING' | null>(7).fill(null) }
    week.forEach((day, i) => {
      if (a.fromDate <= day && a.toDate >= day && row.days[i] !== 'APPROVED') row.days[i] = a.status === 'APPROVED' ? 'APPROVED' : 'PENDING'
    })
    people.set(a.employee.employeeCode, row)
  }
  const todayIndex = week.findIndex((d) => d.getTime() === today.getTime())
  const rows = [...people].filter(([, r]) => r.days.some(Boolean)).sort(([, a], [, b]) => a.days.findIndex(Boolean) - b.days.findIndex(Boolean) || a.name.localeCompare(b.name))
  const awayToday = rows.filter(([, r]) => r.days[todayIndex]).length
  const pending = enabled && ((!direct && overview.isPending) || (!!scope && leave.isPending))
  return { to, scopes, scope, selected, setSelected, todayIndex, rows, awayToday, pending, error: overview.error ?? leave.error, view: VIEW[scope ?? 'TEAM'], noScope: !!(direct || o) && !scopes.length }
}
