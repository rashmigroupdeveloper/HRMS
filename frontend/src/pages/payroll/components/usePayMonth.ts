import { useQuery, useQueryClient } from '@tanstack/react-query'
import { orpc } from '@/lib/orpc'
import type { PayMonth } from './payroll-month'

const setupOf = (payMonth: Date) => orpc.payroll.setup.queryOptions({ input: { payMonth } })
const regularOf = (payMonth: Date, companyId: number | undefined) => orpc.payroll.list.queryOptions({ input: { from: payMonth, to: payMonth, kinds: ['REGULAR'], companyId, withNet: true, pageSize: 100 } })

// One pay month for the Payroll page: its period and lock (payroll.setup), the companies' regular runs (payroll.list) and
// the people on each company's rolls (employees.organisationBoard by legal company - Payroll View over a whole company
// gives its overview) - of every company, or only `companyId`. `month` undefined until all three answered; `companies`:
// all of them, whatever `companyId`. `peek` loads a month ahead of its click.
export function usePayMonth(payMonth: Date | undefined, due: Date | undefined, companyId: number | undefined, enabled: boolean) {
  const queryClient = useQueryClient()
  const asked = payMonth ?? new Date(Date.UTC(2000, 0, 1))
  const on = enabled && !!payMonth && !!due
  const setup = useQuery({ ...setupOf(asked), enabled: on })
  const regular = useQuery({ ...regularOf(asked, companyId), enabled: on })
  const board = useQuery({ ...orpc.employees.organisationBoard.queryOptions({ input: { basis: 'LEGAL' } }), enabled })
  const onRolls = board.data?.level === 'COMPANY'
    ? board.data.slices.reduce((map, s) => map.set(s.companyId, (map.get(s.companyId) ?? 0) + s.headcount), new Map<number, number>())
    : board.isError || board.data ? null : undefined
  const month: PayMonth | undefined = payMonth && due && setup.data && regular.data && onRolls !== undefined
    ? { month: payMonth, from: setup.data.attendanceFrom, to: setup.data.attendanceTo, locked: setup.data.attendanceLocked, due: payMonth.getTime() === due.getTime(), companies: setup.data.companies.filter((c) => !companyId || c.id === companyId), runs: regular.data.items, onRolls }
    : undefined
  return {
    month,
    companies: setup.data?.companies,
    // the month's other runs, counted with its regular ones, and what all of them pay out (null: not worked out, or salaries
    // the viewer may not see)
    totals: regular.data ? { others: regular.data.months[0]?.other.runs ?? 0, open: regular.data.months[0]?.other.open ?? 0, netPay: regular.data.months[0]?.netPay ?? null } : undefined,
    error: setup.error ?? regular.error,
    retry: () => {
      void setup.refetch()
      void regular.refetch()
    },
    peek: (next: Date) => {
      if (!enabled) return
      void queryClient.prefetchQuery(setupOf(next))
      void queryClient.prefetchQuery(regularOf(next, companyId))
    },
  }
}
