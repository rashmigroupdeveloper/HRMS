import { useQuery } from '@tanstack/react-query'
import { orpc } from '@/lib/orpc'

// The home chooses whether a holiday tile has useful content from the same readers as the tile itself.
export function useHomeHolidays(today: Date) {
  const year = today.getUTCFullYear()
  const thisYear = useQuery(orpc.attendance.holidays.mine.queryOptions({ input: { year } }))
  const left = thisYear.data?.holidays.filter(h => h.date >= today) ?? []
  const needNext = !!thisYear.data && left.length < 3
  const nextYear = useQuery({ ...orpc.attendance.holidays.mine.queryOptions({ input: { year: year + 1 } }), enabled: needNext })
  const coming = [...left, ...(needNext ? (nextYear.data?.holidays ?? []) : [])].slice(0, 3)
  return {
    coming,
    pending: thisYear.isPending || (needNext && nextYear.isPending),
    noList: !!thisYear.data && !thisYear.data.holidayList && !nextYear.data?.holidayList,
    error: thisYear.error ?? nextYear.error,
  }
}
